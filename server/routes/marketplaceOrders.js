const express = require('express');
const router  = express.Router();
const MarketplaceOrder = require('../models/MarketplaceOrder');
const PendingCheckout  = require('../models/PendingCheckout');
const User                 = require('../models/User');
const authMiddleware       = require('../middleware/auth');
const superAdminMiddleware = require('../middleware/superAdmin');
const { priceCart, CartError, minOrderAmount } = require('../utils/orderPricing');
const { getStripe }            = require('../utils/stripeClient');
const { preorderInfo, splitPayment } = require('../utils/preorder');
const { chargeBalance }        = require('../utils/balanceCharge');
const { timelineEvent }        = require('../utils/orderTimeline');

const DELIVERY_COUNTRIES = ['US'];
const CHECKOUT_WINDOW_MS = 31 * 60 * 1000;   // Stripe requires at least 30 minutes

// Where Stripe sends the shopper afterwards. CLIENT_URL wins; otherwise a
// local dev page is allowed so testing on localhost just works.
const isLocalOrigin = (value) => /^https?:\/\/localhost(:\d+)?$/.test(value);
const checkoutBaseUrl = (req) => {
  if (process.env.CLIENT_URL) return process.env.CLIENT_URL.replace(/\/+$/, '');
  // The React dev server's proxy rewrites Origin to the API's own address
  // (localhost:5001), which is not a page. The Referer still holds the real
  // page address (localhost:3000), so look at that first.
  let referer = '';
  try { referer = new URL(req.get('referer') || '').origin; } catch { /* no referer */ }
  if (isLocalOrigin(referer)) return referer;
  const origin = req.get('origin') || '';
  if (isLocalOrigin(origin)) return origin;
  return 'https://ssaye.club';
};

// ─── POST /api/marketplace-orders ────────────────────────────────────────────
// Retired: orders used to be created here with prices sent by the browser and
// no payment. They are now created by the Stripe webhook once a payment succeeds.
router.post('/', authMiddleware, (req, res) => {
  res.status(410).json({
    success: false,
    message: 'Orders are now placed through online checkout.',
  });
});

// ─── GET /api/marketplace-orders/preorder-info ───────────────────────────────
// Public. What the storefront shows about pre-orders (deposit %, delivery month,
// whether orders are open right now).
router.get('/preorder-info', (req, res) => {
  const info = preorderInfo();
  res.json({
    success: true,
    enabled:        info.enabled,
    open:           info.open,
    message:        info.message,
    depositPercent: info.depositPercent,
    deliveryLabel:  info.deliveryLabel,
    minOrderAmount: minOrderAmount(),
  });
});

const money = (cents) => (cents / 100).toFixed(2);

