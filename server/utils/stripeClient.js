const Stripe = require('stripe');

let client = null;

// Created on first use so the server still starts (and the rest of the site
// works) when Stripe isn't configured. Payment endpoints then answer 503.
const getStripe = () => {
  if (!process.env.STRIPE_SECRET_KEY) {
    const err = new Error('Stripe is not configured');
    err.code = 'STRIPE_NOT_CONFIGURED';
    throw err;
  }
  if (!client) client = new Stripe(process.env.STRIPE_SECRET_KEY);
  return client;
};

module.exports = { getStripe };
