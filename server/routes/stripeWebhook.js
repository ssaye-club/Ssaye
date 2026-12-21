const express = require('express');
const router  = express.Router();
const MarketplaceOrder = require('../models/MarketplaceOrder');
const PendingCheckout  = require('../models/PendingCheckout');
const Coupon           = require('../models/Coupon');
const UserActivity     = require('../models/UserActivity');
const { getStripe }    = require('../utils/stripeClient');
const { timelineEvent } = require('../utils/orderTimeline');
const { markBalancePaid } = require('../utils/balanceCharge');

const toCents = (dollars) => Math.round(dollars * 100);

// Turn a paid Checkout session into a MarketplaceOrder. Safe to run more than
// once for the same session: Stripe delivers events at least once.
async function fulfilCheckout(session, livemode) {
  // A customer paying the balance of an existing pre-order through a payment link
  if (session.metadata?.type === 'balance') {
    const intentId = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
    if (session.metadata.orderId) await markBalancePaid(session.metadata.orderId, intentId, 'Paid by the customer through a payment link');
    return;
  }

  if (await MarketplaceOrder.exists({ stripeSessionId: session.id })) return;

  const pending = await PendingCheckout.findOne({ stripeSessionId: session.id });
  if (!pending) {
    // Money was taken but we can't rebuild the cart. Needs a human to reconcile.
    console.error(`STRIPE WEBHOOK: session ${session.id} was paid but has no matching checkout record`);
    return;
  }

  // Stripe renamed where it reports the delivery address across API versions
  const ship = session.collected_information?.shipping_details || session.shipping_details || null;
  const addr = ship?.address || {};
  const isPreorder = pending.orderType === 'preorder';
  const expectedNow = isPreorder ? pending.depositAmount : pending.total;   // what this payment should have been
  const amountMatches = session.amount_total === toCents(expectedNow);
  if (!amountMatches) {
    console.error(`STRIPE WEBHOOK: session ${session.id} charged ${session.amount_total} cents but expected ${toCents(expectedNow)}`);
  }

  // Pre-order: remember the saved card so the balance can be charged on delivery
  const intentId = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
  let customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id;
  let paymentMethodId = null;
  const owesBalance = isPreorder && (pending.balanceAmount || 0) > 0;
  if (owesBalance && intentId) {
    const intent = await getStripe().paymentIntents.retrieve(intentId);   // an error here makes Stripe retry later
    customerId = (typeof intent.customer === 'string' ? intent.customer : intent.customer?.id) || customerId;
    paymentMethodId = typeof intent.payment_method === 'string' ? intent.payment_method : intent.payment_method?.id;
  }
  // A card that isn't attached to a customer can't be charged later, so don't keep its id
  if (!customerId) paymentMethodId = null;
  const cardSaved = !!(customerId && paymentMethodId);

  const discountTotal = (pending.couponDiscount || 0) + (pending.premiumDiscount || 0);
  const placedAt = new Date();

  const orderData = {
    user:            pending.user,
    customerName:    pending.customerName,
    customerEmail:   pending.customerEmail,
    items:           pending.items,
    subtotal:        pending.subtotal,
    deliveryFee:     0,
    couponCode:      pending.couponCode,
    couponDiscount:  pending.couponDiscount,
    premiumDiscount: pending.premiumDiscount,
    total:           pending.total,
    status:          'pending',
    stripeSessionId: session.id,
    stripePaymentIntentId: intentId,
    livemode,
    orderType: isPreorder ? 'preorder' : 'standard',
    ...(isPreorder && {
      expectedDelivery: pending.expectedDelivery,
      payment: {
        depositPercent:        pending.depositPercent,
        depositAmount:         pending.depositAmount,
        depositChargedAt:      placedAt,
        balanceAmount:         pending.balanceAmount,
        balanceStatus:         owesBalance ? 'pending' : 'none',
        stripeCustomerId:      customerId,
        stripePaymentMethodId: paymentMethodId,
        consentText:           pending.consentText,
      },
    }),
    timeline: [
      {
        ...timelineEvent('placed', `Order total $${pending.total.toFixed(2)}${discountTotal > 0 ? `, $${discountTotal.toFixed(2)} in discounts applied` : ''}`),
        at: placedAt,
        label: isPreorder ? 'Pre-order placed' : 'Order placed',
      },
      ...(isPreorder ? [{
        ...timelineEvent('deposit_paid', `$${pending.depositAmount.toFixed(2)} (${pending.depositPercent}%) charged${owesBalance ? `; $${pending.balanceAmount.toFixed(2)} due on delivery` : ''}`),
        at: placedAt,
        label: owesBalance ? `${pending.depositPercent}% deposit charged` : 'Payment charged',
      }] : [{ ...timelineEvent('deposit_paid', `$${pending.total.toFixed(2)} charged`), at: placedAt, label: 'Payment charged' }]),
    ],
    shippingAddress: {
      name:       ship?.name || session.customer_details?.name,
      line1:      addr.line1,
      line2:      addr.line2,
      city:       addr.city,
      state:      addr.state,
      postalCode: addr.postal_code,
      country:    addr.country,
      phone:      session.customer_details?.phone,
    },
    notes: [
      amountMatches ? '' : `CHECK: Stripe charged $${(session.amount_total / 100).toFixed(2)} but expected $${expectedNow.toFixed(2)}.`,
      owesBalance && !cardSaved ? 'CHECK: the card was not saved, so the balance cannot be charged automatically.' : '',
    ].filter(Boolean).join(' '),
  };

  // The order number is count+1, so two orders landing together can pick the same
  // one. Retry a couple of times; a repeat of this same event stops at the unique
  // session id instead.
  let order = null;
  for (let attempt = 1; attempt <= 3 && !order; attempt++) {
    const candidate = new MarketplaceOrder(orderData);
    try {
      await candidate.save();
      order = candidate;
    } catch (err) {
      if (err.code !== 11000) throw err;
      if (err.keyPattern?.stripeSessionId) return;          // another delivery already made it
      if (attempt === 3) throw err;                         // Stripe will retry the event later
    }
  }

  pending.status = 'completed';
  await pending.save();

  if (pending.couponCode) {
    await Coupon.updateOne(
      { code: pending.couponCode, usedAt: null },
      { $set: { usedAt: new Date(), usedInOrder: order._id } }
    );
  }

  // Purchase history for recommendations (don't block the response)
  UserActivity.findOneAndUpdate(
    { user: pending.user },
    {
      $push: {
        purchases: {
          // purchase history (used for recommendations) only tracks numbered store products
          $each: pending.items.filter((i) => typeof i.productId === 'number').map((i) => ({
            productId:   i.productId,
            name:        i.name,
            category:    i.category,
            purchasedAt: new Date(),
          })),
          $slice: -100,
        },
      },
    },
    { upsert: true }
  ).catch((e) => console.error('UserActivity purchase record error:', e.message));
}

