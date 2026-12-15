const mongoose = require('mongoose');
const { CATEGORIES } = require('../utils/categories');

const productSchema = new mongoose.Schema(
  {
    id: {
      type: Number,
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    brand: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      required: true,
      enum: CATEGORIES,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    originalPrice: {
      type: Number,
      default: null,
    },
    rating: {
      type: Number,
      required: true,
      min: 0,
      max: 5,
    },
    reviews: {
      type: Number,
      default: 0,
    },
    stock: {
      type: String,
      enum: ["In Stock", "Low", "Out of Stock"],
      default: "In Stock",
    },
    emoji: {
      type: String,
      required: true,
    },
    badge: {
      type: String,
      enum: [null, "Low", "Organic", "Fresh", "Halal"],
      default: null,
    },
    imageUrl: {
      type: String,
      default: null,
    },
    // Written by an admin on the product page. CSV re-imports leave it untouched.
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 2000,
    },
    itemNum: {
      type: String,
      default: null,
      index: true,
    },
    // Pack size from the price list, e.g. "7 oz (200 g)". Already part of the name too.
    size: {
      type: String,
      default: '',
      trim: true,
    },
    // Kept private: left out of every query unless it is asked for by name
    // (the Inventory screen does). Never sent to shoppers.
    priceType: {
      type: String,
      default: '',
      trim: true,
      select: false,
    },
    cost: {
      type: Number,
      default: null,
      min: 0,
      select: false,
    },
    vendor: {
      type: String,
      default: null,
      index: true,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Product', productSchema);
