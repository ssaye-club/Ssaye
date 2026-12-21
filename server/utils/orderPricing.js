const Product = require('../models/Product');
const Coupon  = require('../models/Coupon');
const User    = require('../models/User');
const VendorProduct = require('../models/VendorProduct');
const { vendorObjectId, toStoreProduct } = require('./vendorCatalogue');

const PREMIUM_DISCOUNT_PCT       = 10;   // % off for premium users
const PREMIUM_DISCOUNT_THRESHOLD = 50;   // minimum subtotal (dollars) to trigger it
const MAX_LINES                  = 100;
const MAX_QTY_PER_LINE           = 99;
const MIN_CHARGE_CENTS           = 50;   // Stripe's minimum charge in USD

// Smallest order we accept, in dollars, checked against the subtotal before any
// discount (so a discount can never push a qualifying cart back under the limit).
// Override with MIN_ORDER_AMOUNT; 0 turns the limit off.
const DEFAULT_MIN_ORDER = 100;
const minOrderAmount = () => {
  const raw = process.env.MIN_ORDER_AMOUNT;
  const value = Number(raw);
  return raw !== undefined && raw !== '' && Number.isFinite(value) && value >= 0 ? value : DEFAULT_MIN_ORDER;
};

// Thrown for problems the shopper should see (HTTP 400 with this message)
class CartError extends Error {}

const dollars = (cents) => cents / 100;

// Prices a cart entirely from the database. The browser only supplies
// product ids, quantities and a coupon code; any price it sends is ignored.
// All arithmetic is in whole cents to avoid floating-point drift.
async function priceCart({ userId, items, couponCode }) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new CartError('Your cart is empty.');
  }
  if (items.length > MAX_LINES) {
    throw new CartError(`A single order can have at most ${MAX_LINES} different products.`);
  }

  // Merge repeated products and validate the shape
  const wanted = new Map();
  for (const it of items) {
    // Store products have numeric ids, vendor products "vp_…" ids
    const vendorId  = vendorObjectId(it?.productId);
    const productId = vendorId ? `vp_${vendorId}` : Number(it?.productId);
    const quantity  = Number(it?.quantity);
    if (!vendorId && !Number.isInteger(productId)) {
      throw new CartError('One of the products in your cart is no longer available. Please refresh and try again.');
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY_PER_LINE) {
      throw new CartError(`Each product quantity must be a whole number from 1 to ${MAX_QTY_PER_LINE}.`);
    }
    wanted.set(productId, (wanted.get(productId) || 0) + quantity);
  }
  for (const qty of wanted.values()) {
    if (qty > MAX_QTY_PER_LINE) throw new CartError(`You can order at most ${MAX_QTY_PER_LINE} of one product.`);
  }

  const storeIds  = [...wanted.keys()].filter((key) => typeof key === 'number');
  const vendorIds = [...wanted.keys()].map(vendorObjectId).filter(Boolean);
  const [products, vendorProducts] = await Promise.all([
    storeIds.length  ? Product.find({ id: { $in: storeIds } }).lean() : [],
    vendorIds.length ? VendorProduct.find({ _id: { $in: vendorIds }, isListed: true }).lean() : [],
  ]);
  const byId = new Map();
  for (const p of products) if (!byId.has(p.id)) byId.set(p.id, p);
  for (const vp of vendorProducts) byId.set(`vp_${vp._id}`, toStoreProduct(vp));

  const lines = [];
  for (const [productId, quantity] of wanted) {
    const p = byId.get(productId);
    if (!p) throw new CartError('One of the products in your cart is no longer available. Please refresh and try again.');
    if (p.stock === 'Out of Stock') throw new CartError(`${p.name} is out of stock. Please remove it from your cart.`);
    const unitCents = Math.round(p.price * 100);
    lines.push({
      productId,
      name:      p.name,
      brand:     p.brand,
      category:  p.category,
      emoji:     p.emoji,
      vendor:    p.vendor || null,
      unitCents,
      quantity,
      lineCents: unitCents * quantity,
    });
  }

  const subtotalCents = lines.reduce((s, l) => s + l.lineCents, 0);

  const minimumCents = Math.round(minOrderAmount() * 100);
  if (subtotalCents < minimumCents) {
    throw new CartError(
      `The minimum order is $${dollars(minimumCents).toFixed(2)}. Add $${dollars(minimumCents - subtotalCents).toFixed(2)} more to place your order.`
    );
  }

  // Coupon: must belong to this user, be unused and unexpired
  let couponDoc = null;
  let couponDiscountCents = 0;
  if (couponCode) {
    couponDoc = await Coupon.findOne({ code: String(couponCode).toUpperCase().trim() });
    if (!couponDoc || String(couponDoc.issuedTo) !== String(userId) || couponDoc.usedAt || couponDoc.expiresAt < new Date()) {
      throw new CartError('Invalid or expired coupon code.');
    }
    couponDiscountCents = Math.round((subtotalCents * couponDoc.discountPct) / 100);
  }

  // Premium members: 10% off orders of $50 or more (read from the database, not the token)
  let premiumDiscountCents = 0;
  const dbUser = await User.findById(userId).select('isPremium').lean();
  if (dbUser?.isPremium && subtotalCents >= PREMIUM_DISCOUNT_THRESHOLD * 100) {
    premiumDiscountCents = Math.round((subtotalCents * PREMIUM_DISCOUNT_PCT) / 100);
  }

  const totalCents = Math.max(0, subtotalCents - couponDiscountCents - premiumDiscountCents);
  if (totalCents < MIN_CHARGE_CENTS) {
    throw new CartError('The order total must be at least $0.50 to pay online.');
  }

  return {
    lines,
    subtotalCents,
    couponDiscountCents,
    premiumDiscountCents,
    totalCents,
    couponCode: couponDoc ? couponDoc.code : null,
    // Shaped for MarketplaceOrder / PendingCheckout (dollars)
    orderItems: lines.map((l) => ({
      productId: l.productId,
      name:      l.name,
      brand:     l.brand,
      category:  l.category,
      emoji:     l.emoji,
      vendor:    l.vendor,
      price:     dollars(l.unitCents),
      quantity:  l.quantity,
      lineTotal: dollars(l.lineCents),
    })),
    subtotal:        dollars(subtotalCents),
    couponDiscount:  dollars(couponDiscountCents),
    premiumDiscount: dollars(premiumDiscountCents),
    total:           dollars(totalCents),
  };
}

module.exports = { priceCart, CartError, minOrderAmount };
