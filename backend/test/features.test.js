'use strict';

/*
 * Tests for debts, tips, resource search, the authenticator app and CSV export.
 * Same setup as ledger.test.js: a temporary JSON store and no real email.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { createApp } = require('../app');
const { createFileStore } = require('../store');
const totp = require('../totp');
const { csvCell } = require('../export');

async function boot() {
  const file = path.join(os.tmpdir(), 'bb-features-' + Date.now() + '-' + Math.random().toString(16).slice(2) + '.json');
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
      const text = await response.text();
      let data = text;
      try { data = JSON.parse(text); } catch (err) { /* CSV */ }
      return { status: response.status, data: data, response: response };
    }
  };
}

function cookieFrom(response) {
  const match = (response.headers.get('set-cookie') || '').match(/bb_session=[^;]*/);
  return match ? match[0] : '';
}

async function account(ctx, email) {
  await ctx.api('/api/register', {
    method: 'POST',
    body: { name: 'Test User', email: email, password: 'feature-pass' }
  });
  const login = await ctx.api('/api/login', {
    method: 'POST',
    body: { email: email, password: 'feature-pass' }
  });
  return cookieFrom(login.response);
}

function as(cookie, extra) {
  return Object.assign({ headers: { Cookie: cookie } }, extra || {});
}

test('debts can be added, edited and deleted by their owner only', async function () {
  const ctx = await boot();
  try {
    const ada = await account(ctx, 'ada-debts@example.com');
    const grace = await account(ctx, 'grace-debts@example.com');

    const visa = await ctx.api('/api/debts', as(ada, {
      method: 'POST',
      body: { name: 'Visa', type: 'Credit card', balance: 1200.5, interestRate: 24.99, minimumPayment: 35 }
    }));
    assert.equal(visa.status, 201);
    assert.equal(visa.data.debt.balanceCents, 120050);
    assert.equal(visa.data.debt.interestRate, 24.99);

    await ctx.api('/api/debts', as(ada, {
      method: 'POST',
      body: { name: 'Car', type: 'Car loan', balance: 9000, interestRate: 6.5, minimumPayment: 280 }
    }));
    const list = await ctx.api('/api/debts', as(ada));
    assert.deepEqual(list.data.debts.map(function (d) { return d.name; }), ['Visa', 'Car']);

    const other = await ctx.api('/api/debts', as(grace));
    assert.equal(other.data.debts.length, 0);
    const steal = await ctx.api('/api/debts/' + visa.data.debt.id, as(grace, { method: 'DELETE' }));
    assert.equal(steal.status, 404);

    const edit = await ctx.api('/api/debts/' + visa.data.debt.id, as(ada, {
      method: 'PATCH',
      body: { name: 'Visa', type: 'Credit card', balance: 900, interestRate: 19.99, minimumPayment: 30 }
    }));
    assert.equal(edit.status, 200);
    assert.equal(edit.data.debt.balanceCents, 90000);

    const removed = await ctx.api('/api/debts/' + visa.data.debt.id, as(ada, { method: 'DELETE' }));
    assert.equal(removed.status, 200);
    const after = await ctx.api('/api/debts', as(ada));
    assert.equal(after.data.debts.length, 1);
  } finally {
    ctx.close();
  }
});

test('debt input must be plain values in range', async function () {
  const ctx = await boot();
  try {
    const ada = await account(ctx, 'ada-debt-input@example.com');
    const good = { name: 'Card', type: 'Credit card', balance: 100, interestRate: 20, minimumPayment: 10 };
    const cases = [
      { name: { $gt: '' } },
      { type: 'Lottery' },
      { balance: -5 },
      { balance: '100' },
      { interestRate: 101 },
      { minimumPayment: null }
    ];
    for (const change of cases) {
      const res = await ctx.api('/api/debts', as(ada, { method: 'POST', body: Object.assign({}, good, change) }));
      assert.equal(res.status, 400, JSON.stringify(change));
    }
    const noLogin = await ctx.api('/api/debts');
    assert.equal(noLogin.status, 401);
  } finally {
    ctx.close();
  }
});

