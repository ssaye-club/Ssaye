import { useEffect, useState } from 'react';

const API_URL = process.env.REACT_APP_API_URL || '';

// Fetched once per page load and shared by everything that needs it
let request = null;

// { enabled, open, message, depositPercent, deliveryLabel, minOrderAmount }, or null until loaded
// (or if the server can't be reached, in which case the shop just shows normal checkout wording).
// Dollars still needed to reach the minimum order (0 if met or there is no minimum).
// Compared in whole cents, like the server does.
export function amountShortOfMinimum(subtotal, minOrderAmount) {
  return Math.max(0, Math.round((minOrderAmount || 0) * 100) - Math.round(subtotal * 100)) / 100;
}

export function usePreorderInfo() {
  const [info, setInfo] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (!request) {
      request = fetch(`${API_URL}/api/marketplace-orders/preorder-info`)
        .then((r) => r.json())
        .catch(() => null);
    }
    request.then((data) => {
      if (!cancelled && data && data.success) setInfo(data);
    });
    return () => { cancelled = true; };
  }, []);

  return info;
}

// How much is charged now and how much on delivery. The server uses the same rule
// (in whole cents; Stripe can't charge under $0.50, so tiny orders are paid in full).
export function splitDeposit(total, percent) {
  const totalCents = Math.round(total * 100);
  let deposit = Math.max(Math.round((totalCents * percent) / 100), 50);
  if (totalCents - deposit < 50) deposit = totalCents;
  return { deposit: deposit / 100, balance: (totalCents - deposit) / 100 };
}
