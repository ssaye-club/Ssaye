// One entry in an order's timeline (stored on the order as `timeline`)
const LABELS = {
  placed:            'Pre-order placed',
  deposit_paid:      'Deposit charged',
  in_transit:        'Out for delivery',
  delivered:         'Delivered',
  balance_paid:      'Balance charged',
  balance_failed:    'Balance payment failed',
  balance_cancelled: 'Balance will not be charged',
  cancelled:         'Order cancelled',
  refunded:          'Order refunded',
};

const timelineEvent = (type, detail = '') => ({
  type,
  label: LABELS[type] || type,
  at: new Date(),
  detail,
});

module.exports = { timelineEvent };
