// The shopping cart lives in localStorage as { [productId]: quantity } so the
// marketplace, product pages and navbar all see the same cart. Every write also
// fires an event, which is how the navbar badge updates the moment anything changes.
const KEY = 'ssaye_cart';
export const CART_EVENT = 'ssaye-cart-changed';

export function readCart() {
  try {
    const cart = JSON.parse(localStorage.getItem(KEY) || '{}');
    return cart && typeof cart === 'object' ? cart : {};
  } catch {
    return {};
  }
}

export function writeCart(cart) {
  localStorage.setItem(KEY, JSON.stringify(cart));
  window.dispatchEvent(new Event(CART_EVENT));
}

// Total number of units in the cart
export function cartCount(cart = readCart()) {
  return Object.values(cart).reduce((sum, qty) => sum + (Number(qty) > 0 ? Number(qty) : 0), 0);
}
