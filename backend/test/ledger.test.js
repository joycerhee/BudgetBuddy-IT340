'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { createApp } = require('../app');
const { createFileStore } = require('../store');

async function boot() {
  const file = path.join(os.tmpdir(), 'bb-ledger-' + Date.now() + '-' + Math.random().toString(16).slice(2) + '.json');
  const store = createFileStore(file);
  const app = await createApp(store, {
    sendMail: async function () { return { ok: false, skipped: true }; }
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(function (resolve) { server.once('listening', resolve); });
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    close: function () {
      server.close();
      fs.rmSync(file, { force: true });
    },
    api: async function (urlPath, options) {
      const opts = options || {};
      const headers = Object.assign({
        'Content-Type': 'application/json',
        'Sec-Fetch-Site': 'same-origin'
      }, opts.headers || {});
      const response = await fetch(base + urlPath, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined
      });
      const data = await response.json();
      return { status: response.status, data: data, response: response };
    }
  };
}

async function account(ctx, email) {
  await ctx.api('/api/register', {
    method: 'POST',
    body: { name: 'Test User', email: email, password: 'ledger-pass' }
  });
  const login = await ctx.api('/api/login', {
    method: 'POST',
    body: { email: email, password: 'ledger-pass' }
  });
  const raw = login.response.headers.get('set-cookie') || '';
  const match = raw.match(/bb_session=[^;]*/);
  return match ? match[0] : '';
}

test('search only returns the signed-in user transactions', async function () {
  const ctx = await boot();
  try {
    const ada = await account(ctx, 'ada-ledger@example.com');
    const grace = await account(ctx, 'grace-ledger@example.com');
    const created = await ctx.api('/api/transactions', {
      method: 'POST',
      headers: { Cookie: ada },
      body: { type: 'expense', category: 'Food', description: 'Market groceries', amount: 54.32, date: '2026-12-01' }
    });
    assert.equal(created.status, 201);
    await ctx.api('/api/transactions', {
      method: 'POST',
      headers: { Cookie: grace },
      body: { type: 'expense', category: 'Food', description: 'Market groceries secret', amount: 10, date: '2026-12-02' }
    });

    const found = await ctx.api('/api/transactions?q=' + encodeURIComponent('market') + '&category=Food', {
      headers: { Cookie: ada }
    });
    assert.equal(found.status, 200);
    assert.equal(found.data.transactions.length, 1);
    assert.equal(found.data.transactions[0].description, 'Market groceries');
    assert.equal(found.data.transactions[0].amountCents, 5432);

    const stolen = await ctx.api('/api/transactions/' + created.data.transaction.id, {
      method: 'DELETE',
      headers: { Cookie: grace }
    });
    assert.equal(stolen.status, 404);

    const injected = await ctx.api('/api/transactions?q=' + encodeURIComponent('.*'), {
      headers: { Cookie: ada }
    });
    assert.equal(injected.data.transactions.length, 0);

    const summary = await ctx.api('/api/summary?month=2026-12', { headers: { Cookie: ada } });
    assert.equal(summary.data.expenseCents, 5432);
    assert.equal(summary.data.categories[0].category, 'Food');
  } finally {
    ctx.close();
  }
});

test('budgets and goals update from real amounts', async function () {
  const ctx = await boot();
  try {
    const cookie = await account(ctx, 'budget@example.com');
    const headers = { Cookie: cookie };
    await ctx.api('/api/transactions', {
      method: 'POST',
      headers: headers,
      body: { type: 'income', category: 'Salary', description: 'Paycheck', amount: 1800, date: '2026-12-03' }
    });
    await ctx.api('/api/budgets', {
      method: 'PUT',
      headers: headers,
      body: { month: '2026-12', category: 'Food', amount: 300 }
    });
    await ctx.api('/api/transactions', {
      method: 'POST',
      headers: headers,
      body: { type: 'expense', category: 'Food', description: 'Lunch', amount: 120, date: '2026-12-04' }
    });
    const summary = await ctx.api('/api/summary?month=2026-12', { headers: headers });
    assert.equal(summary.data.incomeCents, 180000);
    assert.equal(summary.data.budgets[0].spentCents, 12000);
    assert.equal(summary.data.budgets[0].limitCents, 30000);
    assert.equal(summary.data.balanceCents, 180000 - 12000);

    const goal = await ctx.api('/api/goals', {
      method: 'POST',
      headers: headers,
      body: { name: 'Emergency fund', target: 1000, saved: 0 }
    });
    assert.equal(goal.status, 201);
    const added = await ctx.api('/api/goals/' + goal.data.goal.id, {
      method: 'PATCH',
      headers: headers,
      body: { add: 150 }
    });
    assert.equal(added.data.goal.savedCents, 15000);

    const reports = await ctx.api('/api/reports?month=2026-12', { headers: headers });
    assert.equal(reports.data.months.length, 6);
    const december = reports.data.months[5];
    assert.equal(december.incomeCents, 180000);
    assert.equal(december.expenseCents, 12000);
  } finally {
    ctx.close();
  }
});

test('transaction routes require a session', async function () {
  const ctx = await boot();
  try {
    const open = await ctx.api('/api/transactions');
    assert.equal(open.status, 401);
    const bad = await ctx.api('/api/transactions', {
      method: 'POST',
      body: { type: 'expense', category: { $gt: '' }, description: 'x', amount: 1, date: '2026-12-01' }
    });
    assert.equal(bad.status, 401);
  } finally {
    ctx.close();
  }
});
