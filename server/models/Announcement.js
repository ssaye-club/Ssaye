const mongoose = require('mongoose');

// One editable info block per `key` (currently only the marketplace hero banner).
const announcementSchema = new mongoose.Schema(
  {
    key:       { type: String, required: true, unique: true, trim: true },
    title:     { type: String, trim: true, maxlength: 80,  default: '' },
    body:      { type: String, trim: true, maxlength: 600, default: '' },
    // Admins can hide a block from customers without deleting the text
    enabled:   { type: Boolean, default: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Announcement', announcementSchema);
