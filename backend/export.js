'use strict';

/*
 * GET /api/transactions/export downloads the signed-in user's transactions
 * as a CSV file. It takes the same filters as the transaction search
 * (q, type, category, from, to), so the file matches what is on screen.
 *
 * Spreadsheet apps run a cell that starts with = + - @ as a formula, so
 * text from the user that starts with one of those gets a leading '
 * (CSV injection).
 */

const { EXPENSE_CATEGORIES, INCOME_CATEGORIES } = require('./ledger');

const MAX_ROWS = 2000;

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function csvCell(value) {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

function toCsv(rows) {
  const lines = [['Date', 'Type', 'Category', 'Description', 'Amount'].join(',')];
  rows.forEach(function (row) {
    const amount = (row.type === 'expense' ? -row.amountCents : row.amountCents) / 100;
    lines.push([
      row.date,
      row.type,
      csvCell(row.category),
      csvCell(row.description),
      amount.toFixed(2)
    ].join(','));
  });
  return lines.join('\r\n') + '\r\n';
}

function mountExport(app, ctx) {
  const store = ctx.store;
  const requireAuth = ctx.requireAuth;
  const wrap = ctx.wrap;
  const record = ctx.record;

  app.get('/api/transactions/export', requireAuth, wrap(async function (req, res) {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length > 80) return res.status(400).json({ ok: false, error: 'Search text is too long.' });
    const type = req.query.type === 'income' || req.query.type === 'expense' ? req.query.type : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    if (category && EXPENSE_CATEGORIES.concat(INCOME_CATEGORIES).indexOf(category) === -1) {
      return res.status(400).json({ ok: false, error: 'Unknown category.' });
    }
    const from = req.query.from || '';
    const to = req.query.to || '';
    if (from && !validDate(from)) return res.status(400).json({ ok: false, error: 'Enter a valid start date.' });
    if (to && !validDate(to)) return res.status(400).json({ ok: false, error: 'Enter a valid end date.' });

    const rows = await store.listTransactions(req.user.id, {
      q: q,
      type: type,
      category: category,
      from: from,
      to: to,
      limit: MAX_ROWS
    });
    await record('transactions_exported', { userId: req.user.id, email: req.user.email, ip: req.ip, count: rows.length });
    const day = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="budgetbuddy-transactions-' + day + '.csv"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(toCsv(rows));
  }));
}

module.exports = { mountExport, toCsv, csvCell };
