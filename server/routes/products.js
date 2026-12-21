const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const Product = require('../models/Product');
const VendorProduct  = require('../models/VendorProduct');
const UserActivity   = require('../models/UserActivity');
const User           = require('../models/User');
const { vendorObjectId, toStoreProduct } = require('../utils/vendorCatalogue');
const authMiddleware = require('../middleware/auth');

const PAGE_SIZE = 40;

// Sold-out items are left out of the shop's lists, counts, search and suggestions.
// (Their own page still opens, e.g. from a cart or a saved link.)
const IN_SHOP = { stock: { $ne: 'Out of Stock' } };

// Visitors who are not logged in may only see the first pages of any product list
const GUEST_MAX_PAGES = 2;
const isLoggedIn = (req) => {
  const token = req.header('Authorization')?.replace('Bearer ', '');
  if (!token) return false;
  try {
    jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
    return true;
  } catch {
    return false;
  }
};

// Levenshtein distance between two strings (case-insensitive)
function levenshtein(a, b) {
  a = a.toLowerCase();
  b = b.toLowerCase();
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => i === 0 ? j : j === 0 ? i : 0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i-1] === b[j-1]
        ? dp[i-1][j-1]
        : 1 + Math.min(dp[i-1][j], dp[i][j-1], dp[i-1][j-1]);
    }
  }
  return dp[m][n];
}

// Find the best fuzzy match for a query against a list of {term, source} objects
function bestFuzzyMatch(query, candidates) {
  const q = query.toLowerCase();
  let best = null, bestScore = Infinity;
  for (const { term, source } of candidates) {
    const t = term.toLowerCase();
    // Check each word in multi-word terms too
    const words = t.split(/\s+/);
    const queryWords = q.split(/\s+/);
    let score = levenshtein(q, t);
    // Also check word-by-word for multi-word queries
    for (const qw of queryWords) {
      for (const tw of words) {
        const ws = levenshtein(qw, tw);
        if (ws < score) score = ws;
      }
    }
    if (score < bestScore) {
      bestScore = score;
      best = { term, source, score };
    }
  }
  return best;
}

const SORT_MAP = {
  popular:    { reviews: -1 },
  'price-asc':  { price:    1 },
  'price-desc': { price:   -1 },
  rating:     { rating:  -1 },
  name:       { name:     1 },
};

// Build a search filter for a query string.
// Tries regex first; if that returns nothing, falls back to fuzzy (Levenshtein) matching.
async function buildSearchFilter(search, categoryFilter) {
  const q = search.trim();
  if (!q) return categoryFilter;

  const regexFilter = {
    ...categoryFilter,
    $or: [
      { name:  { $regex: q, $options: 'i' } },
      { brand: { $regex: q, $options: 'i' } },
    ],
  };

  // Check if regex finds anything
  const regexCount = await Product.countDocuments(regexFilter);
  if (regexCount > 0) return regexFilter;

  // Regex found nothing — try fuzzy matching against all product names
  const names = await Product.distinct('name', IN_SHOP);
  const candidates = names.map(n => ({ term: n, source: n }));
  const match = bestFuzzyMatch(q, candidates);
  const maxDist = Math.max(2, Math.floor(q.length * 0.4));

  if (match && match.score <= maxDist) {
    // Search using the corrected name
    return {
      ...categoryFilter,
      $or: [
        { name:  { $regex: match.source, $options: 'i' } },
        { brand: { $regex: match.source, $options: 'i' } },
      ],
    };
  }

  // Nothing found even with fuzzy — return the original regex (will yield 0 results)
  return regexFilter;
}

