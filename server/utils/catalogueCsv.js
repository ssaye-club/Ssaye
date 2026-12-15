// Reads a product price list (CSV text, or the rows of an .xlsx sheet) for the Inventory import.
//
// Current format (the price-list spreadsheet's "Product List" sheet saved as CSV):
//   SKU, Category, Brand, Product, Size, Retail Price (USD), Price Type, Source,
//   Your Cost (USD), Margin %, Focus Brand
// Only Product and Retail Price are required. Other columns are optional, and ones we
// don't use (Source, Margin %, Focus Brand) are ignored.
//
// The older format still works:  ItemNum, ItemName, In_Stock, Price[, Vendor]

class CatalogueCsvError extends Error {}

// ── CSV text -> rows of cells (quotes, "" escapes, line breaks inside quotes, BOM) ──
function parseCsv(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const records = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else {
        cell += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(cell); cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      records.push(row); row = [];
    } else {
      cell += c;
    }
  }
  if (cell !== '' || row.length) { row.push(cell); records.push(row); }
  return records;
}

// ── Header names we recognise (compared ignoring case, spaces and punctuation) ──
const normalizeHeader = (h) => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const HEADER_ALIASES = {
  sku:       ['sku', 'itemnum', 'itemnumber', 'itemno', 'item', 'itemcode', 'productcode'],
  name:      ['product', 'productname', 'itemname', 'name', 'title'],
  brand:     ['brand', 'brandname'],
  category:  ['category'],
  size:      ['size', 'packsize', 'packagesize', 'weight', 'unit'],
  price:     ['retailpriceusd', 'retailprice', 'price', 'priceusd', 'sellingprice'],
  stock:     ['instock', 'stock', 'quantity', 'qty', 'onhand'],
  vendor:    ['vendor', 'supplier'],
  priceType: ['pricetype'],
  cost:      ['yourcostusd', 'yourcost', 'costusd', 'cost', 'landedcost'],
};

const findColumns = (headerRow) => {
  const normalized = headerRow.map(normalizeHeader);
  const columns = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    let index = -1;
    for (const alias of aliases) {
      index = normalized.indexOf(alias);
      if (index !== -1) break;
    }
    columns[field] = index;
  }
  return columns;
};

// "$3.29" -> 3.29;  "" or "abc" -> null
const parseMoney = (text) => {
  const cleaned = String(text || '').replace(/[$,\s]/g, '');
  return /^-?\d+(\.\d+)?$/.test(cleaned) ? parseFloat(cleaned) : null;
};

const stockFromQuantity = (qty) => (qty <= 0 ? 'Out of Stock' : qty <= 5 ? 'Low' : 'In Stock');

// "In Stock" / "low" / "out of stock" / 12  ->  'In Stock' | 'Low' | 'Out of Stock'.
// Returns undefined when the cell is blank, null when it can't be understood.
const parseStock = (text) => {
  const s = String(text || '').trim().toLowerCase();
  if (!s) return undefined;
  const qty = parseMoney(s);
  if (qty !== null) return stockFromQuantity(qty);
  if (['in stock', 'instock', 'available', 'yes'].includes(s)) return 'In Stock';
  if (['low', 'low stock', 'limited'].includes(s)) return 'Low';
  if (['out of stock', 'outofstock', 'out', 'sold out', 'unavailable', 'no'].includes(s)) return 'Out of Stock';
  return null;
};

// Same product name in several sizes is common ("Deep Cumin Seeds" 7 oz and 14 oz),
// so the size becomes part of the name shoppers see, as it is on the older products.
const displayName = (product, size) => {
  const name = String(product || '').trim();
  const pack = String(size || '').trim();
  if (!pack || name.toLowerCase().includes(pack.toLowerCase())) return name;
  return `${name} ${pack}`;
};

const MAX_NOTES = 10;

