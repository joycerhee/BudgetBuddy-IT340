'use strict';

/*
 * Debt tracking: credit cards, loans and other money owed.
 * Amounts are stored in cents like the rest of the ledger.
 * The interest rate is stored in hundredths of a percent (24.99% -> 2499)
 * so nothing is kept as a floating-point number.
 */

const security = require('./security');

const DEBT_TYPES = ['Credit card', 'Student loan', 'Car loan', 'Personal loan', 'Medical', 'Other'];
const MAX_DEBTS = 50;

function cleanText(value, max) {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/[\u0000-\u001F]/g, '');
  if (text.length < 1 || text.length > max) return null;
  return text;
}

/* Zero is allowed: a card can carry no balance and a loan can have no minimum. */
function cleanCents(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const cents = Math.round(value * 100);
  if (cents < 0 || cents > 100000000) return null;
  return cents;
}

function cleanRate(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const basisPoints = Math.round(value * 100);
  if (basisPoints < 0 || basisPoints > 10000) return null;
  return basisPoints;
}

function cleanId(value) {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value) ? value : null;
}

function readDebt(body) {
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const name = cleanText(source.name, 60);
  const type = DEBT_TYPES.indexOf(source.type) !== -1 ? source.type : null;
  const balanceCents = cleanCents(source.balance);
  const rateBp = cleanRate(source.interestRate);
  const minimumCents = cleanCents(source.minimumPayment);
  if (!name) return { error: 'Give the debt a name up to 60 characters, like "Visa card".' };
  if (!type) return { error: 'Choose a debt type from the list.' };
  if (balanceCents === null) return { error: 'Enter the balance you owe.' };
  if (rateBp === null) return { error: 'Interest rate must be between 0 and 100.' };
  if (minimumCents === null) return { error: 'Enter the minimum monthly payment (0 if none).' };
  return { name: name, type: type, balanceCents: balanceCents, rateBp: rateBp, minimumCents: minimumCents };
}

function publicDebt(row) {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    balanceCents: row.balanceCents,
    interestRate: row.rateBp / 100,
    minimumCents: row.minimumCents
  };
}

function sortByRate(rows) {
  return rows.slice().sort(function (a, b) {
    if (a.rateBp === b.rateBp) return b.balanceCents - a.balanceCents;
    return b.rateBp - a.rateBp;
  });
}

function mountDebts(app, ctx) {
  const store = ctx.store;
  const requireAuth = ctx.requireAuth;
  const wrap = ctx.wrap;
  const record = ctx.record;
  const writeLimited = security.makeLimiter(40, 60 * 1000);

  app.get('/api/debts', requireAuth, wrap(async function (req, res) {
    const rows = await store.listDebts(req.user.id);
    res.json({ ok: true, types: DEBT_TYPES, debts: sortByRate(rows).map(publicDebt) });
  }));

  app.post('/api/debts', requireAuth, wrap(async function (req, res) {
    if (writeLimited('debt:' + req.user.id)) {
      return res.status(429).json({ ok: false, error: 'Too many updates. Try again in a minute.' });
    }
    const parsed = readDebt(req.body);
    if (parsed.error) return res.status(400).json({ ok: false, error: parsed.error });
    const existing = await store.listDebts(req.user.id);
    if (existing.length >= MAX_DEBTS) {
      return res.status(400).json({ ok: false, error: 'You can track up to 50 debts.' });
    }
    const doc = Object.assign({
      id: security.newId(),
      userId: req.user.id,
      createdAt: new Date().toISOString()
    }, parsed);
    await store.saveDebt(doc);
    await record('debt_created', { userId: req.user.id, email: req.user.email, ip: req.ip, debtType: doc.type });
    res.status(201).json({ ok: true, debt: publicDebt(doc) });
  }));

  app.patch('/api/debts/:id', requireAuth, wrap(async function (req, res) {
    if (writeLimited('debt:' + req.user.id)) {
      return res.status(429).json({ ok: false, error: 'Too many updates. Try again in a minute.' });
    }
    const id = cleanId(req.params.id);
    const existing = id ? await store.findDebt(req.user.id, id) : null;
    if (!existing) return res.status(404).json({ ok: false, error: 'Debt not found.' });
    const parsed = readDebt(req.body);
    if (parsed.error) return res.status(400).json({ ok: false, error: parsed.error });
    const doc = Object.assign(existing, parsed);
    await store.saveDebt(doc);
    await record('debt_updated', { userId: req.user.id, email: req.user.email, ip: req.ip });
    res.json({ ok: true, debt: publicDebt(doc) });
  }));

  app.delete('/api/debts/:id', requireAuth, wrap(async function (req, res) {
    const id = cleanId(req.params.id);
    if (!id) return res.status(404).json({ ok: false, error: 'Debt not found.' });
    const removed = await store.deleteDebt(req.user.id, id);
    if (!removed) return res.status(404).json({ ok: false, error: 'Debt not found.' });
    await record('debt_deleted', { userId: req.user.id, email: req.user.email, ip: req.ip });
    res.json({ ok: true });
  }));
}

module.exports = { mountDebts, DEBT_TYPES, publicDebt, sortByRate };