// ─── POST /api/marketplace-orders/checkout ───────────────────────────────────
// Start a Stripe Checkout session for the user's cart. Requires login.
// Body: { items: [{ productId, quantity }], couponCode? }  → { url }
//
// Pre-order mode (default): the customer pays only the deposit now. Their card is
// saved so the rest can be charged when the order is delivered.
// Standard mode (PREORDER_ENABLED=false): the full amount is charged now.
router.post('/checkout', authMiddleware, async (req, res) => {
  let stripe;
  try {
    stripe = getStripe();
  } catch {
    return res.status(503).json({ success: false, message: 'Online payment is not available right now. Please try again later.' });
  }

  let pending = null;
  try {
    const user = await User.findById(req.user.userId).select('name email isDisabled').lean();
    if (!user) return res.status(401).json({ success: false, message: 'Please log in again.' });
    if (user.isDisabled) return res.status(403).json({ success: false, message: 'Your account has been disabled. Please contact support.' });

    const pre = preorderInfo();
    if (pre.enabled && !pre.open) {
      return res.status(400).json({ success: false, message: pre.message || 'Pre-orders are not open right now.' });
    }

    const priced = await priceCart({
      userId:     user._id,
      items:      req.body.items,
      couponCode: req.body.couponCode,
    });

    // Pre-order: how much now, how much on delivery
    const split = pre.enabled ? splitPayment(priced.totalCents, pre.depositPercent) : null;
    const saveCard = !!split && split.balanceCents > 0;
    const chargeNowCents = split ? split.depositCents : priced.totalCents;
    const discountCents = priced.couponDiscountCents + priced.premiumDiscountCents;
    const itemCount = priced.lines.reduce((n, l) => n + l.quantity, 0);

    // What the customer agrees to. Stored on the order as evidence.
    const consentText = saveCard
      ? `Pre-order for ${pre.deliveryLabel} delivery. You pay ${pre.depositPercent}% ($${money(split.depositCents)}) today. ` +
        `By paying, you authorise Ssaye Club to charge the remaining $${money(split.balanceCents)} to this card when your order is delivered.`
      : null;

    // One open checkout per shopper: close older ones so a coupon can't be spent twice
    const stale = await PendingCheckout.find({ user: user._id, status: 'open', stripeSessionId: { $ne: null } });
    for (const old of stale) {
      try {
        await stripe.checkout.sessions.expire(old.stripeSessionId);
        old.status = 'expired';
        await old.save();
      } catch { /* already paid, expired or gone: the webhook sorts it out */ }
    }

    pending = await PendingCheckout.create({
      user:            user._id,
      customerName:    user.name,
      customerEmail:   user.email,
      items:           priced.orderItems,
      subtotal:        priced.subtotal,
      couponCode:      priced.couponCode,
      couponDiscount:  priced.couponDiscount,
      premiumDiscount: priced.premiumDiscount,
      total:           priced.total,
      ...(split && {
        orderType:        'preorder',
        depositPercent:   pre.depositPercent,
        depositAmount:    split.depositCents / 100,
        balanceAmount:    split.balanceCents / 100,
        expectedDelivery: { from: pre.deliveryFrom, to: pre.deliveryTo, label: pre.deliveryLabel },
        consentText,
      }),
    });

    const base = checkoutBaseUrl(req);
    const common = {
      mode:                        'payment',
      customer_email:              user.email,
      client_reference_id:         String(user._id),
      shipping_address_collection: { allowed_countries: DELIVERY_COUNTRIES },
      phone_number_collection:     { enabled: true },
      expires_at:  Math.floor((Date.now() + CHECKOUT_WINDOW_MS) / 1000),
      success_url: `${base}/my-orders?payment=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url:  `${base}/marketplace?payment=cancelled`,
      metadata:    { pendingId: String(pending._id) },
    };

    let sessionParams;
    if (split) {
      // One line: the deposit. The full breakdown is in the description.
      const description =
        `${itemCount} item${itemCount !== 1 ? 's' : ''}, order total $${money(priced.totalCents)}` +
        (discountCents > 0 ? ` (after $${money(discountCents)} in discounts)` : '') +
        (saveCard ? `. Remaining $${money(split.balanceCents)} is charged to this card on delivery (${pre.deliveryLabel}).` : '.');
      sessionParams = {
        ...common,
        line_items: [{
          quantity: 1,
          price_data: {
            currency:     'usd',
            unit_amount:  split.depositCents,
            product_data: {
              name: saveCard ? `Pre-order deposit (${pre.depositPercent}%)` : 'Pre-order',
              description,
            },
          },
        }],
        ...(saveCard && {
          // Cards only: guarantees the saved payment method can be charged later
          allowed_payment_method_types: ['card'],
          customer_creation:    'always',
          custom_text:          { submit: { message: consentText } },
        }),
        payment_intent_data: {
          description: `Ssaye Grocery Club pre-order${saveCard ? ' deposit' : ''}`,
          metadata:    { pendingId: String(pending._id) },
          ...(saveCard && { setup_future_usage: 'off_session' }),
        },
      };
    } else {
      // Standard: every item at full price, discounts as a single one-time Stripe discount
      let discounts;
      if (discountCents > 0) {
        const stripeCoupon = await stripe.coupons.create({
          amount_off:      discountCents,
          currency:        'usd',
          duration:        'once',
          max_redemptions: 1,
          name:            'Ssaye discounts',
        });
        discounts = [{ coupon: stripeCoupon.id }];
      }
      sessionParams = {
        ...common,
        line_items: priced.lines.map((l) => ({
          quantity: l.quantity,
          price_data: {
            currency:     'usd',
            unit_amount:  l.unitCents,
            product_data: { name: l.name, description: l.brand },
          },
        })),
        ...(discounts && { discounts }),
        payment_intent_data: {
          description: 'Ssaye Grocery Club order',
          metadata:    { pendingId: String(pending._id) },
        },
      };
    }

    const session = await stripe.checkout.sessions.create(sessionParams);

    pending.stripeSessionId = session.id;
    await pending.save();

    res.json({ success: true, url: session.url });
  } catch (error) {
    if (pending && !pending.stripeSessionId) {
      PendingCheckout.deleteOne({ _id: pending._id }).catch(() => {});
    }
    if (error instanceof CartError) {
      return res.status(400).json({ success: false, message: error.message });
    }
    console.error('Checkout error:', error.message);
    const fromStripe = typeof error.type === 'string' && error.type.startsWith('Stripe');
    res.status(fromStripe ? 502 : 500).json({
      success: false,
      message: 'Could not start payment. Please try again.',
    });
  }
});

// ─── POST /api/marketplace-orders/:id/pay-balance ────────────────────────────
// The customer pays a pre-order balance themselves on Stripe's page. Offered
// when the automatic charge on delivery was declined or needs their approval.
router.post('/:id/pay-balance', authMiddleware, async (req, res) => {
  try {
    const stripe = getStripe();
    const order = await MarketplaceOrder.findOne({ _id: req.params.id, user: req.user.userId });
    if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });

    const pay = order.payment || {};
    if (order.orderType !== 'preorder' || !['failed', 'requires_action'].includes(pay.balanceStatus)) {
      return res.status(400).json({ success: false, message: 'There is no outstanding balance to pay on this order.' });
    }
    const amount = Math.round((pay.balanceAmount || 0) * 100);
    const base = checkoutBaseUrl(req);

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      ...(pay.stripeCustomerId ? { customer: pay.stripeCustomerId } : { customer_email: order.customerEmail }),
      line_items: [{
        quantity: 1,
        price_data: {
          currency:     'usd',
          unit_amount:  amount,
          product_data: { name: `Balance for order ${order.orderNumber}`, description: 'Remaining payment for your Ssaye Grocery Club pre-order' },
        },
      }],
      metadata: { type: 'balance', orderId: String(order._id) },
      payment_intent_data: {
        description: `Ssaye Grocery Club: balance for order ${order.orderNumber}`,
        metadata:    { type: 'balance', orderId: String(order._id), orderNumber: order.orderNumber },
      },
      success_url: `${base}/my-orders?balance=paid`,
      cancel_url:  `${base}/my-orders`,
    });
    res.json({ success: true, url: session.url });
  } catch (error) {
    console.error('Pay balance error:', error.message);
    res.status(error.code === 'STRIPE_NOT_CONFIGURED' ? 503 : 500).json({ success: false, message: 'Could not start payment. Please try again.' });
  }
});

// ─── POST /api/marketplace-orders/:id/charge-balance ─────────────────────────
// Super admin: charge (or retry) the saved card for a pre-order's balance.
router.post('/:id/charge-balance', superAdminMiddleware, async (req, res) => {
  try {
    const result = await chargeBalance(req.params.id);
    const order = await MarketplaceOrder.findById(req.params.id).populate('user', 'name email');
    if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });
    res.json({ success: true, result, order });
  } catch (error) {
    const notConfigured = error.code === 'STRIPE_NOT_CONFIGURED';
    console.error('Charge balance error:', error.message);
    res.status(notConfigured ? 503 : 500).json({ success: false, message: notConfigured ? 'Stripe is not configured.' : 'Server error.' });
  }
});

// ─── GET /api/marketplace-orders/by-session/:sessionId ───────────────────────
// After paying, the shopper lands on My Orders with ?session_id=…  The order is
// created by the webhook a moment later, so order is null until then.
router.get('/by-session/:sessionId', authMiddleware, async (req, res) => {
  try {
    const order = await MarketplaceOrder.findOne({
      stripeSessionId: req.params.sessionId,
      user:            req.user.userId,
    });
    res.json({ success: true, order });
  } catch (error) {
    console.error(error.message);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ─── GET /api/marketplace-orders/my ──────────────────────────────────────────
// Get the current user's own orders.  Requires login.
router.get('/my', authMiddleware, async (req, res) => {
  try {
    const orders = await MarketplaceOrder.find({ user: req.user.userId })
      .sort({ createdAt: -1 });
    res.json({ success: true, orders });
  } catch (error) {
    console.error(error.message);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ─── GET /api/marketplace-orders ─────────────────────────────────────────────
// Get ALL orders (super admin only).
router.get('/', superAdminMiddleware, async (req, res) => {
  try {
    const orders = await MarketplaceOrder.find({})
      .populate('user', 'name email')
      .sort({ createdAt: -1 });
    res.json({ success: true, orders });
  } catch (error) {
    console.error(error.message);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ─── GET /api/marketplace-orders/stats ───────────────────────────────────────
// Aggregated stats for the manager cockpit (super admin only).
router.get('/stats', superAdminMiddleware, async (req, res) => {
  try {
    // Orders paid with Stripe test keys don't count towards the real numbers
    const orders = await MarketplaceOrder.find({ livemode: { $ne: false } });

    // Money actually collected: a pre-order counts its deposit, plus the balance once charged
    const collected = (o) => (
      o.orderType === 'preorder'
        ? (o.payment?.depositAmount || 0) + (o.payment?.balanceStatus === 'paid' ? (o.payment?.balanceAmount || 0) : 0)
        : o.total
    );
    const stillOwed = (o) => (
      o.orderType === 'preorder'
      && !['cancelled', 'refunded'].includes(o.status)
      && ['pending', 'charging', 'failed', 'requires_action'].includes(o.payment?.balanceStatus)
    );

    const revenue   = orders.reduce((s, o) => s + collected(o), 0);
    const pending   = orders.filter((o) => o.status === 'pending').length;
    const inTransit = orders.filter((o) => o.status === 'in-transit').length;
    const delivered = orders.filter((o) => o.status === 'delivered').length;
    const refunded  = orders.filter((o) => o.status === 'refunded').length;
    const refundedAmt = orders
      .filter((o) => o.status === 'refunded')
      .reduce((s, o) => s + collected(o), 0);
    const balanceDue = orders.filter(stillOwed).reduce((s, o) => s + (o.payment?.balanceAmount || 0), 0);
    const balanceFailed = orders.filter((o) => stillOwed(o) && ['failed', 'requires_action'].includes(o.payment?.balanceStatus)).length;

    // Unique customers
    const uniqueCustomers = new Set(orders.map((o) => String(o.user))).size;

    // Low stock: products ordered that have badge "Low"
    // (we track badge in items? No — just count items with low qty)
    // For now count orders with any item quantity >= 5 as bulk
    const lowStockItems = 0; // placeholder until Product stock is tracked live

    res.json({
      success: true,
      stats: {
        revenue:         parseFloat(revenue.toFixed(2)),
        pending,
        inTransit,
        delivered,
        refunded:        parseFloat(refundedAmt.toFixed(2)),
        balanceDue:      parseFloat(balanceDue.toFixed(2)),
        balanceFailed,
        uniqueCustomers,
        lowStockItems,
        totalOrders:     orders.length,
      },
    });
  } catch (error) {
    console.error(error.message);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ─── PATCH /api/marketplace-orders/:id/status ────────────────────────────────
// Update order status (super admin only).
// Body: { status, dispatchedTo? }
//
//  • Delivered  → a pre-order's balance is charged to the saved card.
//  • Cancelled / Refunded → the balance will not be charged.
//  • Refunded   → money already collected goes back through Stripe.
router.patch('/:id/status', superAdminMiddleware, async (req, res) => {
  try {
    const { status, dispatchedTo } = req.body;

    const validStatuses = ['pending', 'in-transit', 'delivered', 'cancelled', 'refunded'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status value.' });
    }

    const existing = await MarketplaceOrder.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }
    const changing = existing.status !== status;
    const pay = existing.payment || {};
    const isPreorder = existing.orderType === 'preorder';

    // Money back first: if Stripe refuses, the order must not claim to be refunded.
    // Orders from before online payment have no payment to return.
    if (status === 'refunded' && changing) {
      if (pay.balanceStatus === 'charging') {
        return res.status(409).json({ success: false, message: 'The balance is being charged right now. Try again in a minute.' });
      }
      const toRefund = [];
      if (existing.stripePaymentIntentId) toRefund.push({ intent: existing.stripePaymentIntentId, key: `refund-${existing._id}` });
      if (isPreorder && pay.balanceStatus === 'paid' && pay.stripeBalancePaymentIntentId) {
        toRefund.push({ intent: pay.stripeBalancePaymentIntentId, key: `refund-${existing._id}-balance` });
      }
      for (const r of toRefund) {
        try {
          await getStripe().refunds.create({ payment_intent: r.intent }, { idempotencyKey: r.key });
        } catch (err) {
          if (err.code !== 'charge_already_refunded') {
            console.error('Stripe refund failed:', err.message);
            return res.status(502).json({ success: false, message: `Stripe could not refund this order: ${err.message}` });
          }
        }
      }
    }

    const set = { status };
    if (dispatchedTo !== undefined) set.dispatchedTo = dispatchedTo;
    const events = [];
    const eventFor = { 'in-transit': 'in_transit', delivered: 'delivered', cancelled: 'cancelled', refunded: 'refunded' }[status];
    if (changing && eventFor) events.push(timelineEvent(eventFor));

    // A cancelled or refunded pre-order must never be charged its balance
    if ((status === 'cancelled' || status === 'refunded') && isPreorder
        && ['pending', 'failed', 'requires_action'].includes(pay.balanceStatus)) {
      set['payment.balanceStatus'] = 'cancelled';
      events.push(timelineEvent('balance_cancelled', `Order ${status}`));
    }

    await MarketplaceOrder.updateOne(
      { _id: existing._id },
      { $set: set, ...(events.length && { $push: { timeline: { $each: events } } }) }
    );

    // Delivered: collect the rest of a pre-order
    let balanceCharge = null;
    if (status === 'delivered' && changing && isPreorder) {
      try {
        balanceCharge = await chargeBalance(existing._id);
      } catch (err) {
        console.error('Balance charge on delivery failed to start:', err.message);
        balanceCharge = {
          ok: false,
          message: err.code === 'STRIPE_NOT_CONFIGURED'
            ? 'Stripe is not configured, so the balance was not charged.'
            : 'The balance could not be charged. Use "Charge balance" to retry.',
        };
      }
    }

    const order = await MarketplaceOrder.findById(existing._id).populate('user', 'name email');
    res.json({ success: true, order, balanceCharge });
  } catch (error) {
    console.error(error.message);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

module.exports = router;
