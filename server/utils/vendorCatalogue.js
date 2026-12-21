// Vendor-supplied products live in their own collection. In the shop (and in carts
// and orders) their id is "vp_" + the database id, so it can never clash with the
// numbered store products.
const VENDOR_ID = /^vp_([a-f0-9]{24})$/i;

// The database id inside a "vp_…" id, or null if it isn't a vendor product id
const vendorObjectId = (productId) => {
  const match = VENDOR_ID.exec(String(productId));
  return match ? match[1].toLowerCase() : null;
};

// A vendor product in the same shape as a store product
const toStoreProduct = (vp) => ({
  id: `vp_${vp._id}`,
  _id: vp._id,
  name: vp.name,
  brand: vp.brand,
  category: vp.category,
  price: vp.price,
  originalPrice: vp.originalPrice || null,
  rating: vp.rating || 0,
  reviews: vp.reviews || 0,
  stock: vp.stock,
  emoji: vp.emoji || '🛒',
  // Only surface a badge if the matching product cert is verified
  badge: (vp.badge && vp.certifications?.some((c) => c.certType === vp.badge && c.status === 'verified'))
    ? vp.badge
    : null,
  imageUrl: vp.imageData || vp.imageUrl || null,
  description: vp.description || '',
  unit: vp.unit || '',
  vendor: vp.vendorBusinessName,
  isVendorProduct: true,
});

module.exports = { vendorObjectId, toStoreProduct };