// @route   GET /api/products
// @desc    Paginated, filtered, sorted product list with fuzzy-tolerant search
// @access  Public
router.get('/', async (req, res) => {
  try {
    const page     = Math.max(1, parseInt(req.query.page)  || 1);
    const loggedIn = isLoggedIn(req);
    // Guests can't ask for bigger pages to get round the page limit
    const limit    = Math.max(1, Math.min(loggedIn ? 80 : PAGE_SIZE, parseInt(req.query.limit) || PAGE_SIZE));
    if (!loggedIn && page > GUEST_MAX_PAGES) {
      return res.status(401).json({ success: false, loginRequired: true, message: 'Please log in to see more products.' });
    }
    const search   = req.query.search   || '';
    const category = req.query.category || '';
    const sortKey  = req.query.sort     || 'popular';

    const categoryFilter = { ...IN_SHOP };
    if (category && category !== 'All Products') categoryFilter.category = category;

    const filter = await Promise.race([
      buildSearchFilter(search, categoryFilter),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Filter build timeout')), 10000)),
    ]);

    const sortOpt = SORT_MAP[sortKey] || SORT_MAP.popular;

    // Fetch CSV products and listed vendor products in parallel
    const [csvProducts, vendorProducts] = await Promise.race([
      Promise.all([
        Product.find(filter).sort(sortOpt).lean(),
        VendorProduct.find({ ...filter, isListed: true }).sort(sortOpt).lean(),
      ]),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Query timeout')), 15000)),
    ]);

    // Same shape the frontend expects
    const normalisedVendor = vendorProducts.map(toStoreProduct);

    // Merge and sort the combined list
    const allProducts = [...csvProducts, ...normalisedVendor];
    const sortField = Object.keys(sortOpt)[0];
    const sortDir   = sortOpt[sortField];
    allProducts.sort((a, b) => {
      const av = a[sortField] ?? 0;
      const bv = b[sortField] ?? 0;
      if (typeof av === 'string') return sortDir === 1 ? av.localeCompare(bv) : bv.localeCompare(av);
      return sortDir === 1 ? av - bv : bv - av;
    });

    const total    = allProducts.length;
    const products = allProducts.slice((page - 1) * limit, page * limit);

    res.json({
      success: true,
      products,
      total,
      page,
      pages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error('Products fetch error:', error.message);
    const isTimeoutError = error.message.includes('timeout');
    res.status(isTimeoutError ? 408 : 500).json({
      success: false,
      message: isTimeoutError ? 'Request timeout - please try again' : 'Server error',
    });
  }
});

// @route   GET /api/products/category-counts
// @desc    Count per category for the sidebar (respects fuzzy search filter)
// @access  Public
router.get('/category-counts', async (req, res) => {
  try {
    const search = req.query.search || '';
    
    // Build filter with timeout protection
    const filter = await Promise.race([
      buildSearchFilter(search, { ...IN_SHOP }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Filter build timeout')), 10000)),
    ]);
    
    // Aggregate CSV products and listed vendor products in parallel
    const [agg, vendorAgg] = await Promise.race([
      Promise.all([
        Product.aggregate([{ $match: filter }, { $group: { _id: '$category', count: { $sum: 1 } } }]),
        VendorProduct.aggregate([{ $match: { ...filter, isListed: true } }, { $group: { _id: '$category', count: { $sum: 1 } } }]),
      ]),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Aggregation timeout')), 15000)),
    ]);

    const counts = { 'All Products': 0 };
    for (const { _id, count } of [...agg, ...vendorAgg]) {
      counts[_id] = (counts[_id] || 0) + count;
      counts['All Products'] += count;
    }
    res.json({ success: true, counts });
  } catch (error) {
    console.error('Category counts error:', error.message);
    res.status(500).json({ 
      success: false, 
      message: error.message === 'Filter build timeout' || error.message === 'Aggregation timeout'
        ? 'Request timeout - please try again'
        : 'Server error' 
    });
  }
});

// @route   GET /api/products/categories
// @desc    Distinct category list
// @access  Public
router.get('/categories', async (req, res) => {
  try {
    const categories = await Product.distinct('category');
    res.json({ success: true, categories });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// @route   GET /api/products/fuzzy-suggest
// @desc    Return best fuzzy-matched product name for a query that returned 0 results
// @access  Public
router.get('/fuzzy-suggest', async (req, res) => {
  try {
    const query = (req.query.q || '').trim();
    if (!query) return res.json({ success: true, suggestion: null });

    // Pull distinct product names to run Levenshtein against
    const names = await Product.distinct('name', IN_SHOP);
    const candidates = names.map(n => ({ term: n, source: n }));

    const match = bestFuzzyMatch(query, candidates);

    // Only surface a suggestion if it's reasonably close:
    // allow up to 40% of the query length in edits, min threshold 2
    const maxDist = Math.max(2, Math.floor(query.length * 0.4));
    if (match && match.score <= maxDist) {
      return res.json({ success: true, suggestion: match.source });
    }

    res.json({ success: true, suggestion: null });
  } catch (error) {
    console.error('Fuzzy suggest error:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// @route   GET /api/products/:id
// @desc    Single product by numeric id
// @access  Public
router.get('/:id', async (req, res) => {
  try {
    const vendorId = vendorObjectId(req.params.id);
    if (vendorId) {
      const vp = await VendorProduct.findOne({ _id: vendorId, isListed: true }).lean();
      if (!vp) return res.status(404).json({ success: false, message: 'Product not found' });
      return res.json({ success: true, product: toStoreProduct(vp) });
    }
    const numericId = Number(req.params.id);
    const product = Number.isInteger(numericId) ? await Product.findOne({ id: numericId }) : null;
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
    res.json({ success: true, product });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// @route   PATCH /api/products/:id/description
// @desc    Add, change or clear a product's description
// @access  Admin and super admin (checked in the database, not just the token)
const DESCRIPTION_MAX = 2000;
router.patch('/:id/description', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('isAdmin isSuperAdmin isDisabled').lean();
    if (!user || user.isDisabled || !(user.isAdmin || user.isSuperAdmin)) {
      return res.status(403).json({ success: false, message: 'Only an admin can edit descriptions.' });
    }
    const { description } = req.body;
    if (typeof description !== 'string') {
      return res.status(400).json({ success: false, message: 'Description must be text.' });
    }
    const text = description.trim();
    if (text.length > DESCRIPTION_MAX) {
      return res.status(400).json({ success: false, message: `Please keep the description under ${DESCRIPTION_MAX} characters.` });
    }
    const vendorId = vendorObjectId(req.params.id);
    const id = Number(req.params.id);
    const update = { $set: { description: text } };
    let product = null;
    if (vendorId) product = await VendorProduct.findByIdAndUpdate(vendorId, update, { new: true }).lean();
    else if (Number.isInteger(id)) product = await Product.findOneAndUpdate({ id }, update, { new: true }).lean();
    if (!product) return res.status(404).json({ success: false, message: 'Product not found.' });
    res.json({ success: true, description: product.description });
  } catch (error) {
    console.error('Description update error:', error.message);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// @route   POST /api/products/search-activity
// @desc    Record a search keyword for the logged-in user
// @access  Private
router.post('/search-activity', authMiddleware, async (req, res) => {
  try {
    const { keyword } = req.body;
    if (!keyword || !keyword.trim()) {
      return res.status(400).json({ success: false, message: 'keyword required' });
    }
    const kw = keyword.trim().toLowerCase();
    await UserActivity.findOneAndUpdate(
      { user: req.user.userId },
      { $push: { searches: { $each: [{ keyword: kw, searchedAt: new Date() }], $slice: -50 } } },
      { upsert: true }
    );
    res.json({ success: true });
  } catch (error) {
    console.error('Search activity error:', error.message);
    res.status(500).json({ success: false });
  }
});

module.exports = router;
