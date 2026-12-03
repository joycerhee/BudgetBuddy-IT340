'use strict';

/*
 * Money-saving help built on the user's own records.
 * GET /api/tips              rule-based tips from debts and the last 3 months of spending
 * GET /api/resources/search  searches the curated list in resources-data.js
 */

const tips = require('./tips');
const RESOURCES = require('./resources-data');

const MONTHS_FOR_TIPS = 3;

function monthKey(date) {
  return date.toISOString().slice(0, 7);
}

/* First day of the month that is `back` months before today, as YYYY-MM-DD. */
function monthStart(back) {
  const now = new Date();
  return monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))) + '-01';
}

function dollars(cents) {
  return cents / 100;
}

/* Averages income, expenses and spending per category over the months that
 * have at least one transaction, so a new account is not divided by three. */
function monthlyAverages(rows) {
  const months = {};
  let income = 0;
  let expenses = 0;
  const byCategory = {};
  rows.forEach(function (row) {
    months[row.date.slice(0, 7)] = true;
    if (row.type === 'income') {
      income += row.amountCents;
    } else {
      expenses += row.amountCents;
      byCategory[row.category] = (byCategory[row.category] || 0) + row.amountCents;
    }
  });
  const count = Object.keys(months).length || 1;
  const perMonth = {};
  Object.keys(byCategory).forEach(function (name) {
    perMonth[name] = dollars(byCategory[name]) / count;
  });
  return {
    monthlyIncome: dollars(income) / count,
    monthlyExpenses: dollars(expenses) / count,
    byCategory: perMonth
  };
}

function searchResources(q, kind) {
  const words = q ? q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6) : [];
  return RESOURCES.filter(function (item) {
    if (kind && item.kind !== kind) return false;
    const haystack = [item.title, item.summary, item.category].concat(item.keywords || []).join(' ').toLowerCase();
    return words.every(function (word) { return haystack.indexOf(word) !== -1; });
  }).sort(function (a, b) {
    if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
    return a.title < b.title ? -1 : 1;
  }).map(function (item) {
    return {
      slug: item.slug,
      kind: item.kind,
      category: item.category,
      title: item.title,
      summary: item.summary,
      link: item.link || null
    };
  });
}

function mountAdvice(app, ctx) {
  const store = ctx.store;
  const requireAuth = ctx.requireAuth;
  const wrap = ctx.wrap;
  const record = ctx.record;

  app.get('/api/tips', requireAuth, wrap(async function (req, res) {
    const rows = await store.listTransactions(req.user.id, {
      from: monthStart(MONTHS_FOR_TIPS - 1),
      limit: 2000
    });
    const debts = await store.listDebts(req.user.id);
    const result = tips.analyze(Object.assign(monthlyAverages(rows), {
      debts: debts.map(function (row) {
        return {
          name: row.name,
          type: row.type,
          balance: dollars(row.balanceCents),
          interestRate: row.rateBp / 100,
          minimumPayment: dollars(row.minimumCents)
        };
      })
    }));
    await record('tips_viewed', { userId: req.user.id, email: req.user.email, ip: req.ip, level: result.level });
    res.json(Object.assign({ ok: true }, result));
  }));

  app.get('/api/resources/search', requireAuth, wrap(async function (req, res) {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length > 60) return res.status(400).json({ ok: false, error: 'Search text is too long.' });
    let kind = '';
    if (req.query.kind !== undefined && req.query.kind !== '') {
      if (req.query.kind !== 'saving' && req.query.kind !== 'loan') {
        return res.status(400).json({ ok: false, error: 'Kind must be saving or loan.' });
      }
      kind = req.query.kind;
    }
    const results = searchResources(q, kind);
    await record('resources_searched', {
      userId: req.user.id,
      email: req.user.email,
      ip: req.ip,
      query: q,
      count: results.length
    });
    res.json({ ok: true, results: results });
  }));
}

module.exports = { mountAdvice, searchResources, monthlyAverages };
