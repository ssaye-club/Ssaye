const express = require('express');
const router  = express.Router();
const jwt     = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const Announcement   = require('../models/Announcement');
const User           = require('../models/User');
const authMiddleware = require('../middleware/auth');

// Blocks that exist on the site. Anything else is a 404.
const ALLOWED_KEYS = ['marketplace'];

const publicShape = (a) => ({
  title:     a.title,
  body:      a.body,
  enabled:   a.enabled,
  updatedAt: a.updatedAt,
});

// Admin status comes from the database, not the JWT, so a demoted or disabled
// admin loses edit rights immediately instead of after their 7-day token expires.
const isAdminUserId = async (userId) => {
  if (!userId) return false;
  const u = await User.findById(userId).select('isAdmin isSuperAdmin isDisabled').lean();
  return !!u && !u.isDisabled && !!(u.isAdmin || u.isSuperAdmin);
};

const requireAdmin = async (req, res, next) => {
  try {
    if (await isAdminUserId(req.user.userId)) return next();
    return res.status(403).json({ success: false, message: 'Admin access required' });
  } catch (err) {
    console.error('Announcement admin check error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

const checkKey = (req, res, next) => {
  if (!ALLOWED_KEYS.includes(req.params.key)) {
    return res.status(404).json({ success: false, message: 'Not found' });
  }
  next();
};

// ── GET /api/announcements/:key — public ─────────────────────────────────────
// Customers only ever get a block that is switched on. A valid admin token also
// gets a hidden/draft block back so it can be edited.
router.get('/:key', checkKey, async (req, res) => {
  try {
    const doc = await Announcement.findOne({ key: req.params.key }).lean();
    if (!doc) return res.json({ success: true, announcement: null });

    if (!doc.enabled) {
      let admin = false;
      try {
        const token = req.header('Authorization')?.replace('Bearer ', '');
        if (token) {
          const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
          admin = await isAdminUserId(decoded.userId);
        }
      } catch { /* bad or missing token = treated as a customer */ }
      if (!admin) return res.json({ success: true, announcement: null });
    }

    res.json({ success: true, announcement: publicShape(doc) });
  } catch (err) {
    console.error('Announcement fetch error:', err.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// ── PUT /api/announcements/:key — admin / super admin only ───────────────────
router.put(
  '/:key',
  checkKey,
  authMiddleware,
  requireAdmin,
  [
    body('title').optional().isString().trim().isLength({ max: 80 }).withMessage('Title can be at most 80 characters'),
    body('body').optional().isString().trim().isLength({ max: 600 }).withMessage('Message can be at most 600 characters'),
    body('enabled').optional().isBoolean().withMessage('enabled must be true or false').toBoolean(),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, message: errors.array()[0].msg });
      }

      const { title, body: text, enabled } = req.body;
      const existing = await Announcement.findOne({ key: req.params.key }).lean();

      // Work out what the block will look like after this save
      const next = {
        title:   title   !== undefined ? title   : existing?.title   || '',
        body:    text    !== undefined ? text    : existing?.body    || '',
        enabled: enabled !== undefined ? enabled : existing?.enabled ?? true,
      };
      if (next.enabled && !next.title && !next.body) {
        return res.status(400).json({
          success: false,
          message: 'Add a title or a message before showing the announcement to customers',
        });
      }

      const saved = await Announcement.findOneAndUpdate(
        { key: req.params.key },
        { $set: { ...next, updatedBy: req.user.userId } },
        { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
      ).lean();

      res.json({ success: true, announcement: publicShape(saved) });
    } catch (err) {
      console.error('Announcement save error:', err.message);
      res.status(500).json({ success: false, message: 'Server error' });
    }
  }
);

module.exports = router;