// `input` is the CSV text, or rows already split into cells (as read from a spreadsheet)
function parseCatalogueCsv(input) {
  const records = Array.isArray(input) ? input : parseCsv(input);
  const isBlank = (r) => r.every((c) => !String(c).trim());

  const firstIndex = records.findIndex((r) => !isBlank(r));
  if (firstIndex === -1) throw new CatalogueCsvError('The file is empty.');

  let columns = findColumns(records[firstIndex]);
  let firstData = firstIndex + 1;
  let legacy = false;

  if (columns.name === -1 || columns.price === -1) {
    const headers = normalizedHeaders(records[firstIndex]);
    if (headers.includes('itemnum') || headers.includes('instock')) {
      // Old format with some columns missing: fall back to the old column order
      legacy = true;
      if (columns.sku === -1)   columns.sku = 0;
      if (columns.name === -1)  columns.name = 1;
      if (columns.stock === -1) columns.stock = 2;
      if (columns.price === -1) columns.price = 3;
    } else if (records[firstIndex].length >= 4 && parseMoney(records[firstIndex][3]) !== null) {
      // No header row at all: ItemNum, ItemName, In_Stock, Price
      legacy = true;
      columns = { ...columns, sku: 0, name: 1, stock: 2, price: 3 };
      firstData = firstIndex;
    } else {
      const found = records[firstIndex].map((h) => String(h).trim()).filter(Boolean).join(', ');
      throw new CatalogueCsvError(
        `Couldn't find the Product and Retail Price columns. The first row should be: ` +
        `SKU, Category, Brand, Product, Size, Retail Price (USD). This file's first row is: ${found || '(blank)'}.`
      );
    }
  } else if (normalizedHeaders(records[firstIndex]).includes('itemnum')) {
    legacy = true;
  }

  const rows = [];
  const notes = [];
  const note = (message) => { if (notes.length < MAX_NOTES) notes.push(message); };
  const seenSkus = new Set();
  let skipped = 0;
  let dataRows = 0;

  const cell = (record, index) => (index < 0 ? '' : String(record[index] ?? '').trim());

  for (let i = firstData; i < records.length; i++) {
    const record = records[i];
    if (isBlank(record)) continue;
    dataRows++;
    const rowNumber = i + 1; // the row number a spreadsheet shows
    const name = cell(record, columns.name);
    const price = parseMoney(cell(record, columns.price));
    if (!name) { skipped++; note(`Row ${rowNumber}: no product name, skipped.`); continue; }
    if (price === null || price < 0) { skipped++; note(`Row ${rowNumber} (${name}): price is missing or not a number, skipped.`); continue; }

    const sku = cell(record, columns.sku);
    if (sku) {
      if (seenSkus.has(sku)) { skipped++; note(`Row ${rowNumber} (${name}): SKU ${sku} appears twice in the file, skipped.`); continue; }
      seenSkus.add(sku);
    }

    let stock = parseStock(cell(record, columns.stock));
    if (legacy && columns.stock !== -1 && !stock) stock = 'Out of Stock'; // old format: blank = none in stock
    else if (stock === null) {
      note(`Row ${rowNumber} (${name}): stock "${cell(record, columns.stock)}" not understood, stock left as it was.`);
      stock = undefined;
    }

    const costText = cell(record, columns.cost);
    rows.push({
      rowNumber,
      sku,
      name,
      brand: cell(record, columns.brand),
      category: cell(record, columns.category),
      size: cell(record, columns.size),
      price,
      stock,                                   // undefined = not given
      vendor: cell(record, columns.vendor),
      priceType: cell(record, columns.priceType),
      cost: costText === '' ? null : parseMoney(costText),
    });
  }

  if (dataRows === 0) throw new CatalogueCsvError('The file has a header row but no products.');

  return {
    legacy,
    has: Object.fromEntries(Object.entries(columns).map(([field, index]) => [field, index !== -1])),
    rows,
    skipped,
    notes,
  };
}

function normalizedHeaders(headerRow) {
  return headerRow.map(normalizeHeader);
}

module.exports = { parseCatalogueCsv, parseCsv, displayName, parseMoney, CatalogueCsvError, MAX_NOTES };
