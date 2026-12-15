// Reads the price list straight from an .xlsx workbook (same columns as the CSV).
// The sheet named "Product List" is used; if there isn't one, the first sheet that
// has Product and Retail Price columns is.
const { default: readXlsx, InvalidInputError, InvalidSpreadsheetError } = require('read-excel-file/node');
const { parseCatalogueCsv, CatalogueCsvError } = require('./catalogueCsv');

const PREFERRED_SHEET = 'product list';

// A spreadsheet cell as the text a CSV would hold
const cellText = (value) => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
};

async function parseCatalogueXlsx(buffer) {
  let sheets;
  try {
    sheets = await readXlsx(buffer);
  } catch (err) {
    if (err instanceof InvalidInputError || err instanceof InvalidSpreadsheetError) {
      throw new CatalogueCsvError(
        "That doesn't look like an .xlsx file. (Older .xls files aren't supported: save it as .xlsx or CSV.)"
      );
    }
    throw err;
  }

  // "Product List" first, then the others in workbook order
  const ordered = [
    ...sheets.filter((s) => s.sheet.trim().toLowerCase() === PREFERRED_SHEET),
    ...sheets.filter((s) => s.sheet.trim().toLowerCase() !== PREFERRED_SHEET),
  ];

  const problems = new Map();
  for (const { sheet, data } of ordered) {
    try {
      const parsed = parseCatalogueCsv(data.map((row) => row.map(cellText)));
      return { ...parsed, sheet };
    } catch (err) {
      if (!(err instanceof CatalogueCsvError)) throw err;
      problems.set(sheet, err);
    }
  }

  // Nothing usable: explain the sheet we'd have wanted, or list what we looked at
  const wanted = ordered.find((s) => s.sheet.trim().toLowerCase() === PREFERRED_SHEET) || (ordered.length === 1 ? ordered[0] : null);
  if (wanted) throw problems.get(wanted.sheet);
  throw new CatalogueCsvError(
    `None of the sheets in this workbook have Product and Retail Price columns (looked at: ${ordered.map((s) => s.sheet).join(', ')}).`
  );
}

module.exports = { parseCatalogueXlsx };
