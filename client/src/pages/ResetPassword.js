import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import './Login.css';

function ResetPassword() {
  const { token } = useParams();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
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
      const API_URL = process.env.REACT_APP_API_URL || '';
      const response = await fetch(`${API_URL}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password })
      });
      const data = await response.json();

      if (!response.ok) {
        // 400 with a link message means the token is bad or expired
        if (response.status === 400 && /link/i.test(data.message || '')) {
          setLinkInvalid(true);
        }
        throw new Error(data.message || 'Could not reset password. Please try again.');
      }
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const head = (
    <Helmet>
      <title>Reset Password | Ssaye Club</title>
      <meta name="robots" content="noindex" />
      <meta name="referrer" content="no-referrer" />
    </Helmet>
  );

  if (done) {
    return (
      <div className="login-container">
        {head}
        <div className="login-card">
          <h1>Password updated</h1>
          <p className="login-subtitle">You can now log in with your new password.</p>
          <Link to="/login" className="login-btn login-btn--link">Go to login</Link>
        </div>
      </div>
    );
  }

  if (linkInvalid) {
    return (
      <div className="login-container">
        {head}
        <div className="login-card">
          <h1>Link expired</h1>
          <p className="login-subtitle">{error}</p>
          <Link to="/forgot-password" className="login-btn login-btn--link">Request a new link</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="login-container">
      {head}
      <div className="login-card">
        <h1>Set a New Password</h1>
        <p className="login-subtitle">Choose a new password for your Ssaye account.</p>

        {error && <div className="error-message">{error}</div>}

        <form onSubmit={handleSubmit} className="login-form">
          <div className="form-group">
            <label htmlFor="password">New Password</label>
            <div className="password-input-wrapper">
              <input
                type={showPassword ? 'text' : 'password'}
                id="password"
                name="password"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(''); }}
                required
                minLength={6}
                placeholder="At least 6 characters"
                autoComplete="new-password"
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
                    <line x1="1" y1="1" x2="23" y2="23"></line>
                  </svg>
                ) : (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                    <circle cx="12" cy="12" r="3"></circle>
                  </svg>
                )}
              </button>
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="confirm">Confirm New Password</label>
            <input
              type={showPassword ? 'text' : 'password'}
              id="confirm"
              name="confirm"
              value={confirm}
              onChange={(e) => { setConfirm(e.target.value); setError(''); }}
              required
              placeholder="Re-enter your new password"
              autoComplete="new-password"
            />
          </div>

          <button type="submit" className="login-btn" disabled={loading}>
            {loading ? 'Saving...' : 'Reset password'}
          </button>
        </form>

        <div className="login-footer">
          <p>
            <Link to="/login" className="signup-link">Back to login</Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export default ResetPassword;
