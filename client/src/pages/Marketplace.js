import React, { useState, useMemo, useContext, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { readCart, writeCart } from '../utils/cart';
import { Helmet } from 'react-helmet-async';
import { AuthContext } from '../context/AuthContext';
import MarketplaceHero from '../components/MarketplaceHero';
import { usePreorderInfo, splitDeposit, amountShortOfMinimum } from '../hooks/usePreorderInfo';
import './Marketplace.css';

const API_URL = process.env.REACT_APP_API_URL || '';

const CATEGORIES = [
  "All Products",
  "Dal & Lentils",
  "Rice & Grains",
  "Spices & Masala",
  "Atta & Flour",
  "Oils & Ghee",
  "Snacks & Namkeen",
  "Pickles & Chutneys",
  "Frozen Foods",
  "Dairy & Paneer",
  "Tea, Coffee & Drinks",
  "Sweets & Mithai",
  "Fresh Produce",
  "Meat & Seafood",
  "Pooja Items",
  "Nuts, Dry Fruits & Seeds",
  "Noodles & Ready to Eat",
  "Personal Care & Health",
];

const CATEGORY_ICONS = {
  "Dal & Lentils":        "🫘",
  "Rice & Grains":        "🌾",
  "Spices & Masala":      "🌶️",
  "Atta & Flour":         "🌾",
  "Oils & Ghee":          "🫙",
  "Snacks & Namkeen":     "🍿",
  "Pickles & Chutneys":   "🥭",
  "Frozen Foods":         "❄️",
  "Dairy & Paneer":       "🧀",
  "Tea, Coffee & Drinks": "☕",
  "Sweets & Mithai":      "🍮",
  "Fresh Produce":        "🥬",
  "Meat & Seafood":       "🥩",
  "Pooja Items":          "🪔",
  "Nuts, Dry Fruits & Seeds": "🥜",
  "Noodles & Ready to Eat":   "🍜",
  "Personal Care & Health":   "🧴",
};

const SORT_OPTIONS = [
  { value: "popular",    label: "Most Popular" },
  { value: "price-asc",  label: "Price: Low to High" },
  { value: "price-desc", label: "Price: High to Low" },
  { value: "rating",     label: "Top Rated" },
  { value: "name",       label: "Name: A–Z" },
];

// ─── Login Prompt Modal ───────────────────────────────────────────────────────
// Visitors who are not logged in can browse this many pages (the server enforces it too)
const GUEST_MAX_PAGES = 2;

function LoginPromptModal({ onClose, onLogin, title = 'Sign in to add items', message = 'You need a Ssaye account to add products to your cart and place orders.' }) {
  return (
    <div className="mp-modal-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="mp-modal-title">
      <div className="mp-modal" onClick={(e) => e.stopPropagation()}>
        <button className="mp-modal-close" onClick={onClose} aria-label="Close">✕</button>
        <div className="mp-modal-icon">🔒</div>
        <h2 className="mp-modal-title" id="mp-modal-title">{title}</h2>
        <p className="mp-modal-body">
          {message} It only takes a minute to sign up.
        </p>
        <div className="mp-modal-actions">
          <button className="mp-modal-btn-primary" onClick={onLogin}>Sign In</button>
          <button className="mp-modal-btn-secondary" onClick={onClose}>Continue Browsing</button>
        </div>
        <p className="mp-modal-signup">
          Don't have an account?{' '}
          <a href="/signup" className="mp-modal-link">Create one for free</a>
        </p>
      </div>
    </div>
  );
}

// ─── Buy Now Modal ────────────────────────────────────────────────────────────
function BuyNowModal({ product, quantity, onAddToCart, onClose }) {
  const { token, user } = useContext(AuthContext);
  const preorder = usePreorderInfo();
  const [placing, setPlacing] = useState(false);
  const [error,   setError]   = useState(null);

  // Same discount rule the server applies, so the amounts shown match what Stripe will charge
  const subtotal = product.price * quantity;
  const premiumOff = user?.isPremium && subtotal >= PREMIUM_DISCOUNT_THRESHOLD
    ? parseFloat(((subtotal * PREMIUM_DISCOUNT_PCT) / 100).toFixed(2)) : 0;
  const orderTotal = subtotal - premiumOff;
  const belowMin = amountShortOfMinimum(subtotal, preorder?.minOrderAmount) > 0;
  const split = preorder?.enabled && !belowMin ? splitDeposit(orderTotal, preorder.depositPercent) : null;

  // Hands the shopper to Stripe's secure payment page. The order is only
  // created once Stripe confirms the payment.
  const handleConfirm = async () => {
    setPlacing(true);
    setError(null);
    let redirecting = false;
    try {
      const res = await fetch(`${API_URL}/api/marketplace-orders/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type':  'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ items: [{ productId: product.id, quantity }] }),
      });
      const data = await res.json();
      if (data.success && data.url) {
        redirecting = true;
        window.location.href = data.url;
      } else {
        setError(data.message || 'Could not start payment. Please try again.');
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      if (!redirecting) setPlacing(false);
    }
  };

  return (
    <div className="mp-modal-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="bn-modal-title">
      <div className="mp-modal" onClick={(e) => e.stopPropagation()}>
        <button className="mp-modal-close" onClick={onClose} aria-label="Close">✕</button>
        <div className="mp-modal-icon">{product.emoji}</div>
        <h2 className="mp-modal-title" id="bn-modal-title">Review &amp; Pay</h2>
        <p className="mp-modal-body">
          <strong>{product.name}</strong><br />
          Qty: {quantity} · Total: <strong>${(product.price * quantity).toFixed(2)}</strong>
        </p>
        {belowMin ? (
          <p className="mp-min-order">
            The minimum order is <strong>${preorder.minOrderAmount.toFixed(2)}</strong>. This comes to ${subtotal.toFixed(2)},
            so add it to your cart and keep shopping.
          </p>
        ) : split ? (
          <div className="mp-preorder-box">
            <div className="mp-preorder-row"><span>Order total{premiumOff > 0 ? ' (after Premium discount)' : ''}</span><span>${orderTotal.toFixed(2)}</span></div>
            <div className="mp-preorder-row mp-preorder-row--now"><span>Pay today ({preorder.depositPercent}%)</span><strong>${split.deposit.toFixed(2)}</strong></div>
            {split.balance > 0 && <div className="mp-preorder-row"><span>Charged on delivery</span><span>${split.balance.toFixed(2)}</span></div>}
            <p className="mp-preorder-note">Pre-order · delivery in {preorder.deliveryLabel}.{split.balance > 0 ? ' The balance is charged to the same card when your order is delivered.' : ''}</p>
          </div>
        ) : (
          <p className="mp-modal-body" style={{ fontSize: '0.8rem', opacity: 0.75 }}>
            You'll enter your delivery details and pay securely on the next page.
          </p>
        )}
        {preorder?.enabled && !preorder.open && <p className="mp-checkout-error" style={{ marginBottom: '0.75rem' }}>{preorder.message}</p>}
        {error && <p className="mp-checkout-error" style={{ marginBottom: '0.75rem' }}>{error}</p>}
        <div className="mp-modal-actions">
          {belowMin ? (
            <button className="mp-buy-now-confirm-btn" onClick={() => { onAddToCart(product); onClose(); }}>
              Add to Cart
            </button>
          ) : (
            <button className="mp-buy-now-confirm-btn" onClick={handleConfirm} disabled={placing || (preorder?.enabled && !preorder.open)}>
              {placing ? 'Redirecting to payment…' : split ? `Pay $${split.deposit.toFixed(2)} deposit` : 'Continue to Payment'}
            </button>
          )}
          <button className="mp-modal-btn-secondary" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

// ─── Star Rating ──────────────────────────────────────────────────────────────
function StarRating({ rating }) {
  return (
    <span className="mp-stars" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((s) => (
        <span key={s} className={s <= Math.round(rating) ? "mp-star filled" : "mp-star"}>★</span>
      ))}
    </span>
  );
}

// ─── Product Card ─────────────────────────────────────────────────────────────
function ProductCard({ product, qty, onAdd, onRemove, onViewDetails, onBuyNow, isWishlisted, onToggleWishlist }) {
  const discount = product.originalPrice
    ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
    : null;
  const outOfStock = product.stock === 'Out of Stock';
  const [imgError, setImgError] = useState(false);
  const showImage = product.imageUrl && !imgError;

  return (
    <div className="mp-card">
      {/* ── Image area ── */}
      <div className="mp-card-img" onClick={() => onViewDetails(product)}>

        {/* Top-left: sale / stock / type badge — one at a time, priority order */}
        {outOfStock ? (
          <span className="mp-badge mp-badge-oos">Out of Stock</span>
        ) : discount ? (
          <span className="mp-badge mp-badge-sale">{discount}% OFF</span>
        ) : product.badge === "Low" ? (
          <span className="mp-badge mp-badge-low">Low Stock</span>
        ) : product.badge === "Organic" ? (
          <span className="mp-badge mp-badge-organic">Organic</span>
        ) : product.badge === "Fresh" ? (
          <span className="mp-badge mp-badge-fresh">Fresh</span>
        ) : product.badge === "Halal" ? (
          <span className="mp-badge mp-badge-halal">Halal</span>
        ) : null}

        {/* Top-right: wishlist heart (the wishlist only holds store products) */}
        {!product.isVendorProduct && (
          <button
            className={`mp-card-heart${isWishlisted ? ' mp-card-heart--active' : ''}`}
            onClick={(e) => { e.stopPropagation(); onToggleWishlist(product); }}
            aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
          >
            <svg width="18" height="18" viewBox="0 0 24 24"
              fill={isWishlisted ? 'currentColor' : 'none'}
              stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
            </svg>
          </button>
        )}

        {/* Real product image — emoji shown as fallback if URL missing or fails */}
        {showImage ? (
          <img
            src={product.imageUrl}
            alt={product.name}
            className="mp-product-img"
            onError={() => setImgError(true)}
          />
        ) : (
          <span className="mp-emoji" role="img" aria-label={product.name}>
            {product.emoji}
          </span>
        )}

        {/* Compare hint on hover */}
        <div className="mp-compare-hint">📊 Compare Prices</div>
      </div>

      {/* ── Card body ── */}
      <div className="mp-card-body">
        <p className="mp-brand">{product.brand}</p>
        <h3
          className="mp-name mp-name-link"
          onClick={() => onViewDetails(product)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && onViewDetails(product)}
        >
          {product.name}
        </h3>

        <div className="mp-rating-row">
          <StarRating rating={product.rating} />
          <span className="mp-review-count">({product.reviews.toLocaleString()})</span>
        </div>

        <div className="mp-price-row">
          <span className="mp-price">${product.price.toFixed(2)}</span>
          {product.originalPrice && (
            <span className="mp-original-price">${product.originalPrice.toFixed(2)}</span>
          )}
        </div>

        {/* Quantity stepper or Add + Buy Now buttons */}
        {outOfStock ? (
          <button className="mp-add-btn mp-add-btn--disabled" disabled aria-disabled="true">
            Out of Stock
          </button>
        ) : qty > 0 ? (
          <div className="mp-qty-row">
            <button className="mp-qty-btn" onClick={() => onRemove(product.id)} aria-label="Remove one">−</button>
            <span className="mp-qty-count">{qty}</span>
            <button className="mp-qty-btn mp-qty-btn--add" onClick={() => onAdd(product)} aria-label="Add one more">+</button>
          </div>
        ) : (
          <button
            className="mp-add-btn"
            onClick={() => onAdd(product)}
            aria-label={`Add ${product.name} to cart`}
          >
            <svg className="mp-add-btn-icon" width="16" height="16" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="2.5"
              strokeLinecap="round" strokeLinejoin="round">
              <circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/>
              <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
            </svg>
            Add to Cart
          </button>
        )}
        {!outOfStock && (
          <button
            className="mp-buy-now-btn"
            onClick={() => onBuyNow(product)}
            aria-label={`Buy ${product.name} now`}
          >
            Buy Now
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Cart Page ────────────────────────────────────────────────────────────────
const PREMIUM_DISCOUNT_PCT       = 10;
const PREMIUM_DISCOUNT_THRESHOLD = 50;

function CartPage({ cart, products, loadingItems, onAdd, onRemove, onClearItem, onClearAll, onBack }) {
  const { token, user } = useContext(AuthContext);
  const cartItems = products.filter((p) => cart[p.id] > 0);
  const subtotal  = cartItems.reduce((sum, p) => sum + p.price * cart[p.id], 0);
  const totalQty  = cartItems.reduce((s, p) => s + cart[p.id], 0);

  const [checkingOut,     setCheckingOut]     = useState(false);
  const [checkoutError,   setCheckoutError]   = useState(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Coupon state
  const [couponInput,    setCouponInput]    = useState('');
  const [couponApplied,  setCouponApplied]  = useState(null); // { code, discountPct }
  const [couponError,    setCouponError]    = useState('');
  const [couponLoading,  setCouponLoading]  = useState(false);

  // Premium discount (client-side preview — server re-validates)
  const premiumDiscount = user?.isPremium && subtotal >= PREMIUM_DISCOUNT_THRESHOLD
    ? parseFloat(((subtotal * PREMIUM_DISCOUNT_PCT) / 100).toFixed(2))
    : 0;
  const couponDiscount = couponApplied
    ? parseFloat(((subtotal * couponApplied.discountPct) / 100).toFixed(2))
    : 0;
  const total = Math.max(0, subtotal - premiumDiscount - couponDiscount);

  // Pre-order: only a deposit is charged now, the rest on delivery
  const preorder = usePreorderInfo();
  const split = preorder?.enabled ? splitDeposit(total, preorder.depositPercent) : null;
  const preorderClosed = !!preorder?.enabled && !preorder.open;

  // Minimum order (on the subtotal, before discounts)
  const minOrder = preorder?.minOrderAmount || 0;
  const shortBy  = amountShortOfMinimum(subtotal, minOrder);
  const belowMin = shortBy > 0;

  const handleApplyCoupon = async () => {
    if (!couponInput.trim()) return;
    setCouponLoading(true);
    setCouponError('');
    try {
      const res  = await fetch(`${API_URL}/api/coupons/validate`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body:    JSON.stringify({ code: couponInput.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        setCouponApplied({ code: data.code, discountPct: data.discountPct });
        setCouponInput('');
      } else {
        setCouponError(data.message || 'Invalid coupon');
      }
    } catch {
      setCouponError('Could not validate coupon');
    } finally {
      setCouponLoading(false);
    }
  };

  // Hands the shopper to Stripe's secure payment page. The cart is cleared when
  // they come back from a successful payment, and kept if they cancel.
  const handleCheckout = async () => {
    setCheckingOut(true);
    setCheckoutError(null);
    let redirecting = false;
    try {
      const items = cartItems.map((p) => ({ productId: p.id, quantity: cart[p.id] }));
      const res = await fetch(`${API_URL}/api/marketplace-orders/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ items, couponCode: couponApplied?.code || null }),
      });
      const data = await res.json();
      if (data.success && data.url) {
        redirecting = true;
        window.location.href = data.url;
      } else {
        setCheckoutError(data.message || 'Could not start payment. Please try again.');
      }
    } catch {
      setCheckoutError('Could not reach the server. Please try again.');
    } finally {
      if (!redirecting) setCheckingOut(false);
    }
  };

  return (
    <div className="mp-cart-page">
      {/* header */}
      <div className="mp-cart-header">
        <button className="mp-cart-back" onClick={onBack}>
          ← Continue Shopping
        </button>
        <div>
          <h1 className="mp-cart-title">Your Cart</h1>
          <p className="mp-cart-subtitle">{cartItems.length} product{cartItems.length !== 1 ? "s" : ""} · {totalQty} unit{totalQty !== 1 ? "s" : ""} in your cart</p>
        </div>
        {cartItems.length > 0 && (
          confirmClearAll ? (
            <div className="mp-cart-clear-confirm">
              <span>Clear all items?</span>
              <button className="mp-cart-clear-yes" onClick={() => { onClearAll(); setConfirmClearAll(false); }}>Yes, clear</button>
              <button className="mp-cart-clear-no" onClick={() => setConfirmClearAll(false)}>Cancel</button>
            </div>
          ) : (
            <button className="mp-cart-clear-btn" onClick={() => setConfirmClearAll(true)}>
              Clear Cart
            </button>
          )
        )}
      </div>

      {cartItems.length === 0 && loadingItems ? (
        <div className="mp-cart-empty"><p>Loading your cart…</p></div>
      ) : cartItems.length === 0 ? (
        <div className="mp-cart-empty">
          <span className="mp-cart-empty-icon">🛒</span>
          <h2>Your cart is empty</h2>
          <p>Add some items from the marketplace to get started.</p>
          <button className="mp-cart-back-btn" onClick={onBack}>Browse Products</button>
        </div>
      ) : (
        <div className="mp-cart-layout">
          {/* item list */}
          <div className="mp-cart-items">
            {cartItems.map((product) => (
              <div key={product.id} className="mp-cart-row">
                <div className="mp-cart-row-img">
                  <span className="mp-cart-emoji">{product.emoji}</span>
                </div>
                <div className="mp-cart-row-info">
                  <p className="mp-cart-row-brand">{product.brand.toUpperCase()}</p>
                  <p className="mp-cart-row-name">{product.name}</p>
                  <p className="mp-cart-row-unit">${product.price.toFixed(2)} each</p>
                  {product.stock === 'Out of Stock' && (
                    <p className="mp-cart-row-oos">Out of stock — please remove it to check out</p>
                  )}
                </div>
                <div className="mp-cart-row-controls">
                  <div className="mp-qty-row">
                    <button className="mp-qty-btn" onClick={() => onRemove(product.id)} aria-label="Remove one">−</button>
                    <span className="mp-qty-count">{cart[product.id]}</span>
                    <button className="mp-qty-btn mp-qty-btn--add" onClick={() => onAdd(product)} aria-label="Add one more">+</button>
                  </div>
                  <p className="mp-cart-row-subtotal">
                    ${(product.price * cart[product.id]).toFixed(2)}
                  </p>
                  <button
                    className="mp-cart-remove"
                    onClick={() => onClearItem(product.id)}
                    aria-label={`Remove ${product.name}`}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* order summary */}
          <div className="mp-cart-summary">
            <h2 className="mp-cart-summary-title">Order Summary</h2>
            <div className="mp-cart-summary-row">
              <span>Subtotal ({totalQty} unit{totalQty !== 1 ? "s" : ""})</span>
              <span>${subtotal.toFixed(2)}</span>
            </div>
            <div className="mp-cart-summary-row">
              <span>Delivery</span>
              <span className="mp-cart-free">FREE</span>
            </div>

            {/* Premium discount row */}
            {user?.isPremium && subtotal >= PREMIUM_DISCOUNT_THRESHOLD && (
              <div className="mp-cart-summary-row mp-cart-discount-row">
                <span>⭐ Premium discount (10%)</span>
                <span className="mp-cart-discount-amt">−${premiumDiscount.toFixed(2)}</span>
              </div>
            )}
            {user?.isPremium && subtotal > 0 && subtotal < PREMIUM_DISCOUNT_THRESHOLD && minOrder < PREMIUM_DISCOUNT_THRESHOLD && (
              <p className="mp-cart-premium-hint">
                Add ${(PREMIUM_DISCOUNT_THRESHOLD - subtotal).toFixed(2)} more to unlock your 10% premium discount!
              </p>
            )}

            {/* Coupon section */}
            {couponApplied ? (
              <div className="mp-cart-summary-row mp-cart-discount-row">
                <span>🎟 Coupon ({couponApplied.code})</span>
                <span className="mp-cart-discount-amt">
                  −${couponDiscount.toFixed(2)}
                  <button className="mp-coupon-remove" onClick={() => setCouponApplied(null)} title="Remove coupon">✕</button>
                </span>
              </div>
            ) : (
              <div className="mp-coupon-row">
                <input
                  className="mp-coupon-input"
                  type="text"
                  placeholder="Coupon code"
                  value={couponInput}
                  onChange={e => { setCouponInput(e.target.value); setCouponError(''); }}
                  onKeyDown={e => e.key === 'Enter' && handleApplyCoupon()}
                />
                <button
                  className="mp-coupon-apply"
                  onClick={handleApplyCoupon}
                  disabled={couponLoading || !couponInput.trim()}
                >
                  {couponLoading ? '…' : 'Apply'}
                </button>
                {couponError && <p className="mp-coupon-error">{couponError}</p>}
              </div>
            )}

            <div className="mp-cart-summary-divider" />
            <div className="mp-cart-summary-row mp-cart-summary-total">
              <span>Total</span>
              <span>${total.toFixed(2)}</span>
            </div>
            {belowMin && !loadingItems && (
              <div className="mp-min-order" role="status">
                Minimum order is <strong>${minOrder.toFixed(2)}</strong>. Add <strong>${shortBy.toFixed(2)}</strong> more to check out.
                <div className="mp-min-order-bar"><span style={{ width: `${Math.min(100, (subtotal / minOrder) * 100)}%` }} /></div>
              </div>
            )}
            {split && !belowMin && (
              <div className="mp-preorder-box">
                <div className="mp-preorder-row mp-preorder-row--now">
                  <span>Pay today ({preorder.depositPercent}%)</span>
                  <strong>${split.deposit.toFixed(2)}</strong>
                </div>
                {split.balance > 0 && (
                  <div className="mp-preorder-row">
                    <span>Charged on delivery</span>
                    <span>${split.balance.toFixed(2)}</span>
                  </div>
                )}
                <p className="mp-preorder-note">
                  Pre-order · delivery in {preorder.deliveryLabel}.
                  {split.balance > 0 && ' By paying, you authorise us to charge the balance to the same card when your order is delivered.'}
                </p>
              </div>
            )}
            {preorderClosed && <p className="mp-checkout-error">{preorder.message}</p>}
            {checkoutError && (
              <p className="mp-checkout-error">{checkoutError}</p>
            )}
            <button
              className="mp-cart-checkout"
              onClick={handleCheckout}
              disabled={checkingOut || preorderClosed || belowMin || loadingItems}
            >
              {checkingOut ? 'Redirecting to payment…'
                : loadingItems ? 'Loading your cart…'
                : belowMin ? `Add $${shortBy.toFixed(2)} more to order`
                : split ? `Pay $${split.deposit.toFixed(2)} deposit` : 'Proceed to Payment'}
            </button>
            <button className="mp-cart-back-btn mp-cart-back-btn--outline" onClick={onBack}>
              Continue Shopping
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Suggested For You strip ──────────────────────────────────────────────────
function SuggestedForYou({ products, cart, onAdd, onRemove, onViewDetails, onBuyNow }) {
  if (!products || products.length === 0) return null;

  return (
    <div className="mp-suggestions">
      <div className="mp-suggestions-header">
        <span className="mp-suggestions-icon">✨</span>
        <h2 className="mp-suggestions-title">Suggested For You</h2>
        <span className="mp-suggestions-sub">Based on your searches &amp; purchases</span>
      </div>
      <div className="mp-suggestions-track">
        {products.map((p) => {
          const qty = cart[p.id] || 0;
          const discount = p.originalPrice
            ? Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100)
            : null;
          return (
            <div key={p.id} className="mp-sug-card">
              <div className="mp-sug-img" onClick={() => onViewDetails(p)}>
                {discount && <span className="mp-badge mp-badge-sale mp-sug-badge">{discount}% OFF</span>}
                {p.imageUrl
                  ? <img src={p.imageUrl} alt={p.name} className="mp-product-img" onError={(e) => { e.currentTarget.style.display='none'; }} />
                  : <span className="mp-emoji" role="img" aria-label={p.name}>{p.emoji}</span>
                }
              </div>
              <div className="mp-sug-body">
                <p className="mp-brand">{p.brand}</p>
                <p className="mp-sug-name" onClick={() => onViewDetails(p)}>{p.name}</p>
                <p className="mp-sug-price">${p.price.toFixed(2)}</p>
                {p.stock === 'Out of Stock' ? (
                  <button className="mp-sug-add mp-add-btn--disabled" disabled aria-disabled="true">Out of Stock</button>
                ) : qty > 0 ? (
                  <div className="mp-qty-row mp-sug-qty">
                    <button className="mp-qty-btn" onClick={() => onRemove(p.id)}>−</button>
                    <span className="mp-qty-count">{qty}</span>
                    <button className="mp-qty-btn mp-qty-btn--add" onClick={() => onAdd(p)}>+</button>
                  </div>
                ) : (
                  <button className="mp-sug-add" onClick={() => onAdd(p)}>Add to Cart</button>
                )}
                {p.stock !== 'Out of Stock' && (
                  <button className="mp-buy-now-btn mp-sug-buynow" onClick={() => onBuyNow(p)}>Buy Now</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
function Marketplace() {
  const { isAuthenticated, token } = useContext(AuthContext);
  const navigate = useNavigate();
  const location = useLocation();

  // Stripe sends shoppers back here with ?payment=cancelled if they back out of paying.
  // Show a notice once, then tidy the address bar. The cart is untouched.
  const preorderInfo = usePreorderInfo();
  const [searchParams, setSearchParams] = useSearchParams();
  const [paymentCancelled, setPaymentCancelled] = useState(() => searchParams.get('payment') === 'cancelled');
  useEffect(() => {
    if (searchParams.get('payment')) setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  const [activeCategory,    setActiveCategory]    = useState("All Products");
  const [searchQuery,       setSearchQuery]       = useState("");
  const [sortBy,            setSortBy]            = useState("popular");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [showCart,          setShowCart]          = useState(false);
  const [showLoginPrompt,   setShowLoginPrompt]   = useState(false);
  const [buyNowProduct,     setBuyNowProduct]     = useState(null);

  // cart: { [productId]: quantity } — persisted in localStorage so ProductDetail page shares it
  // Only restore from localStorage if a token exists; guests always start with an empty cart
  const [cart, setCart] = useState(() => localStorage.getItem('token') ? readCart() : {});

  const [products,     setProducts]     = useState([]);
  const [loadingProds, setLoadingProds] = useState(true);
  const [prodError,    setProdError]    = useState(null);
  const [totalCount,   setTotalCount]   = useState(0);
  const [currentPage,  setCurrentPage]  = useState(1);
  const [totalPages,   setTotalPages]   = useState(1);
  const [categoryCounts, setCategoryCounts] = useState({});

  const [suggestions, setSuggestions] = useState([]);
  const [fuzzySuggestion, setFuzzySuggestion] = useState(null);
  const [wishlist, setWishlist] = useState(new Set()); // Set of productIds

  // All products ever seen (main grid + suggestions) — used so cart items from
  // suggestions are visible in CartPage even when not on the current grid page
  const [productCatalogue, setProductCatalogue] = useState({});

  // Merge newly fetched products into the catalogue so cart can display them regardless of page
  useEffect(() => {
    if (products.length > 0) {
      setProductCatalogue(prev => {
        const next = { ...prev };
        products.forEach(p => { next[p.id] = p; });
        return next;
      });
    }
  }, [products]);

  useEffect(() => {
    if (suggestions.length > 0) {
      setProductCatalogue(prev => {
        const next = { ...prev };
        suggestions.forEach(p => { next[p.id] = p; });
        return next;
      });
    }
  }, [suggestions]);

  // The cart can hold products that are not on the page currently loaded (another
  // page or category, or added from a product page). Fetch those when the cart is
  // opened, so it lists, totals and orders every item.
  const requestedCartIds = useRef(new Set());
  const [loadingCartItems, setLoadingCartItems] = useState(false);
  useEffect(() => {
    if (!showCart) return;
    const missing = Object.keys(cart).filter((id) => cart[id] > 0 && !productCatalogue[id] && !requestedCartIds.current.has(id));
    if (missing.length === 0) return;
    missing.forEach((id) => requestedCartIds.current.add(id));
    setLoadingCartItems(true);
    Promise.all(missing.map((id) =>
      fetch(`${API_URL}/api/products/${id}`)
        .then((r) => r.json())
        .then((d) => (d.success ? d.product : null))
        .catch(() => { requestedCartIds.current.delete(id); return null; })
    )).then((found) => {
      setProductCatalogue((prev) => {
        const next = { ...prev };
        found.filter(Boolean).forEach((p) => { next[p.id] = p; });
        return next;
      });
      setLoadingCartItems(false);
    });
  }, [showCart, cart, productCatalogue]);

  // Persist cart to localStorage whenever it changes, pruning any zero/negative entries
  useEffect(() => {
    const clean = Object.fromEntries(Object.entries(cart).filter(([, q]) => q > 0));
    if (Object.keys(clean).length !== Object.keys(cart).length) {
      setCart(clean); // triggers another write on next render with the cleaned version
    } else {
      writeCart(clean);
    }
  }, [cart]);

  // When user logs in, reload cart from localStorage (in case another tab wrote to it)
  useEffect(() => {
    if (token) setCart(readCart());
  }, [token]);

  // Read ?cart=1 and ?category=X query params set by ProductDetail page
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('cart') === '1') setShowCart(true);
    const cat = params.get('category');
    if (cat && CATEGORIES.includes(cat)) setActiveCategory(cat);
    if (params.toString()) window.history.replaceState({}, '', '/marketplace');
    // location.key changes on every navigation, so the navbar's Cart link also
    // works when the shopper is already on this page
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch one page of products whenever filters/sort/page change
  const fetchProductsRef = useRef(null);
  useEffect(() => {
    setLoadingProds(true);
    setProdError(null);

    const params = new URLSearchParams({ page: currentPage, limit: 40, sort: sortBy });
    if (activeCategory !== 'All Products') params.set('category', activeCategory);
    if (searchQuery.trim()) params.set('search', searchQuery.trim());

    // Debounce: wait 350ms after last change before firing (avoids rapid requests while typing)
    clearTimeout(fetchProductsRef.current);
    fetchProductsRef.current = setTimeout(() => {
      // Helper function with timeout and one automatic retry on failure
      const fetchWithTimeout = (url, timeout = 15000) => {
        const attempt = () => Promise.race([
          fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined).then(r => {
            // 401 = "log in to see this page"; handled below rather than as a failure
            if (!r.ok && r.status !== 401) throw new Error(`HTTP ${r.status}`);
            return r.json();
          }),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Request timeout')), timeout)
          ),
        ]);
        return attempt().catch(() => new Promise(res => setTimeout(res, 1500)).then(attempt));
      };

      Promise.all([
        fetchWithTimeout(`${API_URL}/api/products?${params}`),
        fetchWithTimeout(`${API_URL}/api/products/category-counts${searchQuery.trim() ? `?search=${encodeURIComponent(searchQuery.trim())}` : ''}`),
      ])
        .then(async ([data, catData]) => {
          if (data && data.success) {
            setProducts(data.products || []);
            setTotalCount(data.total || 0);
            setTotalPages(data.pages || 1);
            // If no results and user typed a search query, try fuzzy suggestion
            if (data.total === 0 && searchQuery.trim().length >= 2) {
              try {
                const fuzzyRes = await fetchWithTimeout(`${API_URL}/api/products/fuzzy-suggest?q=${encodeURIComponent(searchQuery.trim())}`);
                setFuzzySuggestion(fuzzyRes.success ? fuzzyRes.suggestion : null);
              } catch {
                setFuzzySuggestion(null);
              }
            } else {
              setFuzzySuggestion(null);
            }
            setProdError(null);
          } else if (data && data.loginRequired) {
            // e.g. the saved login has expired while on a later page
            setShowLoginPrompt('browse');
            setCurrentPage(1);
          } else {
            setProdError('Failed to load products. Please try again.');
            setProducts([]);
          }
          if (catData && catData.success && catData.counts) {
            setCategoryCounts(catData.counts);
          } else {
            console.warn('Category counts failed to load:', catData);
            setCategoryCounts({});
          }
        })
        .catch((error) => {
          console.error('Products fetch error:', error);
          setProdError('Could not connect to the server. Please check your connection and try again.');
          setProducts([]);
          setCategoryCounts({});
        })
        .finally(() => setLoadingProds(false));
    }, searchQuery.trim() ? 350 : 0);

    return () => clearTimeout(fetchProductsRef.current);
  }, [activeCategory, searchQuery, sortBy, currentPage, token, API_URL]);

  // After logging out on a later page, go back to the start
  useEffect(() => {
    if (!token && currentPage > GUEST_MAX_PAGES) setCurrentPage(1);
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every page change goes through here: guests past the limit are asked to log in
  const goToPage = (n) => {
    if (!isAuthenticated() && n > GUEST_MAX_PAGES) { setShowLoginPrompt('browse'); return; }
    setCurrentPage(n);
  };

  // Reset to page 1 whenever filters or sort change
  useEffect(() => {
    setCurrentPage(1);
  }, [activeCategory, searchQuery, sortBy]);

  // Fetch wishlist whenever auth state changes
  useEffect(() => {
    if (!isAuthenticated() || !token) { setWishlist(new Set()); return; }
    fetch(`${API_URL}/api/wishlist`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => { if (d.success) setWishlist(new Set(d.items.map(i => i.productId))); })
      .catch(() => {});
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleWishlist = async (product) => {
    if (!isAuthenticated()) { setShowLoginPrompt(true); return; }
    const isWishlisted = wishlist.has(product.id);
    // Optimistic update
    setWishlist(prev => {
      const next = new Set(prev);
      isWishlisted ? next.delete(product.id) : next.add(product.id);
      return next;
    });
    try {
      if (isWishlisted) {
        await fetch(`${API_URL}/api/wishlist/${product.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
      } else {
        await fetch(`${API_URL}/api/wishlist`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            productId: product.id,
            name: product.name,
            brand: product.brand,
            category: product.category,
            price: product.price,
            emoji: product.emoji,
            imageUrl: product.imageUrl || null,
          }),
        });
      }
    } catch {
      // Revert optimistic update on failure
      setWishlist(prev => {
        const next = new Set(prev);
        isWishlisted ? next.add(product.id) : next.delete(product.id);
        return next;
      });
    }
  };

  // Fetch recommendations whenever auth state changes (login / logout)
  useEffect(() => {
    if (!isAuthenticated() || !token) { setSuggestions([]); return; }
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    
    fetch(`${API_URL}/api/recommendations`, { 
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal
    })
      .then((r) => {
        clearTimeout(timeoutId);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => { if (d.success && Array.isArray(d.products)) setSuggestions(d.products); })
      .catch((error) => {
        clearTimeout(timeoutId);
        console.warn('Failed to load recommendations:', error);
      });

    return () => {
      controller.abort();
      clearTimeout(timeoutId);
    };
  }, [token, API_URL]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounce search recording — fire after user stops typing for 1.5 s
  const searchDebounceRef = useRef(null);
  const recordSearch = (keyword) => {
    if (!isAuthenticated() || !token || !keyword.trim()) return;
    clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      
      fetch(`${API_URL}/api/products/search-activity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ keyword: keyword.trim() }),
        signal: controller.signal,
      })
        .catch((error) => {
          // Silently fail for analytics endpoint
          console.debug('Search activity record failed (non-critical):', error);
        })
        .finally(() => clearTimeout(timeoutId));
    }, 1500);
  };

  const addToCart = (product) => {
    if (!isAuthenticated()) { setShowLoginPrompt(true); return; }
    if (product.stock === 'Out of Stock') return;
    setCart((prev) => ({ ...prev, [product.id]: (prev[product.id] || 0) + 1 }));
  };

  const removeFromCart = (productId) => {
    setCart((prev) => {
      const newQty = (prev[productId] || 0) - 1;
      const next = { ...prev };
      if (newQty <= 0) { delete next[productId]; } else { next[productId] = newQty; }
      return next;
    });
  };

  const clearCartItem = (productId) => {
    setCart((prev) => { const next = { ...prev }; delete next[productId]; return next; });
  };

  const clearCart = () => { setCart({}); writeCart({}); };

  const handleBuyNow = (product) => {
    if (!isAuthenticated()) { setShowLoginPrompt(true); return; }
    setBuyNowProduct({ product, quantity: 1 });
  };

  const totalQty = Object.entries(cart).reduce((s, [id, qty]) => s + qty, 0);

  // ── Cart view ──
  if (showCart) {
    return (
      <div className="mp-page">
        <section className="mp-hero">
          <div className="mp-hero-content">
            <h1 className="mp-hero-title">SSAYE GROCERY CLUB</h1>
            <p className="mp-hero-tagline">Empowering communities through authentic South Asian flavours</p>
            <p className="mp-hero-subtitle">
              Ssaye Grocery Club delivers an authentic South Asian shopping experience — fresh produce,
              premium spices, trusted brands and frozen favourites, all in one place.
            </p>
          </div>
        </section>
        <CartPage
          cart={cart}
          products={Object.values(productCatalogue)}
          loadingItems={loadingCartItems}
          onAdd={addToCart}
          onRemove={removeFromCart}
          onClearItem={clearCartItem}
          onClearAll={clearCart}
          onBack={() => setShowCart(false)}
        />
        {showLoginPrompt && (
          <LoginPromptModal
            onClose={() => setShowLoginPrompt(false)}
            onLogin={() => navigate('/login')}
          />
        )}
      </div>
    );
  }

  // ── Marketplace view ──
  return (
    <div className="mp-page">
      <Helmet>
        <title>Ssaye Grocery Club — Authentic South Asian Groceries</title>
        <meta name="description" content="Shop 4,500+ authentic South Asian groceries online — dal, spices, rice, snacks, frozen foods and more. Delivered fresh to your door by Ssaye Grocery Club." />
        <meta property="og:title" content="Ssaye Grocery Club — Authentic South Asian Groceries" />
        <meta property="og:description" content="4,500+ South Asian grocery products including dal, spices, rice, snacks and frozen foods. Shop online with Ssaye Grocery Club." />
        <meta property="og:type" content="website" />
        <link rel="canonical" href="https://ssaye.club/marketplace" />
        <script type="application/ld+json">{JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Store",
          "name": "Ssaye Grocery Club",
          "description": "Authentic South Asian grocery store delivering fresh produce, premium spices, trusted brands and frozen favourites.",
          "url": "https://ssaye.club/marketplace",
          "servesCuisine": "South Asian",
          "priceRange": "$$",
          "hasMap": "https://ssaye.club/marketplace",
        })}</script>
      </Helmet>
      {/* ── Login prompt modal ── */}
      {showLoginPrompt && (
        <LoginPromptModal
          {...(showLoginPrompt === 'browse' && {
            title: 'Sign in to see more',
            message: `Guests can browse ${GUEST_MAX_PAGES} pages of products. Sign in to see them all.`,
          })}
          onClose={() => setShowLoginPrompt(false)}
          onLogin={() => navigate('/login')}
        />
      )}

      {paymentCancelled && (
        <div className="mp-pay-notice" role="status">
          <span>Payment cancelled — nothing was charged and your cart is still saved.</span>
          <button type="button" onClick={() => setPaymentCancelled(false)} aria-label="Dismiss">✕</button>
        </div>
      )}

      {/* ── Hero (with admin-editable announcement block on the left) ── */}
      <MarketplaceHero />

      {preorderInfo && !preorderInfo.enabled && preorderInfo.minOrderAmount > 0 && (
        <div className="mp-preorder-strip">Minimum order <strong>${preorderInfo.minOrderAmount.toFixed(2)}</strong></div>
      )}
      {preorderInfo?.enabled && (
        <div className={`mp-preorder-strip ${preorderInfo.open ? '' : 'mp-preorder-strip--closed'}`}>
          {preorderInfo.open
            ? <>📅 <strong>Pre-orders open for {preorderInfo.deliveryLabel}</strong> — pay only <strong>{preorderInfo.depositPercent}%</strong> today, the rest when your order is delivered.{preorderInfo.minOrderAmount > 0 && <> Minimum order <strong>${preorderInfo.minOrderAmount.toFixed(2)}</strong>.</>}</>
            : <>📅 {preorderInfo.message}</>}
        </div>
      )}

      {/* ── Layout ── */}
      <div className="mp-layout">

        {/* Mobile filter toggle */}
        <button
          className="mp-filter-toggle"
          onClick={() => setMobileFiltersOpen(!mobileFiltersOpen)}
          aria-expanded={mobileFiltersOpen}
        >
          {mobileFiltersOpen ? "✕ Close Filters" : "☰ Categories"}
        </button>

        {/* Backdrop — closes sidebar when tapping outside on mobile */}
        {mobileFiltersOpen && (
          <div className="mp-sidebar-backdrop" onClick={() => setMobileFiltersOpen(false)} aria-hidden="true" />
        )}

        {/* ── Sidebar ── */}
        <aside className={`mp-sidebar ${mobileFiltersOpen ? "mp-sidebar--open" : ""}`}>

          <h2 className="mp-sidebar-title">CATEGORIES</h2>
          <ul className="mp-category-list">
            {CATEGORIES.map((cat) => (
              <li key={cat}>
                <button
                  className={`mp-category-btn ${activeCategory === cat ? "mp-category-btn--active" : ""}`}
                  onClick={() => { setActiveCategory(cat); setMobileFiltersOpen(false); }}
                >
                  <span className="mp-cat-icon">{CATEGORY_ICONS[cat] ?? "🛒"}</span>
                  <span className="mp-cat-name">{cat}</span>
                  <span className="mp-cat-count">{categoryCounts[cat]}</span>
                </button>
              </li>
            ))}
          </ul>

          {/* Can't find it? */}
          <div className="mp-request-box">
            <p className="mp-request-label">🔍 CAN'T FIND IT?</p>
            <p className="mp-request-desc">Request a product or join the waitlist</p>
            <a
              href="https://docs.google.com/forms/d/e/1FAIpQLSf5WpeR_tzcpllmhIAC-O3eBeZjBT6zVQJA3RexP7Rm5AnPqA/viewform?usp=dialog" target="_blank" rel="noopener noreferrer"
              className="mp-request-btn"
            >
              Request Product
            </a>
          </div>
        </aside>

        {/* ── Main Grid ── */}
        <main className="mp-main">
          {/* Suggestions strip — only shown when not actively filtering */}
          {!searchQuery && activeCategory === "All Products" && (
            <SuggestedForYou
              products={suggestions}
              cart={cart}
              onAdd={addToCart}
              onRemove={removeFromCart}
              onViewDetails={(p) => navigate(`/product/${p.id}`)}
              onBuyNow={handleBuyNow}
            />
          )}

          <div className="mp-toolbar">
            {/* Search bar — left side */}
            <div className="mp-toolbar-search">
              <span className="mp-toolbar-search-icon">🔍</span>
              <input
                type="text"
                className="mp-toolbar-search-input"
                placeholder="Search products…"
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); setActiveCategory("All Products"); recordSearch(e.target.value); }}
              />
              {searchQuery && (
                <button
                  className="mp-search-clear"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                >✕</button>
              )}
            </div>

            {/* Right side: count + sort + cart */}
            <div className="mp-toolbar-right">
              <p className="mp-count">
                {totalCount.toLocaleString()} product{totalCount !== 1 ? "s" : ""}
                {searchQuery && <span className="mp-search-term"> for "{searchQuery}"</span>}
              </p>
              <div className="mp-sort-wrap">
                <label htmlFor="mp-sort" className="mp-sort-label">Sort:</label>
                <select
                  id="mp-sort"
                  className="mp-sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                >
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>

              {/* Cart button */}
              <button
                className="mp-toolbar-cart"
                onClick={() => setShowCart(true)}
                aria-label={`View cart — ${totalQty} item${totalQty !== 1 ? 's' : ''}`}
              >
                <span className="mp-toolbar-cart-label">
                  Cart{totalQty > 0 ? ` · ${totalQty}` : ''}
                </span>
                {totalQty > 0 && (
                  <span className="mp-toolbar-cart-badge">{totalQty}</span>
                )}
              </button>
            </div>
          </div>

          {prodError ? (
            <div className="mp-empty">
              <span className="mp-empty-icon">⚠️</span>
              <h3>Something went wrong</h3>
              <p>{prodError}</p>
              <button className="mp-empty-reset" onClick={() => window.location.reload()}>Try Again</button>
            </div>
          ) : !loadingProds && products.length === 0 ? (
            <div className="mp-empty">
              <span className="mp-empty-icon">🛍️</span>
              <h3>No products found</h3>
              {fuzzySuggestion ? (
                <p>
                  Did you mean{' '}
                  <button
                    className="mp-fuzzy-suggestion"
                    onClick={() => { setSearchQuery(fuzzySuggestion); setFuzzySuggestion(null); }}
                  >
                    "{fuzzySuggestion}"
                  </button>
                  ?
                </p>
              ) : (
                <p>Try a different category or search term</p>
              )}
              <button className="mp-empty-reset" onClick={() => { setSearchQuery(""); setActiveCategory("All Products"); setFuzzySuggestion(null); }}>
                Show All Products
              </button>
            </div>
          ) : (
            <div style={{ opacity: loadingProds ? 0.5 : 1, transition: 'opacity 0.15s' }}>
              <div className="mp-grid">
                {products.map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    qty={cart[p.id] || 0}
                    onAdd={addToCart}
                    onRemove={removeFromCart}
                    onViewDetails={(p) => navigate(`/product/${p.id}`)}
                    onBuyNow={handleBuyNow}
                    isWishlisted={wishlist.has(p.id)}
                    onToggleWishlist={toggleWishlist}
                  />
                ))}
              </div>

              {/* ── Pagination ── */}
              {totalPages > 1 && (
                <div className="mp-pagination">
                  <button
                    className="mp-page-btn"
                    onClick={() => goToPage(currentPage - 1)}
                    disabled={currentPage === 1 || loadingProds}
                  >‹ Prev</button>

                  {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                    const start = Math.max(1, Math.min(currentPage - 2, totalPages - 4));
                    return start + i;
                  }).map(n => (
                    <button
                      key={n}
                      className={`mp-page-btn ${n === currentPage ? 'mp-page-btn--active' : ''} ${!isAuthenticated() && n > GUEST_MAX_PAGES ? 'mp-page-btn--locked' : ''}`}
                      onClick={() => goToPage(n)}
                      disabled={loadingProds}
                      title={!isAuthenticated() && n > GUEST_MAX_PAGES ? 'Sign in to view this page' : undefined}
                    >{n}{!isAuthenticated() && n > GUEST_MAX_PAGES && <span aria-hidden="true"> 🔒</span>}</button>
                  ))}

                  <button
                    className="mp-page-btn"
                    onClick={() => goToPage(currentPage + 1)}
                    disabled={currentPage === totalPages || loadingProds}
                  >Next ›</button>

                  <span className="mp-page-info">
                    {totalCount.toLocaleString()} products · page {currentPage}/{totalPages}
                  </span>

                  {!isAuthenticated() && totalPages > GUEST_MAX_PAGES && (
                    <p className="mp-guest-note">
                      You can browse {GUEST_MAX_PAGES} pages as a guest.{' '}
                      <button type="button" onClick={() => setShowLoginPrompt('browse')}>Sign in to see all products</button>
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>


      {buyNowProduct && (
        <BuyNowModal
          product={buyNowProduct.product}
          quantity={buyNowProduct.quantity}
          onAddToCart={addToCart}
          onClose={() => setBuyNowProduct(null)}
        />
      )}
    </div>
  );
}

export default Marketplace;