test('tips rate the debt level from debts and recent spending', async function () {
  const ctx = await boot();
  try {
    const ada = await account(ctx, 'ada-tips@example.com');
    const none = await ctx.api('/api/tips', as(ada));
    assert.equal(none.status, 200);
    assert.equal(none.data.level, 'none');
    assert.equal(none.data.tips.length, 0);

    const today = new Date().toISOString().slice(0, 10);
    await ctx.api('/api/transactions', as(ada, {
      method: 'POST',
      body: { type: 'income', category: 'Salary', description: 'Pay', date: today, amount: 2000 }
    }));
    await ctx.api('/api/transactions', as(ada, {
      method: 'POST',
      body: { type: 'expense', category: 'Food', description: 'Takeout', date: today, amount: 500 }
    }));
    await ctx.api('/api/debts', as(ada, {
      method: 'POST',
      body: { name: 'Visa', type: 'Credit card', balance: 8000, interestRate: 24.99, minimumPayment: 250 }
    }));
    await ctx.api('/api/debts', as(ada, {
      method: 'POST',
      body: { name: 'Loan', type: 'Student loan', balance: 6000, interestRate: 5, minimumPayment: 100 }
    }));

    const high = await ctx.api('/api/tips', as(ada));
    assert.equal(high.data.level, 'high');
    assert.equal(high.data.metrics.totalDebt, 14000);
    const ids = high.data.tips.map(function (tip) { return tip.id; });
    assert.ok(ids.includes('avalanche'));
    assert.ok(ids.includes('card-interest'));
    assert.ok(ids.includes('cut-food'));
    assert.match(high.data.tips[0].title, /Visa/);
  } finally {
    ctx.close();
  }
});

test('resource search filters by words and kind', async function () {
  const ctx = await boot();
  try {
    const ada = await account(ctx, 'ada-resources@example.com');
    const all = await ctx.api('/api/resources/search', as(ada));
    assert.ok(all.data.results.length > 10);

    const cards = await ctx.api('/api/resources/search?q=credit%20card', as(ada));
    assert.ok(cards.data.results.length > 0);
    assert.ok(cards.data.results.length < all.data.results.length);
    assert.ok(cards.data.results.some(function (item) { return item.slug === 'balance-transfer'; }));

    const saving = await ctx.api('/api/resources/search?kind=saving', as(ada));
    assert.ok(saving.data.results.every(function (item) { return item.kind === 'saving'; }));

    const nothing = await ctx.api('/api/resources/search?q=zzzzqqq', as(ada));
    assert.equal(nothing.data.results.length, 0);

    const badKind = await ctx.api('/api/resources/search?kind=crypto', as(ada));
    assert.equal(badKind.status, 400);
    const longText = await ctx.api('/api/resources/search?q=' + 'a'.repeat(61), as(ada));
    assert.equal(longText.status, 400);
    const noLogin = await ctx.api('/api/resources/search');
    assert.equal(noLogin.status, 401);
  } finally {
    ctx.close();
  }
});

