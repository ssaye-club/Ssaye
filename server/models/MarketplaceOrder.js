const mongoose = require('mongoose');

const orderItemSchema = require('./orderItemSchema');

const marketplaceOrderSchema = new mongoose.Schema({
  // Auto-incrementing human-readable order number  e.g. "ORD-001"
  orderNumber: {
    type: String,
    unique: true,
  },

  // Reference to the user who placed the order
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  customerName:  { type: String, required: true },
  customerEmail: { type: String, required: true },

  items: {
    type: [orderItemSchema],
    required: true,
    validate: [(v) => v.length > 0, 'Order must have at least one item'],
  },

  subtotal:        { type: Number, required: true },
  deliveryFee:     { type: Number, default: 0 },
  couponCode:      { type: String, default: null },
  couponDiscount:  { type: Number, default: 0 },
  premiumDiscount: { type: Number, default: 0 },
  total:           { type: Number, required: true },

  status: {
    type: String,
    enum: ['pending', 'in-transit', 'delivered', 'cancelled', 'refunded'],
    default: 'pending',
  },

  // Optional: which vendor / store this is dispatched to
  dispatchedTo: { type: String, default: null },

  notes: { type: String, default: '' },

  // 'preorder' = deposit now, balance charged on delivery. Orders from before
  // pre-orders existed (or placed with PREORDER_ENABLED=false) are 'standard'.
  orderType: { type: String, enum: ['standard', 'preorder'], default: 'standard' },

  // When the customer can expect delivery (pre-orders)
  expectedDelivery: {
    from:  { type: Date },
    to:    { type: Date },
    label: { type: String },
  },

  // Split payment (pre-orders only)
  payment: {
    depositPercent:   { type: Number },
    depositAmount:    { type: Number },     // charged when the order was placed
    depositChargedAt: { type: Date },
    balanceAmount:    { type: Number },     // charged on delivery
    // pending → charging → paid | failed | requires_action | cancelled | none
    balanceStatus:    { type: String, enum: ['none', 'pending', 'charging', 'paid', 'failed', 'requires_action', 'cancelled'] },
    balanceChargedAt: { type: Date },
    balanceLastAttemptAt: { type: Date },
    balanceFailures:  { type: Number },
    balanceFailureReason: { type: String },
    // Saved at checkout so the balance can be charged later without the customer
    stripeCustomerId:      { type: String },
    stripePaymentMethodId: { type: String },
    stripeBalancePaymentIntentId: { type: String },
    // What the customer agreed to on the payment page (kept as evidence)
    consentText: { type: String },
  },

  // Everything that happened to the order, oldest first
  timeline: [{
    _id:    false,
    type:   { type: String },
    label:  { type: String },
    at:     { type: Date },
    detail: { type: String },
  }],

  // ── Stripe payment (absent on orders placed before online payment existed) ──
  stripeSessionId:       { type: String, unique: true, sparse: true },
  // For a pre-order this is the deposit payment; for a standard order, the full payment
  stripePaymentIntentId: { type: String, index: true, sparse: true },
  // false = placed with Stripe test keys. Test orders are kept out of revenue stats.
  livemode:              { type: Boolean },

  // Where to deliver, as entered on Stripe's checkout page
  shippingAddress: {
    name:       { type: String },
    line1:      { type: String },
    line2:      { type: String },
    city:       { type: String },
    state:      { type: String },
    postalCode: { type: String },
    country:    { type: String },
    phone:      { type: String },
  },
}, { timestamps: true });

// Auto-generate order number before saving (ORD-001, ORD-002 …)
marketplaceOrderSchema.pre('save', async function () {
  if (this.orderNumber) return;
  const count = await mongoose.model('MarketplaceOrder').countDocuments();
  this.orderNumber = `ORD-${String(count + 1).padStart(3, '0')}`;
});

module.exports = mongoose.model('MarketplaceOrder', marketplaceOrderSchema);
