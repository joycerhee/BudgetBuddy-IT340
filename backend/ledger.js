'use strict';

const security = require('./security');

const EXPENSE_CATEGORIES = ['Housing', 'Food', 'Transport', 'Entertainment', 'Utilities', 'Health', 'Shopping', 'Other'];
const INCOME_CATEGORIES = ['Salary', 'Refund', 'Gift', 'Other'];
const MAX_TRANSACTIONS = 2000;
const MAX_GOALS = 20;

function cleanText(value, max) {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/[\u0000-\u001F]/g, '');
  if (text.length < 1 || text.length > max) return null;
  return text;
}

function cleanAmount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const cents = Math.round(value * 100);
  if (cents <= 0 || cents > 100000000) return null;
  return cents;
}

function cleanDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value + 'T00:00:00Z');
  if (Number.isNaN(parsed.getTime())) return null;
  if (parsed.toISOString().slice(0, 10) !== value) return null;
  return value;
}

function cleanMonth(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}$/.test(value)) return null;
  const month = Number(value.slice(5, 7));
  const year = Number(value.slice(0, 4));
  if (month < 1 || month > 12 || year < 2000 || year > 2100) return null;
  return value;
}

function cleanId(value) {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value) ? value : null;
}

function categoriesFor(type) {
  return type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
}

function publicTransaction(row) {
  return {
    id: row.id,
    type: row.type,
    category: row.category,
    description: row.description,
    date: row.date,
    amountCents: row.amountCents
  };
}

function monthShift(month, delta) {
  const year = Number(month.slice(0, 4));
  const mon = Number(month.slice(5, 7)) - 1 + delta;
  const date = new Date(Date.UTC(year, mon, 1));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return y + '-' + m;
}

