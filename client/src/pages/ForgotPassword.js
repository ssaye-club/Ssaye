import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import './Login.css';

function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const API_URL = process.env.REACT_APP_API_URL || '';
      const response = await fetch(`${API_URL}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Something went wrong. Please try again.');
      }
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container">
      <Helmet>
        <title>Forgot Password | Ssaye Club</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      <div className="login-card">
        {sent ? (
          <>
            <h1>Check your email</h1>
            <p className="login-subtitle">
              If an account exists for <strong>{email}</strong>, we've sent a link to reset your password.
              The link expires in 1 hour.
            </p>
            <div className="login-notice">
              Nothing in your inbox? Check your spam folder, or make sure you typed the email you signed up with.
            </div>
            <div className="login-footer">
              <p>
                <Link to="/login" className="signup-link">Back to login</Link>
              </p>
            </div>
          </>
        ) : (
          <>
            <h1>Forgot Password?</h1>
            <p className="login-subtitle">Enter your email and we'll send you a link to reset it.</p>

            {error && <div className="error-message">{error}</div>}

            <form onSubmit={handleSubmit} className="login-form">
              <div className="form-group">
                <label htmlFor="email">Email Address</label>
                <input
                  type="email"
                  id="email"
                  name="email"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(''); }}
                  required
                  placeholder="Enter your email"
                  autoComplete="email"
                />
              </div>

              <button type="submit" className="login-btn" disabled={loading}>
                {loading ? 'Sending...' : 'Send reset link'}
              </button>
            </form>

            <div className="login-footer">
              <p>
                Remembered it?{' '}
                <Link to="/login" className="signup-link">Back to login</Link>
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default ForgotPassword;
