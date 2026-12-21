const MarketplaceOrder = require('../models/MarketplaceOrder');
const { getStripe } = require('./stripeClient');
const { timelineEvent } = require('./orderTimeline');

const CHARGEABLE       = ['pending', 'failed', 'requires_action'];
const STALE_CLAIM_MS   = 5 * 60 * 1000;   // a 'charging' claim this old is treated as abandoned
const toCents          = (dollars) => Math.round(dollars * 100);

// Records that the balance has been paid (by the saved card, or by the customer
// through a payment link). Safe to call twice.
async function markBalancePaid(orderId, paymentIntentId, via) {
  return MarketplaceOrder.findOneAndUpdate(
    { _id: orderId, 'payment.balanceStatus': { $ne: 'paid' } },
    {
      $set: {
        'payment.balanceStatus': 'paid',
        'payment.balanceChargedAt': new Date(),
        'payment.stripeBalancePaymentIntentId': paymentIntentId,
      },
      $unset: { 'payment.balanceFailureReason': '' },
      $push: { timeline: timelineEvent('balance_paid', via) },
    },
    { new: true }
  );
}

async function recordFailure(order, status, reason) {
  await MarketplaceOrder.updateOne(
    { _id: order._id },
    {
      $set: { 'payment.balanceStatus': status, 'payment.balanceFailureReason': reason },
      $inc: { 'payment.balanceFailures': 1 },
      $push: { timeline: timelineEvent('balance_failed', reason) },
    }
  );
}

// Charges the saved card for the rest of a pre-order. Used when an order is
// marked Delivered, and by the manager's "Charge balance" retry button.
//
// Protection against charging twice:
//  1. The order is claimed atomically (status -> 'charging'), so two clicks or two
//     admins can't both run.
//  2. The Stripe request carries an idempotency key that only changes after a
//     recorded failure, so a retry after a crash gets the original result back.
async function chargeBalance(orderId) {
  const stripe = getStripe();   // throws if Stripe isn't configured, before anything is claimed

  const now = new Date();
  const before = await MarketplaceOrder.findOneAndUpdate(
    {
      _id: orderId,
      orderType: 'preorder',
      status: { $nin: ['cancelled', 'refunded'] },
      $or: [
        { 'payment.balanceStatus': { $in: CHARGEABLE } },
        { 'payment.balanceStatus': 'charging', 'payment.balanceLastAttemptAt': { $lt: new Date(now - STALE_CLAIM_MS) } },
      ],
    },
    { $set: { 'payment.balanceStatus': 'charging', 'payment.balanceLastAttemptAt': now } },
    { new: false }   // we want the order as it was before the claim
  );
  if (!before) {
    return { ok: false, skipped: true, message: 'Nothing to charge: the balance is already paid, cancelled or being charged.' };
  }

  const pay      = before.payment || {};
  const prev     = pay.balanceStatus === 'charging' ? 'pending' : pay.balanceStatus;
  const amount   = toCents(pay.balanceAmount || 0);

  if (!pay.stripeCustomerId || !pay.stripePaymentMethodId) {
    const reason = 'No saved card on file for this order.';
    await recordFailure(before, 'failed', reason);
    return { ok: false, status: 'failed', message: reason };
  }
  if (amount < 50) {
    await MarketplaceOrder.updateOne({ _id: before._id }, { $set: { 'payment.balanceStatus': 'none' } });
    return { ok: false, skipped: true, message: 'There is no balance to charge on this order.' };
  }

  try {
    const intent = await stripe.paymentIntents.create(
      {
        amount,
        currency:       'usd',
        customer:       pay.stripeCustomerId,
        payment_method: pay.stripePaymentMethodId,
        off_session:    true,
        confirm:        true,
        description:    `Ssaye Grocery Club: balance for order ${before.orderNumber}`,
        metadata:       { type: 'balance', orderId: String(before._id), orderNumber: before.orderNumber },
      },
      { idempotencyKey: `balance-${before._id}-${pay.balanceFailures || 0}` }
    );

    if (intent.status === 'succeeded') {
      await markBalancePaid(before._id, intent.id, 'Charged to the card used for the deposit');
      return { ok: true, status: 'paid', message: `Balance of $${(amount / 100).toFixed(2)} charged.` };
    }
    const reason = `The payment did not complete (status: ${intent.status}).`;
    await recordFailure(before, 'failed', reason);
    return { ok: false, status: 'failed', message: reason };
  } catch (err) {
    if (err.type === 'StripeCardError') {
      // The bank said no, or wants the cardholder to approve it
      const status = err.code === 'authentication_required' ? 'requires_action' : 'failed';
      const reason = err.message || 'The card was declined.';
      await recordFailure(before, status, reason);
      return { ok: false, status, message: reason };
    }
    // Network or Stripe-side problem: the charge may not have happened, so put the
    // order back as it was and let someone retry. The idempotency key makes that safe.
    console.error('Balance charge error:', err.message);
    await MarketplaceOrder.updateOne({ _id: before._id }, { $set: { 'payment.balanceStatus': prev } });
    return { ok: false, status: prev, message: `Stripe could not process the charge (${err.message}). Nothing was charged; you can retry.` };
  }
}

module.exports = { chargeBalance, markBalancePaid };
