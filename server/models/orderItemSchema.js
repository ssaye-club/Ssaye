const mongoose = require('mongoose');

// One line of an order. Shared by MarketplaceOrder and PendingCheckout.
module.exports = new mongoose.Schema({
  // a number for store products, "vp_…" for vendor products
  productId:  { type: mongoose.Schema.Types.Mixed, required: true },
  vendor:     { type: String, default: null },
  name:       { type: String, required: true },
  brand:      { type: String, required: true },
  category:   { type: String, required: true },
  emoji:      { type: String, required: true },
  price:      { type: Number, required: true },
  quantity:   { type: Number, required: true, min: 1 },
  lineTotal:  { type: Number, required: true },
}, { _id: false });
