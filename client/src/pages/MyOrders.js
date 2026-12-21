import React, { useState, useEffect, useContext } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import { writeCart } from '../utils/cart';
import './MyOrders.css';

const API_URL = process.env.REACT_APP_API_URL || '';

const STATUS_STEPS = ['pending', 'in-transit', 'delivered'];

const STATUS_META = {
  pending:    { label: 'Pending',    icon: '🕐', color: '#f59e0b', bg: '#fef3c7' },
  'in-transit': { label: 'In Transit', icon: '🚚', color: '#3b82f6', bg: '#dbeafe' },
  delivered:  { label: 'Delivered',  icon: '✅', color: '#10b981', bg: '#d1fae5' },
  cancelled:  { label: 'Cancelled',  icon: '✕',  color: '#ef4444', bg: '#fee2e2' },
  refunded:   { label: 'Refunded',   icon: '↩',  color: '#8b5cf6', bg: '#ede9fe' },
};

function StatusStepper({ status }) {
  const isTerminal = status === 'cancelled' || status === 'refunded';
  const meta = STATUS_META[status] || STATUS_META.pending;

  if (isTerminal) {
    return (
      <div className="mo-terminal-status" style={{ background: meta.bg, color: meta.color }}>
        <span>{meta.icon}</span>
        <span>{meta.label}</span>
      </div>
    );
  }

  const currentIdx = STATUS_STEPS.indexOf(status);

  return (
    <div className="mo-stepper">
      {STATUS_STEPS.map((step, idx) => {
        const m       = STATUS_META[step];
        const done    = idx < currentIdx;
        const active  = idx === currentIdx;
        return (
          <React.Fragment key={step}>
            <div className={`mo-step ${done ? 'mo-step--done' : ''} ${active ? 'mo-step--active' : ''}`}>
              <div className="mo-step-circle" style={active ? { background: m.color, borderColor: m.color } : done ? { background: '#10b981', borderColor: '#10b981' } : {}}>
                {done ? '✓' : m.icon}
              </div>
              <span className="mo-step-label" style={active ? { color: m.color, fontWeight: 700 } : {}}>{m.label}</span>
            </div>
            {idx < STATUS_STEPS.length - 1 && (
              <div className={`mo-step-line ${done || active ? 'mo-step-line--done' : ''}`} />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const fmtDayTime = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

// Pre-orders: what was paid up front, what is still to pay, and when
function PreorderPanel({ order }) {
  const { token } = useContext(AuthContext);
  const [paying, setPaying] = useState(false);
  const [error,  setError]  = useState('');
  const pay = order.payment || {};
  const status = pay.balanceStatus;

  const payBalance = async () => {
    setPaying(true); setError('');
    try {
      const res  = await fetch(`${API_URL}/api/marketplace-orders/${order._id}/pay-balance`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success && data.url) { window.location.href = data.url; return; }
      setError(data.message || 'Could not start payment. Please try again.');
    } catch { setError('Could not reach the server. Please try again.'); }
    setPaying(false);
  };

  return (
    <div className="mo-preorder">
      <div className="mo-preorder-row">
        <span>📅 Expected delivery</span>
        <strong>{order.expectedDelivery?.label || '—'}</strong>
      </div>
      <div className="mo-preorder-row">
        <span>Paid at order ({pay.depositPercent}%)</span>
        <span><strong>${pay.depositAmount?.toFixed(2)}</strong> · {fmtDay(pay.depositChargedAt)}</span>
      </div>
      {status && status !== 'none' && (
        <div className="mo-preorder-row">
          <span>Due on delivery</span>
          <span>
            <strong>${pay.balanceAmount?.toFixed(2)}</strong>
            {status === 'pending'   && ' · charged when delivered'}
            {status === 'charging'  && ' · being charged now…'}
            {status === 'paid'      && ` · charged ${fmtDay(pay.balanceChargedAt)} ✓`}
            {status === 'cancelled' && ' · will not be charged'}
          </span>
        </div>
      )}
      {(status === 'failed' || status === 'requires_action') && (
        <div className="mo-preorder-alert">
          <p>
            {status === 'requires_action'
              ? 'Your bank needs your approval to charge the remaining balance.'
              : 'We could not charge the remaining balance to your card.'}
            {' '}Please pay it now to complete your order.
          </p>
          {error && <p className="mo-preorder-error">{error}</p>}
          <button type="button" className="mo-pay-balance-btn" onClick={payBalance} disabled={paying}>
            {paying ? 'Redirecting…' : `Pay $${pay.balanceAmount?.toFixed(2)} now`}
          </button>
        </div>
      )}
    </div>
  );
}

function OrderTimeline({ events }) {
  return (
    <ol className="mo-timeline">
      {events.map((e, i) => (
        <li key={i} className="mo-timeline-item">
          <span className="mo-timeline-dot" />
          <div>
            <p className="mo-timeline-label">{e.label}</p>
            <p className="mo-timeline-meta">{fmtDayTime(e.at)}{e.detail ? ` · ${e.detail}` : ''}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function OrderCard({ order }) {
  const [expanded, setExpanded] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const meta = STATUS_META[order.status] || STATUS_META.pending;
  const date = new Date(order.createdAt).toLocaleDateString('en-US', {
    year: 'numeric', month: 'short', day: 'numeric',
  });
  const updatedDate = new Date(order.updatedAt).toLocaleDateString('en-US', {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });

  const totalSaved = (order.premiumDiscount || 0) + (order.couponDiscount || 0);

  return (
    <div className="mo-card">
      {/* ── Card header ── */}
      <div className="mo-card-header">
        <div className="mo-card-meta">
          <span className="mo-order-number">
            Order #{order.orderNumber}
            {order.orderType === 'preorder' && <span className="mo-preorder-tag">PRE-ORDER</span>}
          </span>
          <span className="mo-order-date">{date}</span>
        </div>
        <span className="mo-status-pill" style={{ background: meta.bg, color: meta.color }}>
          {meta.icon} {meta.label}
        </span>
      </div>

      {/* ── Status stepper ── */}
      <div className="mo-stepper-wrap">
        <StatusStepper status={order.status} />
        <p className="mo-updated">Last updated: {updatedDate}</p>
      </div>

      {/* ── Price summary ── */}
      <div className="mo-price-row">
        <div className="mo-price-breakdown">
          <span className="mo-subtotal">Subtotal: ${order.subtotal?.toFixed(2)}</span>
          {order.premiumDiscount > 0 && (
            <span className="mo-saving">⭐ Premium −${order.premiumDiscount.toFixed(2)}</span>
          )}
          {order.couponDiscount > 0 && (
            <span className="mo-saving">🎟 Coupon −${order.couponDiscount.toFixed(2)}</span>
          )}
        </div>
        <div className="mo-total-wrap">
          {totalSaved > 0 && <span className="mo-saved-badge">Saved ${totalSaved.toFixed(2)}</span>}
          <span className="mo-total">${order.total?.toFixed(2)}</span>
        </div>
      </div>

      {order.orderType === 'preorder' && <PreorderPanel order={order} />}

      {/* ── Timeline toggle ── */}
      {order.timeline?.length > 0 && (
        <>
          <button className="mo-items-toggle" onClick={() => setShowTimeline(t => !t)}>
            Order timeline
            <span className="mo-chevron">{showTimeline ? '▲' : '▼'}</span>
          </button>
          {showTimeline && <OrderTimeline events={order.timeline} />}
        </>
      )}

      {/* ── Items toggle ── */}
      <button className="mo-items-toggle" onClick={() => setExpanded(e => !e)}>
        {order.items.length} item{order.items.length !== 1 ? 's' : ''}
        <span className="mo-chevron">{expanded ? '▲' : '▼'}</span>
      </button>

      {expanded && (
        <div className="mo-items">
          {order.items.map((item, i) => (
            <div key={i} className="mo-item-row">
              <span className="mo-item-emoji">{item.emoji}</span>
              <div className="mo-item-info">
                <p className="mo-item-name">{item.name}</p>
                <p className="mo-item-brand">{item.brand}</p>
              </div>
              <div className="mo-item-qty-price">
                <span className="mo-item-qty">×{item.quantity}</span>
                <span className="mo-item-total">${item.lineTotal?.toFixed(2)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function MyOrders() {
  const { token, isAuthenticated } = useContext(AuthContext);
  const [orders,  setOrders]  = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);

  // Stripe sends shoppers here after paying: /my-orders?payment=success&session_id=…
  // The order is created by Stripe's webhook a moment later, so we poll for it.
  const [searchParams] = useSearchParams();
  const sessionId = searchParams.get('session_id');
  const returnedFromPayment = searchParams.get('payment') === 'success' && !!sessionId;
  const [payment, setPayment] = useState(returnedFromPayment ? { state: 'checking' } : null);

  // Back from paying a pre-order balance through a payment link: refresh the orders
  // for a little while, because Stripe confirms the payment a moment later.
  const returnedFromBalance = searchParams.get('balance') === 'paid';

  useEffect(() => {
    if (!returnedFromPayment || !token) return;
    writeCart({});                                  // paid, so the saved cart is spent (also resets the navbar badge)
    let cancelled = false;
    let timer = null;
    let tries = 0;

    const check = async () => {
      tries += 1;
      try {
        const r = await fetch(`${API_URL}/api/marketplace-orders/by-session/${encodeURIComponent(sessionId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const d = await r.json();
        if (cancelled) return;
        if (d.success && d.order) {
          setPayment({ state: 'confirmed', order: d.order });
          setOrders((prev) => (prev.some((o) => o._id === d.order._id) ? prev : [d.order, ...prev]));
          return;
        }
      } catch { /* try again below */ }
      if (cancelled) return;
      if (tries >= 15) { setPayment({ state: 'delayed' }); return; }   // ~30 seconds
      timer = setTimeout(check, 2000);
    };
    check();

    return () => { cancelled = true; clearTimeout(timer); };
  }, [returnedFromPayment, sessionId, token]);

  useEffect(() => {
    if (!isAuthenticated()) return;
    fetch(`${API_URL}/api/marketplace-orders/my`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) setOrders(data.orders);
        else setError('Could not load orders.');
      })
      .catch(() => setError('Could not reach the server.'))
      .finally(() => setLoading(false));
  }, [token, isAuthenticated]);

  useEffect(() => {
    if (!returnedFromBalance || !token) return;
    let cancelled = false;
    const refresh = () => fetch(`${API_URL}/api/marketplace-orders/my`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => { if (!cancelled && d.success) setOrders(d.orders); })
      .catch(() => {});
    const timers = [3000, 7000, 12000].map((ms) => setTimeout(refresh, ms));
    return () => { cancelled = true; timers.forEach(clearTimeout); };
  }, [returnedFromBalance, token]);

  return (
    <div className="mo-page">
      <div className="mo-container">
        <div className="mo-header">
          <div>
            <h1 className="mo-title">My Orders</h1>
            <p className="mo-subtitle">Track your Ssaye Grocery Club orders</p>
          </div>
          <Link to="/marketplace" className="mo-shop-link">← Continue Shopping</Link>
        </div>

        {returnedFromBalance && (
          <div className="mo-pay-banner mo-pay-banner--confirmed" role="status">
            ✅ Thank you — your balance payment is being confirmed. This page will update in a moment.
          </div>
        )}

        {payment && (
          <div className={`mo-pay-banner mo-pay-banner--${payment.state}`} role="status">
            {payment.state === 'checking' && <>⏳ Payment received — confirming your order…</>}
            {payment.state === 'confirmed' && payment.order.orderType === 'preorder' && (
              <>✅ Deposit received. Pre-order <strong>#{payment.order.orderNumber}</strong> is confirmed — <strong>${payment.order.payment?.depositAmount?.toFixed(2)}</strong> charged today
                {payment.order.payment?.balanceAmount > 0 && <>, and <strong>${payment.order.payment.balanceAmount.toFixed(2)}</strong> will be charged to the same card when it is delivered</>}
                {payment.order.expectedDelivery?.label && <> ({payment.order.expectedDelivery.label})</>}.</>
            )}
            {payment.state === 'confirmed' && payment.order.orderType !== 'preorder' && (
              <>✅ Payment received. Order <strong>#{payment.order.orderNumber}</strong> is confirmed — total <strong>${payment.order.total?.toFixed(2)}</strong>.</>
            )}
            {payment.state === 'delayed' && (
              <>✅ Payment received. Your order is being finalised and will appear below shortly — refresh this page in a minute.</>
            )}
          </div>
        )}

        {loading ? (
          <div className="mo-loading">
            <div className="mo-spinner" />
            <p>Loading your orders…</p>
          </div>
        ) : error ? (
          <div className="mo-error">{error}</div>
        ) : orders.length === 0 ? (
          <div className="mo-empty">
            <span className="mo-empty-icon">🛍️</span>
            <h2>No orders yet</h2>
            <p>Your order history will appear here once you make a purchase.</p>
            <Link to="/marketplace" className="mo-empty-btn">Start Shopping</Link>
          </div>
        ) : (
          <div className="mo-list">
            {orders.map(order => (
              <OrderCard key={order._id} order={order} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