// ─── POST /api/stripe/webhook ────────────────────────────────────────────────
// Needs the raw request body to check Stripe's signature, so server.js mounts
// this BEFORE express.json().
router.post('/', express.raw({ type: 'application/json' }), async (req, res) => {
  let event;
  try {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) {
      console.error('Stripe webhook received but STRIPE_WEBHOOK_SECRET is not set');
      return res.status(503).send('Webhook not configured');
    }
    event = getStripe().webhooks.constructEvent(req.body, req.headers['stripe-signature'], secret);
  } catch (err) {
    console.error('Stripe webhook signature check failed:', err.message);
    return res.status(400).send('Invalid signature');
  }

  try {
    const object = event.data.object;
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        // Card payments are 'paid' immediately; delayed methods report later
        if (object.payment_status === 'paid') await fulfilCheckout(object, event.livemode);
        break;

      case 'checkout.session.expired':
      case 'checkout.session.async_payment_failed':
        await PendingCheckout.updateOne({ stripeSessionId: object.id, status: 'open' }, { status: 'expired' });
        break;

      case 'charge.refunded':
        // Refunded from the Stripe dashboard: keep the order in step
        if (object.refunded && object.payment_intent) {
          const order = await MarketplaceOrder.findOne({ stripePaymentIntentId: object.payment_intent, status: { $ne: 'refunded' } });
          if (order) {
            const events = [timelineEvent('refunded', 'Refunded from the Stripe dashboard')];
            const set = { status: 'refunded' };
            if (order.orderType === 'preorder' && ['pending', 'failed', 'requires_action'].includes(order.payment?.balanceStatus)) {
              set['payment.balanceStatus'] = 'cancelled';
              events.push(timelineEvent('balance_cancelled', 'Order refunded'));
            }
            await MarketplaceOrder.updateOne({ _id: order._id }, { $set: set, $push: { timeline: { $each: events } } });
          }
        }
        break;

      default:
        break; // events we don't use
    }
    res.json({ received: true });
  } catch (err) {
    // A non-2xx reply makes Stripe retry the event later
    console.error(`Stripe webhook handler error (${event.type}):`, err.message);
    res.status(500).send('Webhook handler error');
  }
});

module.exports = router;
