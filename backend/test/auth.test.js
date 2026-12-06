'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { createApp } = require('../app');
const { createFileStore } = require('../store');

async function boot(sendMail) {
  const file = path.join(os.tmpdir(), 'bb-' + Date.now() + '-' + Math.random().toString(16).slice(2) + '.json');
  const store = createFileStore(file);
  const sent = [];
  const app = await createApp(store, {
    revealCodes: true,
    sendMail: sendMail || async function (message) {
      sent.push(message);
      return { ok: true, id: 'test' };
    }
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(function (resolve) { server.once('listening', resolve); });
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    sent: sent,
    file: file,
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

function cookieHeader(response) {
  const raw = response.headers.get('set-cookie') || '';
  const match = raw.match(/bb_session=[^;]*/);
  return match ? match[0] : '';
}

test('register, email code, session, and logout', async function () {
  const ctx = await boot();
  try {
    const created = await ctx.api('/api/register', {
      method: 'POST',
      body: { name: 'Ada Lovelace', email: 'Ada@Example.com', password: 'correct horse' }
    });
    assert.equal(created.status, 201);

    const login = await ctx.api('/api/login', {
      method: 'POST',
      body: { email: 'ada@example.com', password: 'correct horse', remember: true }
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.mfaRequired, true);
    assert.equal(ctx.sent.length, 1);
    assert.match(ctx.sent[0].html, /[0-9]{6}/);
    assert.equal(ctx.sent[0].to, 'ada@example.com');
    assert.doesNotMatch(JSON.stringify(ctx.sent), /correct horse/);

    const early = await ctx.api('/api/me');
    assert.equal(early.status, 401);

    const bad = await ctx.api('/api/mfa/verify', {
      method: 'POST',
      body: { challengeId: login.data.challengeId, code: '000000' }
    });
    assert.equal(bad.status, 401);

    const good = await ctx.api('/api/mfa/verify', {
      method: 'POST',
      body: { challengeId: login.data.challengeId, code: login.data.devCode }
    });
    assert.equal(good.status, 200);
    assert.equal(good.data.user.name, 'Ada Lovelace');
    const cookie = cookieHeader(good.response);
    assert.match(cookie, /^bb_session=[a-f0-9]{64}$/);

    const me = await ctx.api('/api/me', { headers: { Cookie: cookie } });
    assert.equal(me.data.user.email, 'ada@example.com');

    const activity = await ctx.api('/api/activity', { headers: { Cookie: cookie } });
    const events = activity.data.events.map(function (row) { return row.event; });
    assert.ok(events.includes('password_hashed'));
    assert.ok(events.includes('mfa_success'));
    assert.equal(JSON.stringify(activity.data).includes('correct horse'), false);

    const out = await ctx.api('/api/logout', { method: 'POST', headers: { Cookie: cookie } });
    assert.equal(out.status, 200);
    const again = await ctx.api('/api/me', { headers: { Cookie: cookie } });
    assert.equal(again.status, 401);
  } finally {
    ctx.close();
  }
});

test('wrong password and injected email objects are rejected', async function () {
  const ctx = await boot();
  try {
    await ctx.api('/api/register', {
      method: 'POST',
      body: { name: 'Grace', email: 'grace@example.com', password: 'battery-staple' }
    });
    const wrong = await ctx.api('/api/login', {
      method: 'POST',
      body: { email: 'grace@example.com', password: 'nope-nope' }
    });
    assert.equal(wrong.status, 401);
    const injected = await ctx.api('/api/login', {
      method: 'POST',
      body: { email: { $gt: '' }, password: 'battery-staple' }
    });
    assert.equal(injected.status, 401);
    const dup = await ctx.api('/api/register', {
      method: 'POST',
      body: { name: 'Grace', email: 'grace@example.com', password: 'battery-staple' }
    });
    assert.equal(dup.status, 409);
  } finally {
    ctx.close();
  }
});

test('cross-site writes are refused', async function () {
  const ctx = await boot();
  try {
    const blocked = await ctx.api('/api/login', {
      method: 'POST',
      headers: { 'Sec-Fetch-Site': 'cross-site' },
      body: { email: 'a@b.co', password: 'whatever1' }
    });
    assert.equal(blocked.status, 403);
  } finally {
    ctx.close();
  }
});

test('password reset email changes the password', async function () {
  const ctx = await boot();
  try {
    await ctx.api('/api/register', {
      method: 'POST',
      body: { name: 'Lin', email: 'lin@example.com', password: 'old-password' }
    });
    const forgot = await ctx.api('/api/password/forgot', {
      method: 'POST',
      body: { email: 'lin@example.com' }
    });
    assert.equal(forgot.data.ok, true);
    assert.match(forgot.data.devCode, /^[0-9]{6}$/);
    const reset = await ctx.api('/api/password/reset', {
      method: 'POST',
      body: { challengeId: forgot.data.challengeId, code: forgot.data.devCode, password: 'new-password' }
    });
    assert.equal(reset.status, 200);
    const login = await ctx.api('/api/login', {
      method: 'POST',
      body: { email: 'lin@example.com', password: 'new-password' }
    });
    assert.equal(login.data.mfaRequired, true);
  } finally {
    ctx.close();
  }
});

test('sign-in continues when Resend is not configured', async function () {
  const ctx = await boot(async function () { return { ok: false, skipped: true }; });
  try {
    await ctx.api('/api/register', {
      method: 'POST',
      body: { name: 'Sam', email: 'sam@example.com', password: 'sam-password' }
    });
    const login = await ctx.api('/api/login', {
      method: 'POST',
      body: { email: 'sam@example.com', password: 'sam-password' }
    });
    assert.equal(login.data.mfa, 'unavailable');
    const cookie = cookieHeader(login.response);
    const me = await ctx.api('/api/me', { headers: { Cookie: cookie } });
    assert.equal(me.status, 200);
  } finally {
    ctx.close();
  }
});