function monthEnd(month) {
  const shifted = monthShift(month, 1);
  const date = new Date(shifted + '-01T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function readTransaction(body) {
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const type = source.type === 'income' || source.type === 'expense' ? source.type : null;
  const category = typeof source.category === 'string' ? source.category : '';
  const description = cleanText(source.description, 120);
  const date = cleanDate(source.date);
  const amountCents = cleanAmount(source.amount);
  if (!type) return { error: 'Choose income or expense.' };
  if (categoriesFor(type).indexOf(category) === -1) return { error: 'Choose a category from the list.' };
  if (!description) return { error: 'Enter a description up to 120 characters.' };
  if (!date) return { error: 'Enter a valid date.' };
  if (!amountCents) return { error: 'Enter an amount greater than zero.' };
  return { type: type, category: category, description: description, date: date, amountCents: amountCents };
}

function sumType(rows, type) {
  return rows.reduce(function (total, row) {
    return row.type === type ? total + row.amountCents : total;
  }, 0);
}

function mountLedger(app, ctx) {
  const store = ctx.store;
  const requireAuth = ctx.requireAuth;
  const wrap = ctx.wrap;
  const record = ctx.record;
  const writeLimited = security.makeLimiter(40, 60 * 1000);

  function currentMonth() {
    return new Date().toISOString().slice(0, 7);
  }

  app.get('/api/transactions', requireAuth, wrap(async function (req, res) {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length > 80) return res.status(400).json({ ok: false, error: 'Search text is too long.' });
    const type = req.query.type === 'income' || req.query.type === 'expense' ? req.query.type : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    if (category && EXPENSE_CATEGORIES.concat(INCOME_CATEGORIES).indexOf(category) === -1) {
      return res.status(400).json({ ok: false, error: 'Unknown category.' });
    }
    const from = req.query.from ? cleanDate(req.query.from) : '';
    const to = req.query.to ? cleanDate(req.query.to) : '';
    if (req.query.from && !from) return res.status(400).json({ ok: false, error: 'Enter a valid start date.' });
    if (req.query.to && !to) return res.status(400).json({ ok: false, error: 'Enter a valid end date.' });
    const rows = await store.listTransactions(req.user.id, {
      q: q,
      type: type,
      category: category,
      from: from,
      to: to,
      limit: 200
    });
    await record('transactions_searched', {
      userId: req.user.id,
      email: req.user.email,
      ip: req.ip,
      query: q,
      count: rows.length
    });
    res.json({ ok: true, transactions: rows.map(publicTransaction) });
  }));

  app.post('/api/transactions', requireAuth, wrap(async function (req, res) {
    if (writeLimited('tx:' + req.user.id)) {
      return res.status(429).json({ ok: false, error: 'Too many updates. Try again in a minute.' });
    }
    const parsed = readTransaction(req.body);
    if (parsed.error) return res.status(400).json({ ok: false, error: parsed.error });
    const count = await store.countTransactions(req.user.id);
    if (count >= MAX_TRANSACTIONS) {
      return res.status(400).json({ ok: false, error: 'This account has reached the transaction limit.' });
    }
    const doc = {
      id: security.newId(),
      userId: req.user.id,
      type: parsed.type,
      category: parsed.category,
      description: parsed.description,
      date: parsed.date,
      amountCents: parsed.amountCents,
      createdAt: new Date().toISOString()
    };
    await store.insertTransaction(doc);
    await record('transaction_created', { userId: req.user.id, email: req.user.email, ip: req.ip, transactionId: doc.id });
    res.status(201).json({ ok: true, transaction: publicTransaction(doc) });
  }));

  app.patch('/api/transactions/:id', requireAuth, wrap(async function (req, res) {
    const id = cleanId(req.params.id);
    if (!id) return res.status(404).json({ ok: false, error: 'Transaction not found.' });
    const existing = await store.findTransaction(req.user.id, id);
    if (!existing) return res.status(404).json({ ok: false, error: 'Transaction not found.' });
    const parsed = readTransaction(req.body);
    if (parsed.error) return res.status(400).json({ ok: false, error: parsed.error });
    existing.type = parsed.type;
    existing.category = parsed.category;
    existing.description = parsed.description;
    existing.date = parsed.date;
    existing.amountCents = parsed.amountCents;
    const saved = await store.saveTransaction(existing);
    if (!saved) return res.status(404).json({ ok: false, error: 'Transaction not found.' });
    await record('transaction_updated', { userId: req.user.id, email: req.user.email, ip: req.ip, transactionId: id });
    res.json({ ok: true, transaction: publicTransaction(saved) });
  }));

  app.delete('/api/transactions/:id', requireAuth, wrap(async function (req, res) {
    const id = cleanId(req.params.id);
    if (!id) return res.status(404).json({ ok: false, error: 'Transaction not found.' });
    const removed = await store.deleteTransaction(req.user.id, id);
    if (!removed) return res.status(404).json({ ok: false, error: 'Transaction not found.' });
    await record('transaction_deleted', { userId: req.user.id, email: req.user.email, ip: req.ip, transactionId: id });
    res.json({ ok: true });
  }));

  app.get('/api/summary', requireAuth, wrap(async function (req, res) {
    const month = req.query.month ? cleanMonth(req.query.month) : currentMonth();
    if (!month) return res.status(400).json({ ok: false, error: 'Enter a month as YYYY-MM.' });
    const previous = monthShift(month, -1);
    const rows = await store.listTransactions(req.user.id, {
      from: previous + '-01',
      to: monthEnd(month),
      limit: 2000
    });
    const currentRows = rows.filter(function (row) { return row.date.slice(0, 7) === month; });
    const previousRows = rows.filter(function (row) { return row.date.slice(0, 7) === previous; });
    const expenseCents = sumType(currentRows, 'expense');
    const incomeCents = sumType(currentRows, 'income');
    const byCategory = {};
    currentRows.forEach(function (row) {
      if (row.type !== 'expense') return;
      byCategory[row.category] = (byCategory[row.category] || 0) + row.amountCents;
    });
    const categories = Object.keys(byCategory).map(function (name) {
      return {
        category: name,
        cents: byCategory[name],
        percent: expenseCents ? Math.round((byCategory[name] / expenseCents) * 100) : 0
      };
    }).sort(function (a, b) { return b.cents - a.cents; });
    const budgetRows = await store.listBudgets(req.user.id, month);
    res.json({
      ok: true,
      month: month,
      incomeCents: incomeCents,
      expenseCents: expenseCents,
      balanceCents: incomeCents - expenseCents,
      previous: {
        incomeCents: sumType(previousRows, 'income'),
        expenseCents: sumType(previousRows, 'expense'),
        balanceCents: sumType(previousRows, 'income') - sumType(previousRows, 'expense')
      },
      categories: categories,
      recent: currentRows.slice(0, 6).map(publicTransaction),
      budgets: budgetRows.map(function (row) {
        return {
          id: row.id,
          category: row.category,
          limitCents: row.limitCents,
          spentCents: byCategory[row.category] || 0
        };
      })
    });
  }));

  app.get('/api/reports', requireAuth, wrap(async function (req, res) {
    const month = req.query.month ? cleanMonth(req.query.month) : currentMonth();
    if (!month) return res.status(400).json({ ok: false, error: 'Enter a month as YYYY-MM.' });
    const start = monthShift(month, -5);
    const rows = await store.listTransactions(req.user.id, {
      from: start + '-01',
      to: monthEnd(month),
      limit: 2000
    });
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const key = monthShift(month, -i);
      const slice = rows.filter(function (row) { return row.date.slice(0, 7) === key; });
      const incomeCents = sumType(slice, 'income');
      const expenseCents = sumType(slice, 'expense');
      months.push({
        month: key,
        incomeCents: incomeCents,
        expenseCents: expenseCents,
        balanceCents: incomeCents - expenseCents
      });
    }
    res.json({ ok: true, month: month, months: months });
  }));

  app.get('/api/budgets', requireAuth, wrap(async function (req, res) {
    const month = req.query.month ? cleanMonth(req.query.month) : currentMonth();
    if (!month) return res.status(400).json({ ok: false, error: 'Enter a month as YYYY-MM.' });
    const rows = await store.listBudgets(req.user.id, month);
    res.json({
      ok: true,
      month: month,
      categories: EXPENSE_CATEGORIES,
      budgets: rows.map(function (row) {
        return { id: row.id, category: row.category, limitCents: row.limitCents };
      })
    });
  }));

  app.put('/api/budgets', requireAuth, wrap(async function (req, res) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const month = cleanMonth(body.month) || currentMonth();
    const category = typeof body.category === 'string' ? body.category : '';
    const limitCents = cleanAmount(body.amount);
    if (EXPENSE_CATEGORIES.indexOf(category) === -1) {
      return res.status(400).json({ ok: false, error: 'Choose a spending category.' });
    }
    if (!limitCents) return res.status(400).json({ ok: false, error: 'Enter a budget greater than zero.' });
    const saved = await store.saveBudget({
      id: security.newId(),
      userId: req.user.id,
      month: month,
      category: category,
      limitCents: limitCents
    });
    await record('budget_saved', { userId: req.user.id, email: req.user.email, ip: req.ip, category: category, month: month });
    res.json({ ok: true, budget: { id: saved.id, category: saved.category, limitCents: saved.limitCents, month: month } });
  }));

  app.delete('/api/budgets/:id', requireAuth, wrap(async function (req, res) {
    const id = cleanId(req.params.id);
    if (!id) return res.status(404).json({ ok: false, error: 'Budget not found.' });
    const removed = await store.deleteBudget(req.user.id, id);
    if (!removed) return res.status(404).json({ ok: false, error: 'Budget not found.' });
    await record('budget_deleted', { userId: req.user.id, email: req.user.email, ip: req.ip });
    res.json({ ok: true });
  }));

  app.get('/api/goals', requireAuth, wrap(async function (req, res) {
    const rows = await store.listGoals(req.user.id);
    res.json({
      ok: true,
      goals: rows.map(function (row) {
        return { id: row.id, name: row.name, targetCents: row.targetCents, savedCents: row.savedCents };
      })
    });
  }));

  app.post('/api/goals', requireAuth, wrap(async function (req, res) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const name = cleanText(body.name, 80);
    const targetCents = cleanAmount(body.target);
    let savedCents = 0;
    if (!(body.saved === undefined || body.saved === '' || body.saved === null)) {
      savedCents = body.saved === 0 ? 0 : cleanAmount(body.saved);
    }
    if (!name) return res.status(400).json({ ok: false, error: 'Name the goal.' });
    if (!targetCents) return res.status(400).json({ ok: false, error: 'Enter a target amount.' });
    if (savedCents === null) return res.status(400).json({ ok: false, error: 'Saved amount must be zero or more.' });
    const existing = await store.listGoals(req.user.id);
    if (existing.length >= MAX_GOALS) {
      return res.status(400).json({ ok: false, error: 'You can keep up to 20 goals.' });
    }
    const doc = {
      id: security.newId(),
      userId: req.user.id,
      name: name,
      targetCents: targetCents,
      savedCents: savedCents,
      createdAt: new Date().toISOString()
    };
    await store.saveGoal(doc);
    await record('goal_created', { userId: req.user.id, email: req.user.email, ip: req.ip });
    res.status(201).json({ ok: true, goal: { id: doc.id, name: doc.name, targetCents: doc.targetCents, savedCents: doc.savedCents } });
  }));

  app.patch('/api/goals/:id', requireAuth, wrap(async function (req, res) {
    const id = cleanId(req.params.id);
    const existing = id ? await store.findGoal(req.user.id, id) : null;
    if (!existing) return res.status(404).json({ ok: false, error: 'Goal not found.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (body.name !== undefined) {
      const name = cleanText(body.name, 80);
      if (!name) return res.status(400).json({ ok: false, error: 'Name the goal.' });
      existing.name = name;
    }
    if (body.target !== undefined) {
      const targetCents = cleanAmount(body.target);
      if (!targetCents) return res.status(400).json({ ok: false, error: 'Enter a target amount.' });
      existing.targetCents = targetCents;
    }
    if (body.saved !== undefined) {
      const savedCents = body.saved === 0 ? 0 : cleanAmount(body.saved);
      if (savedCents === null) return res.status(400).json({ ok: false, error: 'Saved amount must be zero or more.' });
      existing.savedCents = savedCents;
    }
    if (body.add !== undefined) {
      const addCents = cleanAmount(body.add);
      if (!addCents) return res.status(400).json({ ok: false, error: 'Enter an amount to add.' });
      existing.savedCents += addCents;
    }
    await store.saveGoal(existing);
    await record('goal_updated', { userId: req.user.id, email: req.user.email, ip: req.ip });
    res.json({
      ok: true,
      goal: { id: existing.id, name: existing.name, targetCents: existing.targetCents, savedCents: existing.savedCents }
    });
  }));

  app.delete('/api/goals/:id', requireAuth, wrap(async function (req, res) {
    const id = cleanId(req.params.id);
    if (!id) return res.status(404).json({ ok: false, error: 'Goal not found.' });
    const removed = await store.deleteGoal(req.user.id, id);
    if (!removed) return res.status(404).json({ ok: false, error: 'Goal not found.' });
    await record('goal_deleted', { userId: req.user.id, email: req.user.email, ip: req.ip });
    res.json({ ok: true });
  }));
}

module.exports = {
  mountLedger,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES
};