test('authenticator app replaces the email code once it is on', async function () {
  const ctx = await boot();
  try {
    const ada = await account(ctx, 'ada-app@example.com');
    const before = await ctx.api('/api/mfa/app', as(ada));
    assert.equal(before.data.enabled, false);

    const early = await ctx.api('/api/mfa/app/enable', as(ada, { method: 'POST', body: { code: '123456' } }));
    assert.equal(early.status, 400);

    const setup = await ctx.api('/api/mfa/app/setup', as(ada, { method: 'POST' }));
    assert.equal(setup.status, 200);
    assert.match(setup.data.secret, /^[A-Z2-7]{32}$/);
    assert.match(setup.data.otpauthUrl, /^otpauth:\/\/totp\//);
    const secret = setup.data.secret;

    const wrong = await ctx.api('/api/mfa/app/enable', as(ada, { method: 'POST', body: { code: '000000' } }));
    assert.equal(wrong.status, 400);

    const step = totp.currentStep();
    const on = await ctx.api('/api/mfa/app/enable', as(ada, {
      method: 'POST',
      body: { code: totp.codeForStep(secret, step) }
    }));
    assert.equal(on.status, 200);
    const status = await ctx.api('/api/mfa/app', as(ada));
    assert.equal(status.data.enabled, true);
    assert.equal(JSON.stringify(status.data).includes(secret), false);

    const login = await ctx.api('/api/login', {
      method: 'POST',
      body: { email: 'ada-app@example.com', password: 'feature-pass' }
    });
    assert.equal(login.data.mfaRequired, true);
    assert.equal(login.data.method, 'app');
    assert.equal(cookieFrom(login.response), '');

    const used = await ctx.api('/api/mfa/verify', {
      method: 'POST',
      body: { challengeId: login.data.challengeId, code: totp.codeForStep(secret, step) }
    });
    assert.equal(used.status, 401, 'the code used to turn it on cannot sign in');

    const nextCode = totp.codeForStep(secret, step + 1);
    const good = await ctx.api('/api/mfa/verify', {
      method: 'POST',
      body: { challengeId: login.data.challengeId, code: nextCode }
    });
    assert.equal(good.status, 200);
    const cookie = cookieFrom(good.response);
    assert.match(cookie, /^bb_session=[a-f0-9]{64}$/);

    const again = await ctx.api('/api/login', {
      method: 'POST',
      body: { email: 'ada-app@example.com', password: 'feature-pass' }
    });
    const replay = await ctx.api('/api/mfa/verify', {
      method: 'POST',
      body: { challengeId: again.data.challengeId, code: nextCode }
    });
    assert.equal(replay.status, 401, 'a code cannot be used twice');

    const activity = await ctx.api('/api/activity', as(cookie));
    assert.equal(JSON.stringify(activity.data).includes(secret), false);
  } finally {
    ctx.close();
  }
});

test('turning the authenticator app off needs the password and a code', async function () {
  const ctx = await boot();
  try {
    const ada = await account(ctx, 'ada-app-off@example.com');
    const setup = await ctx.api('/api/mfa/app/setup', as(ada, { method: 'POST' }));
    const step = totp.currentStep();
    await ctx.api('/api/mfa/app/enable', as(ada, {
      method: 'POST',
      body: { code: totp.codeForStep(setup.data.secret, step) }
    }));

    const nextCode = totp.codeForStep(setup.data.secret, step + 1);
    const badPassword = await ctx.api('/api/mfa/app/disable', as(ada, {
      method: 'POST',
      body: { password: 'wrong-pass', code: nextCode }
    }));
    assert.equal(badPassword.status, 400);

    const off = await ctx.api('/api/mfa/app/disable', as(ada, {
      method: 'POST',
      body: { password: 'feature-pass', code: nextCode }
    }));
    assert.equal(off.status, 200);

    const login = await ctx.api('/api/login', {
      method: 'POST',
      body: { email: 'ada-app-off@example.com', password: 'feature-pass' }
    });
    assert.notEqual(login.data.method, 'app');
  } finally {
    ctx.close();
  }
});

test('CSV export matches the search and is safe to open in a spreadsheet', async function () {
  const ctx = await boot();
  try {
    const ada = await account(ctx, 'ada-csv@example.com');
    const grace = await account(ctx, 'grace-csv@example.com');
    await ctx.api('/api/transactions', as(ada, {
      method: 'POST',
      body: { type: 'income', category: 'Salary', description: 'Paycheck', date: '2026-11-01', amount: 1500 }
    }));
    await ctx.api('/api/transactions', as(ada, {
      method: 'POST',
      body: { type: 'expense', category: 'Food', description: '=HYPERLINK("http://bad")', date: '2026-11-02', amount: 12.5 }
    }));
    await ctx.api('/api/transactions', as(grace, {
      method: 'POST',
      body: { type: 'expense', category: 'Food', description: 'Not Ada', date: '2026-11-03', amount: 5 }
    }));

    const all = await ctx.api('/api/transactions/export', as(ada));
    assert.equal(all.status, 200);
    assert.match(all.response.headers.get('content-type'), /^text\/csv/);
    assert.match(all.response.headers.get('content-disposition'), /attachment; filename="budgetbuddy-transactions-/);
    const lines = all.data.trim().split('\r\n');
    assert.equal(lines[0], 'Date,Type,Category,Description,Amount');
    assert.equal(lines.length, 3);
    assert.ok(all.data.includes('"Paycheck",1500.00'));
    assert.ok(all.data.includes('"\'=HYPERLINK(""http://bad"")",-12.50'));
    assert.equal(all.data.includes('Not Ada'), false);

    const income = await ctx.api('/api/transactions/export?type=income', as(ada));
    assert.equal(income.data.trim().split('\r\n').length, 2);

    const badDate = await ctx.api('/api/transactions/export?from=2026-13-01', as(ada));
    assert.equal(badDate.status, 400);
    const noLogin = await ctx.api('/api/transactions/export');
    assert.equal(noLogin.status, 401);

    assert.equal(csvCell('+1'), '"\'+1"');
    assert.equal(csvCell('@sum'), '"\'@sum"');
    assert.equal(csvCell('plain'), '"plain"');
  } finally {
    ctx.close();
  }
});
