const { getPreorderConfig, fmtDay } = require('../config/preorder');

const MIN_CHARGE_CENTS = 50;   // Stripe's minimum charge in USD

// Splits an order total into what is charged at checkout and what is charged
// on delivery. In whole cents. Stripe can't charge under $0.50, so tiny orders
// are bumped up (deposit) or simply paid in full (when the balance would be
// under $0.50).
function splitPayment(totalCents, percent = getPreorderConfig().depositPercent) {
  let depositCents = Math.round((totalCents * percent) / 100);
  depositCents = Math.max(depositCents, MIN_CHARGE_CENTS);
  if (totalCents - depositCents < MIN_CHARGE_CENTS) depositCents = totalCents;
  return { depositCents, balanceCents: totalCents - depositCents };
}

// What the storefront shows, and whether orders are being accepted right now
function preorderInfo(now = new Date()) {
  const c = getPreorderConfig();
  let open = c.enabled;
  let message = '';
  if (c.enabled && c.opensAt && now < c.opensAt) {
    open = false;
    message = `Pre-orders open on ${fmtDay(c.opensAt)}.`;
  } else if (c.enabled && c.closesAt && now > c.closesAt) {
    open = false;
    message = 'Pre-orders are now closed.';
  }
  return {
    enabled:       c.enabled,
    open,
    message,
    depositPercent: c.depositPercent,
    deliveryLabel: c.deliveryLabel,
    deliveryFrom:  c.deliveryFrom,
    deliveryTo:    c.deliveryTo,
    opensAt:       c.opensAt,
    closesAt:      c.closesAt,
  };
}

module.exports = { splitPayment, preorderInfo, MIN_CHARGE_CENTS };
