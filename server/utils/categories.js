// The shop's product categories, in one place (store products, vendor products and
// the CSV importers all use this list).
const CATEGORIES = [
  'Dal & Lentils',
  'Rice & Grains',
  'Spices & Masala',
  'Atta & Flour',
  'Oils & Ghee',
  'Snacks & Namkeen',
  'Pickles & Chutneys',
  'Frozen Foods',
  'Dairy & Paneer',
  'Tea, Coffee & Drinks',
  'Sweets & Mithai',
  'Fresh Produce',
  'Meat & Seafood',
  'Pooja Items',
  'Nuts, Dry Fruits & Seeds',
  'Noodles & Ready to Eat',
  'Personal Care & Health',
];

const CATEGORY_EMOJI = {
  'Dal & Lentils': '🫘', 'Rice & Grains': '🌾', 'Spices & Masala': '🌶️', 'Atta & Flour': '🌾',
  'Oils & Ghee': '🫙', 'Snacks & Namkeen': '🍿', 'Pickles & Chutneys': '🥭', 'Frozen Foods': '❄️',
  'Dairy & Paneer': '🧀', 'Tea, Coffee & Drinks': '☕', 'Sweets & Mithai': '🍮',
  'Fresh Produce': '🥬', 'Meat & Seafood': '🥩', 'Pooja Items': '🪔',
  'Nuts, Dry Fruits & Seeds': '🥜', 'Noodles & Ready to Eat': '🍜', 'Personal Care & Health': '🧴',
};

// "Spices & Masalas" -> "spicesandmasalas"
const key = (text) =>
  String(text || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');

// Other names a price list may use for a shop category (matched ignoring case and
// punctuation). The shop's own names always match too.
const ALIASES = {
  'Dal & Lentils':      ['Dals, Lentils & Beans'],
  'Rice & Grains':      ['Rice'],
  'Spices & Masala':    ['Spices & Masalas'],
  'Atta & Flour':       ['Atta & Flours'],
  'Oils & Ghee':        ['Ghee & Oils'],
  'Pickles & Chutneys': ['Pickles, Chutneys & Pastes'],
  'Frozen Foods':       ['Frozen', 'Batters'],
  'Sweets & Mithai':    ['Sweets & Biscuits'],
  'Pooja Items':        ['Pooja & Household'],
};

const CATEGORY_BY_KEY = new Map();
for (const category of CATEGORIES) CATEGORY_BY_KEY.set(key(category), category);
for (const [category, names] of Object.entries(ALIASES)) {
  for (const name of names) CATEGORY_BY_KEY.set(key(name), category);
}

// The shop category for a name from a CSV, or null if we don't know it
const normalizeCategory = (raw) => CATEGORY_BY_KEY.get(key(raw)) || null;

module.exports = { CATEGORIES, CATEGORY_EMOJI, normalizeCategory };
