const crypto = require('crypto');

// Shared by customer (routes/auth.js) and vendor (routes/vendorAuth.js) password resets.
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;      // reset links last 1 hour
const RESET_REQUEST_COOLDOWN_MS = 60 * 1000;    // at most one reset email per account per minute

// Only the hash is stored, so a leaked database can't be used to reset passwords
const hashResetToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// Returns the raw token (emailed, never stored) plus the hash and expiry to persist
const createResetToken = () => {
  const token = crypto.randomBytes(32).toString('hex');
  return {
    token,
    hash: hashResetToken(token),
    expires: new Date(Date.now() + RESET_TOKEN_TTL_MS)
  };
};

// True if a link was issued for this account within the cooldown window
const resetRequestedRecently = (expires) => {
  const issuedAt = expires ? expires.getTime() - RESET_TOKEN_TTL_MS : 0;
  return Date.now() - issuedAt < RESET_REQUEST_COOLDOWN_MS;
};

const resetBaseUrl = () => (process.env.CLIENT_URL || 'https://ssaye.club').replace(/\/+$/, '');

module.exports = {
  RESET_TOKEN_TTL_MS,
  hashResetToken,
  createResetToken,
  resetRequestedRecently,
  resetBaseUrl
};
