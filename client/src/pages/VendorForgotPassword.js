import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import './VendorAuth.css';

const API_URL = process.env.REACT_APP_API_URL || '';

export default function VendorForgotPassword() {
  const [email, setEmail]     = useState('');
  const [error, setError]     = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent]       = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res  = await fetch(`${API_URL}/api/vendor/auth/forgot-password`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.message || 'Something went wrong. Please try again.');
        return;
      }
      setSent(true);
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (sent) {
    return (
      <div className="vauth-container">
        <div className="vauth-card vauth-card--success">
          <div className="vauth-logo">📬</div>
          <h1 className="vauth-title">Check your email</h1>
          <p className="vauth-success-msg">
            If a vendor account exists for <strong>{email}</strong>, we've sent a link to reset
            your password. It expires in 1 hour. Nothing there? Check your spam folder.
          </p>
          <Link to="/vendor/login" className="vauth-btn vauth-btn--link">Back to sign in</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="vauth-container">
      <div className="vauth-card">
        <div className="vauth-logo">🔑</div>
        <h1 className="vauth-title">Forgot password?</h1>
        <p className="vauth-subtitle">Enter your business email and we'll send you a reset link</p>

        {error && <div className="vauth-error">{error}</div>}

        <form onSubmit={handleSubmit} className="vauth-form">
          <div className="vauth-field">
            <label htmlFor="email">Email Address</label>
            <input
              type="email"
              id="email"
              name="email"
              value={email}
              onChange={(e) => { setEmail(e.target.value); setError(''); }}
              placeholder="your@business.com"
              required
              autoComplete="email"
            />
          </div>

          <button type="submit" className="vauth-btn" disabled={loading}>
            {loading ? 'Sending…' : 'Send reset link'}
          </button>
        </form>

        <div className="vauth-footer">
          <p><Link to="/vendor/login" className="vauth-link vauth-link--muted">← Back to sign in</Link></p>
        </div>
      </div>
    </div>
  );
}
