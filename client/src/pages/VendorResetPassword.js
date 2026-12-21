import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import './VendorAuth.css';

const API_URL = process.env.REACT_APP_API_URL || '';

export default function VendorResetPassword() {
  const { token } = useParams();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm]   = useState('');
  const [showPw, setShowPw]     = useState(false);
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);
  const [done, setDone]         = useState(false);
  const [linkInvalid, setLinkInvalid] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match');
      return;
    }

    setLoading(true);
    try {
      const res  = await fetch(`${API_URL}/api/vendor/auth/reset-password`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ token, password }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        // 400 with a link message means the token is bad or expired
        if (res.status === 400 && /link/i.test(data.message || '')) setLinkInvalid(true);
        setError(data.message || 'Could not reset password. Please try again.');
        return;
      }
      setDone(true);
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const head = (
    <Helmet>
      <title>Reset Password | Ssaye Vendor Portal</title>
      <meta name="robots" content="noindex" />
      <meta name="referrer" content="no-referrer" />
    </Helmet>
  );

  if (done) {
    return (
      <div className="vauth-container">
        {head}
        <div className="vauth-card vauth-card--success">
          <div className="vauth-logo">✅</div>
          <h1 className="vauth-title">Password updated</h1>
          <p className="vauth-success-msg">You can now sign in with your new password.</p>
          <Link to="/vendor/login" className="vauth-btn vauth-btn--link">Go to sign in</Link>
        </div>
      </div>
    );
  }

  if (linkInvalid) {
    return (
      <div className="vauth-container">
        {head}
        <div className="vauth-card vauth-card--success">
          <div className="vauth-logo">⏳</div>
          <h1 className="vauth-title">Link expired</h1>
          <p className="vauth-success-msg">{error}</p>
          <Link to="/vendor/forgot-password" className="vauth-btn vauth-btn--link">Request a new link</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="vauth-container">
      {head}
      <div className="vauth-card">
        <div className="vauth-logo">🔑</div>
        <h1 className="vauth-title">Set a new password</h1>
        <p className="vauth-subtitle">Choose a new password for your vendor account</p>

        {error && <div className="vauth-error">{error}</div>}

        <form onSubmit={handleSubmit} className="vauth-form">
          <div className="vauth-field">
            <label htmlFor="password">New Password</label>
            <div className="vauth-pw-wrap">
              <input
                type={showPw ? 'text' : 'password'}
                id="password"
                name="password"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(''); }}
                placeholder="At least 6 characters"
                required
                minLength={6}
                autoComplete="new-password"
              />
              <button type="button" className="vauth-pw-toggle" onClick={() => setShowPw(!showPw)} aria-label="Toggle password">
                {showPw ? '🙈' : '👁️'}
              </button>
            </div>
          </div>

          <div className="vauth-field">
            <label htmlFor="confirm">Confirm New Password</label>
            <input
              type={showPw ? 'text' : 'password'}
              id="confirm"
              name="confirm"
              value={confirm}
              onChange={(e) => { setConfirm(e.target.value); setError(''); }}
              placeholder="Re-enter your new password"
              required
              autoComplete="new-password"
            />
          </div>

          <button type="submit" className="vauth-btn" disabled={loading}>
            {loading ? 'Saving…' : 'Reset password'}
          </button>
        </form>

        <div className="vauth-footer">
          <p><Link to="/vendor/login" className="vauth-link vauth-link--muted">← Back to sign in</Link></p>
        </div>
      </div>
    </div>
  );
}
