// Pre-order settings. Defaults match the January 2027 launch; each one can be
// overridden with an environment variable (e.g. on Render) without a code change.
//
//   PREORDER_ENABLED          "false" returns to normal pay-in-full checkout (default: true)
//   PREORDER_DEPOSIT_PERCENT  share charged at checkout, 1-100 (default: 10)
//   PREORDER_DELIVERY_FROM    first delivery day, ISO date (default: 2027-01-01)
//   PREORDER_DELIVERY_TO      last delivery day, ISO date (default: 2027-01-31)
//   PREORDER_OPENS_AT         optional: no orders accepted before this moment
//   PREORDER_CLOSES_AT        optional: no orders accepted after this moment

const toDate = (value, fallback) => {
  const d = new Date(value || fallback);
  return Number.isNaN(d.getTime()) ? (fallback ? new Date(fallback) : null) : d;
};
const toNumber = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const fmtMonth = (d) => d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const fmtDay   = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

const get = () => {
  const env = process.env;
  const deliveryFrom = toDate(env.PREORDER_DELIVERY_FROM, '2027-01-01T00:00:00Z');
  const deliveryTo   = toDate(env.PREORDER_DELIVERY_TO,   '2027-01-31T23:59:59Z');
  const sameMonth = fmtMonth(deliveryFrom) === fmtMonth(deliveryTo);
  return {
    enabled:        String(env.PREORDER_ENABLED ?? 'true').toLowerCase() !== 'false',
    depositPercent: Math.min(100, toNumber(env.PREORDER_DEPOSIT_PERCENT, 10)),
    deliveryFrom,
    deliveryTo,
    deliveryLabel:  sameMonth ? fmtMonth(deliveryFrom) : `${fmtDay(deliveryFrom)} – ${fmtDay(deliveryTo)}`,
    opensAt:        env.PREORDER_OPENS_AT  ? toDate(env.PREORDER_OPENS_AT)  : null,
    closesAt:       env.PREORDER_CLOSES_AT ? toDate(env.PREORDER_CLOSES_AT) : null,
  };
};

module.exports = { getPreorderConfig: get, fmtDay };
