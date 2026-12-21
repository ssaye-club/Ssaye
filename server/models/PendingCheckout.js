const mongoose = require('mongoose');
const orderItemSchema = require('./orderItemSchema');

// A cart that has been sent to Stripe but not paid yet. Kept apart from
// MarketplaceOrder so unpaid attempts never show up in order lists, revenue
// stats or procurement analytics. The webhook turns a paid one into a real order.
const pendingCheckoutSchema = new mongoose.Schema({
  user:          { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  customerName:  { type: String, required: true },
  customerEmail: { type: String, required: true },

  items:           { type: [orderItemSchema], required: true },
  subtotal:        { type: Number, required: true },
  couponCode:      { type: String, default: null },
  couponDiscount:  { type: Number, default: 0 },
  premiumDiscount: { type: Number, default: 0 },
  total:           { type: Number, required: true },

  // Pre-order split (orderType 'standard' = pay everything now)
  orderType:        { type: String, enum: ['standard', 'preorder'], default: 'standard' },
  depositPercent:   { type: Number },
  depositAmount:    { type: Number },
  balanceAmount:    { type: Number },
  expectedDelivery: { from: Date, to: Date, label: String },
  consentText:      { type: String },

  stripeSessionId: { type: String, default: null, index: true },
  status:          { type: String, enum: ['open', 'completed', 'expired'], default: 'open' },

  // Old attempts clean themselves up after a week
  createdAt:       { type: Date, default: Date.now, expires: 60 * 60 * 24 * 7 },
});

module.exports = mongoose.model('PendingCheckout', pendingCheckoutSchema);
