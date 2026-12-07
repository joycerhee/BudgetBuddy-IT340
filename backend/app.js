'use strict';

const express = require('express');
const path = require('path');
const crypto = require('crypto');
const security = require('./security');
const mailer = require('./mail');
const { mountLedger } = require('./ledger');
const { mountDebts } = require('./debts');
const { mountAdvice } = require('./advice');
const twoFactor = require('./twofactor');
const { mountExport } = require('./export');

const HOUR = 60 * 60;
const CODE_MINUTES = 10;
const MAX_CODE_ATTEMPTS = 5;
const COOKIE_NAME = 'bb_session';

function logLine(event, details) {
  const row = Object.assign({ time: new Date().toISOString(), event: event }, details);
  console.log(JSON.stringify(row));
  return row;
}

function sessionCookie(token, maxAge) {
  let cookie = COOKIE_NAME + '=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + maxAge;
  if (process.env.COOKIE_SECURE === 'true') cookie += '; Secure';
  return cookie;
}

function getCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  const pieces = header.split(';');
  for (let i = 0; i < pieces.length; i++) {
    const pair = pieces[i].trim().split('=');
    if (pair[0] === name) return decodeURIComponent(pair.slice(1).join('='));
  }
  return null;
}

function codeEmail(name, code, reason) {
  const who = security.escapeHtml(name || 'there');
  const safeCode = security.escapeHtml(code);
  return (
    '<p>Hi ' + who + ',</p>' +
    '<p>' + reason + '</p>' +
    '<p style="font-size:28px;letter-spacing:6px;font-weight:700">' + safeCode + '</p>' +
    '<p>This code expires in ' + CODE_MINUTES + ' minutes. If you did not ask for it, you can ignore this email.</p>'
  );
}

async function createApp(store, options) {
  const opts = options || {};
  const sendMail = opts.sendMail || mailer.sendMail;
  const revealCodes = opts.revealCodes === true;
  const dummyHash = opts.dummyHash || await security.hashPassword(crypto.randomBytes(16).toString('hex'));
  const limited = security.makeLimiter(10, 60 * 1000);
  const mailLimited = security.makeLimiter(5, 60 * 60 * 1000);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '20kb' }));
  app.use(function (req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  app.use(security.rejectCrossSite);

  async function record(event, details) {
    const row = logLine(event, details);
    if (details && details.userId) {
      try {
        await store.insertLog({
          time: row.time,
          event: event,
          userId: details.userId,
          ip: details.ip || '',
          email: details.email || ''
        });
      } catch (err) {
        logLine('log_write_failed', { message: err.message });
      }
    }
  }

  async function issueCode(user, purpose, extras) {
    const id = security.newId();
    const code = security.newCode();
    const codeHash = security.hashCode(id, code);
    await record('code_hashed', {
      userId: user.id,
      email: user.email,
      purpose: purpose,
      algorithm: 'sha256'
    });
    const challenge = {
      id: id,
      userId: user.id,
      email: user.email,
      purpose: purpose,
      codeHash: codeHash,
      expiresAt: new Date(Date.now() + CODE_MINUTES * 60 * 1000).toISOString(),
      attempts: 0,
      remember: !!(extras && extras.remember)
    };
    await store.insertChallenge(challenge);
    const subject = purpose === 'reset'
      ? 'Reset your BudgetBuddy password'
      : 'Your BudgetBuddy sign-in code';
    const reason = purpose === 'reset'
      ? 'Use this code to choose a new BudgetBuddy password.'
      : 'Use this code to finish signing in to BudgetBuddy.';
    const sent = await sendMail({
      to: user.email,
      subject: subject,
      html: codeEmail(user.name, code, reason),
      idempotencyKey: purpose + '/' + id
    });
    return { challenge: challenge, code: code, sent: sent };
  }

  const wrap = function (fn) {
    return function (req, res, next) {
      Promise.resolve(fn(req, res, next)).catch(next);
    };
  };

  const requireAuth = wrap(async function (req, res, next) {
    const token = getCookie(req, COOKIE_NAME);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) {
      return res.status(401).json({ ok: false, error: 'Not logged in.' });
    }
    const session = await store.findSession(security.sha256(token), new Date());
    if (!session) return res.status(401).json({ ok: false, error: 'Not logged in.' });
    const user = await store.findUserById(session.userId);
    if (!user) return res.status(401).json({ ok: false, error: 'Not logged in.' });
    req.user = user;
    req.tokenHash = session.tokenHash;
    next();
  });

  async function startSession(res, user, remember, ip) {
    const token = crypto.randomBytes(32).toString('hex');
    const maxAge = remember ? 14 * 24 * HOUR : HOUR;
    await store.insertSession({
      tokenHash: security.sha256(token),
      userId: user.id,
      expiresAt: new Date(Date.now() + maxAge * 1000).toISOString()
    });
    res.setHeader('Set-Cookie', sessionCookie(token, maxAge));
    await record('login_success', { userId: user.id, email: user.email, ip: ip });
  }

  app.get('/api/health', function (req, res) {
    res.json({ ok: true, mail: process.env.RESEND_API_KEY ? 'resend' : 'unconfigured' });
  });

  app.post('/api/register', wrap(async function (req, res) {
    if (limited('register:' + req.ip)) {
      await record('rate_limited', { route: 'register', ip: req.ip });
      return res.status(429).json({ ok: false, error: 'Too many attempts. Try again in a minute.' });
    }
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const name = security.cleanName(body.name);
    const email = security.cleanEmail(body.email);
    if (!name) return res.status(400).json({ ok: false, error: 'Enter your full name.' });
    if (!email) return res.status(400).json({ ok: false, error: 'Enter a valid email address.' });
    if (!security.validPassword(body.password)) {
      return res.status(400).json({ ok: false, error: 'Password must be 8 to 128 characters.' });
    }
    const passwordHash = await security.hashPassword(body.password);
    let user;
    try {
      user = await store.insertUser({
        id: security.newId(),
        name: name,
        email: email,
        passwordHash: passwordHash,
        createdAt: new Date().toISOString()
      });
    } catch (err) {
      if (err && err.code === 11000) {
        await record('register_duplicate', { email: email, ip: req.ip });
        return res.status(409).json({ ok: false, error: 'An account with that email already exists.' });
      }
      throw err;
    }
    await record('password_hashed', { userId: user.id, email: email, ip: req.ip, algorithm: 'scrypt' });
    await record('register_success', { userId: user.id, email: email, ip: req.ip });
    res.status(201).json({ ok: true });
  }));

  app.post('/api/login', wrap(async function (req, res) {
    if (limited('login:' + req.ip)) {
      await record('rate_limited', { route: 'login', ip: req.ip });
      return res.status(429).json({ ok: false, error: 'Too many attempts. Try again in a minute.' });
    }
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const email = security.cleanEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    const fail = async function () {
      await record('login_failed', { email: email || 'invalid', ip: req.ip });
      return res.status(401).json({ ok: false, error: 'Incorrect email or password.' });
    };
    if (!email || !password || password.length > 128) return fail();

    const user = await store.findUserByEmail(email);
    const good = await security.verifyPassword(password, user ? user.passwordHash : dummyHash);
    if (!user || !good) {
      if (user) await record('login_failed', { userId: user.id, email: email, ip: req.ip });
      else await record('login_failed', { email: email, ip: req.ip });
      return res.status(401).json({ ok: false, error: 'Incorrect email or password.' });
    }

    if (twoFactor.isOn(user)) {
      const challenge = {
        id: security.newId(),
        userId: user.id,
        email: user.email,
        purpose: 'app',
        codeHash: '',
        expiresAt: new Date(Date.now() + CODE_MINUTES * 60 * 1000).toISOString(),
        attempts: 0,
        remember: body.remember === true
      };
      await store.insertChallenge(challenge);
      await record('app_mfa_requested', { userId: user.id, email: email, ip: req.ip });
      return res.json({ ok: true, mfaRequired: true, method: 'app', challengeId: challenge.id });
    }

    if (mailLimited('mfa:' + email)) {
      return res.status(429).json({ ok: false, error: 'Too many codes sent. Try again in an hour.' });
    }

    const issued = await issueCode(user, 'login', { remember: body.remember === true });
    if (issued.sent.skipped) {
      await store.deleteChallenge(issued.challenge.id);
      await record('mfa_unavailable', { userId: user.id, email: email, ip: req.ip });
      await startSession(res, user, body.remember === true, req.ip);
      return res.json({
        ok: true,
        mfa: 'unavailable',
        user: { name: user.name, email: user.email }
      });
    }
    if (!issued.sent.ok) {
      await store.deleteChallenge(issued.challenge.id);
      await record('mfa_email_failed', { userId: user.id, email: email, ip: req.ip });
      return res.status(503).json({ ok: false, error: 'Could not send the sign-in code. Try again.' });
    }
    await record('mfa_sent', { userId: user.id, email: email, ip: req.ip, purpose: 'login' });
    const payload = { ok: true, mfaRequired: true, challengeId: issued.challenge.id };
    if (revealCodes) payload.devCode = issued.code;
    res.json(payload);
  }));

  app.post('/api/mfa/verify', wrap(async function (req, res) {
    if (limited('mfa-verify:' + req.ip)) {
      return res.status(429).json({ ok: false, error: 'Too many attempts. Try again in a minute.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const id = typeof body.challengeId === 'string' ? body.challengeId : '';
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const challenge = /^[a-f0-9]{32}$/.test(id) ? await store.findChallenge(id) : null;
    const generic = { ok: false, error: 'That code is incorrect or expired.' };
    if (!challenge || (challenge.purpose !== 'login' && challenge.purpose !== 'app')) return res.status(401).json(generic);
    if (new Date(challenge.expiresAt).getTime() <= Date.now() || challenge.attempts >= MAX_CODE_ATTEMPTS) {
      await store.deleteChallenge(challenge.id);
      return res.status(401).json(generic);
    }
    challenge.attempts += 1;
    const matches = challenge.purpose === 'app'
      ? await twoFactor.checkAppCode(store, challenge.userId, code)
      : /^[0-9]{6}$/.test(code) && security.hashesEqual(challenge.codeHash, security.hashCode(challenge.id, code));
    if (!matches) {
      await store.saveChallenge(challenge);
      await record('mfa_failed', { userId: challenge.userId, email: challenge.email, ip: req.ip });
      return res.status(401).json(generic);
    }
    const user = await store.findUserById(challenge.userId);
    await store.deleteChallenge(challenge.id);
    if (!user) return res.status(401).json(generic);
    await record('mfa_success', { userId: user.id, email: user.email, ip: req.ip });
    await startSession(res, user, challenge.remember, req.ip);
    res.json({ ok: true, user: { name: user.name, email: user.email } });
  }));

  app.post('/api/mfa/resend', wrap(async function (req, res) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const id = typeof body.challengeId === 'string' ? body.challengeId : '';
    const challenge = /^[a-f0-9]{32}$/.test(id) ? await store.findChallenge(id) : null;
    if (!challenge || challenge.purpose !== 'login') {
      return res.json({ ok: true });
    }
    if (mailLimited('mfa:' + challenge.email)) {
      return res.status(429).json({ ok: false, error: 'Too many codes sent. Try again in an hour.' });
    }
    const user = await store.findUserById(challenge.userId);
    if (!user) return res.json({ ok: true });
    const code = security.newCode();
    challenge.codeHash = security.hashCode(challenge.id, code);
    challenge.expiresAt = new Date(Date.now() + CODE_MINUTES * 60 * 1000).toISOString();
    challenge.attempts = 0;
    await record('code_hashed', { userId: user.id, email: user.email, purpose: 'login', algorithm: 'sha256' });
    const sent = await sendMail({
      to: user.email,
      subject: 'Your BudgetBuddy sign-in code',
      html: codeEmail(user.name, code, 'Use this code to finish signing in to BudgetBuddy.'),
      idempotencyKey: 'login-resend/' + challenge.id + '/' + challenge.codeHash.slice(0, 12)
    });
    if (sent.skipped) {
      return res.status(503).json({ ok: false, error: 'Email is not configured.' });
    }
    if (!sent.ok) {
      return res.status(503).json({ ok: false, error: 'Could not send the sign-in code. Try again.' });
    }
    await store.saveChallenge(challenge);
    await record('mfa_sent', { userId: user.id, email: user.email, ip: req.ip, purpose: 'login' });
    const payload = { ok: true };
    if (revealCodes) payload.devCode = code;
    res.json(payload);
  }));

  app.post('/api/password/forgot', wrap(async function (req, res) {
    if (limited('forgot:' + req.ip)) {
      return res.status(429).json({ ok: false, error: 'Too many attempts. Try again in a minute.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email = security.cleanEmail(body.email);
    const quiet = { ok: true, challengeId: security.newId() };
    if (!email) return res.json(quiet);
    const user = await store.findUserByEmail(email);
    if (!user || mailLimited('reset:' + email)) return res.json(quiet);
    const issued = await issueCode(user, 'reset', {});
    if (!issued.sent.ok) return res.json(quiet);
    await record('reset_sent', { userId: user.id, email: email, ip: req.ip });
    const payload = { ok: true, challengeId: issued.challenge.id };
    if (revealCodes) payload.devCode = issued.code;
    res.json(payload);
  }));

  app.post('/api/password/reset', wrap(async function (req, res) {
    if (limited('reset:' + req.ip)) {
      return res.status(429).json({ ok: false, error: 'Too many attempts. Try again in a minute.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const id = typeof body.challengeId === 'string' ? body.challengeId : '';
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const generic = { ok: false, error: 'That code is incorrect or expired.' };
    if (!security.validPassword(body.password)) {
      return res.status(400).json({ ok: false, error: 'Password must be 8 to 128 characters.' });
    }
    const challenge = /^[a-f0-9]{32}$/.test(id) ? await store.findChallenge(id) : null;
    if (!challenge || challenge.purpose !== 'reset') return res.status(401).json(generic);
    if (new Date(challenge.expiresAt).getTime() <= Date.now() || challenge.attempts >= MAX_CODE_ATTEMPTS) {
      await store.deleteChallenge(challenge.id);
      return res.status(401).json(generic);
    }
    challenge.attempts += 1;
    const matches = /^[0-9]{6}$/.test(code) && security.hashesEqual(challenge.codeHash, security.hashCode(challenge.id, code));
    if (!matches) {
      await store.saveChallenge(challenge);
      return res.status(401).json(generic);
    }
    const user = await store.findUserById(challenge.userId);
    await store.deleteChallenge(challenge.id);
    if (!user) return res.status(401).json(generic);
    const passwordHash = await security.hashPassword(body.password);
    user.passwordHash = passwordHash;
    await store.updateUserPassword(user.id, passwordHash);
    await record('password_hashed', { userId: user.id, email: user.email, ip: req.ip, algorithm: 'scrypt', reason: 'reset' });
    await record('password_reset', { userId: user.id, email: user.email, ip: req.ip });
    res.json({ ok: true });
  }));

  app.get('/api/me', requireAuth, function (req, res) {
    res.json({ ok: true, user: { name: req.user.name, email: req.user.email } });
  });

  app.patch('/api/me', requireAuth, wrap(async function (req, res) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const name = security.cleanName(body.name);
    if (!name) return res.status(400).json({ ok: false, error: 'Enter your full name.' });
    await store.updateUserName(req.user.id, name);
    await record('profile_updated', { userId: req.user.id, email: req.user.email, ip: req.ip });
    res.json({ ok: true, user: { name: name, email: req.user.email } });
  }));

  app.get('/api/activity', requireAuth, wrap(async function (req, res) {
    const rows = await store.listLogs(req.user.id);
    res.json({
      ok: true,
      events: rows.map(function (row) {
        return { time: row.time, event: row.event, ip: row.ip || '' };
      })
    });
  }));

  mountExport(app, { store: store, requireAuth: requireAuth, wrap: wrap, record: record });
  mountLedger(app, { store: store, requireAuth: requireAuth, wrap: wrap, record: record });
  mountDebts(app, { store: store, requireAuth: requireAuth, wrap: wrap, record: record });
  mountAdvice(app, { store: store, requireAuth: requireAuth, wrap: wrap, record: record });
  twoFactor.mountTwoFactor(app, { store: store, requireAuth: requireAuth, wrap: wrap, record: record });

  app.post('/api/logout', requireAuth, wrap(async function (req, res) {
    await store.deleteSession(req.tokenHash);
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    await record('logout', { userId: req.user.id, email: req.user.email, ip: req.ip });
    res.json({ ok: true });
  }));

  app.use('/api', function (req, res) {
    res.status(404).json({ ok: false, error: 'Not found.' });
  });

  app.get('/favicon.ico', function (req, res) {
    res.status(204).end();
  });

  app.use(express.static(path.join(__dirname, '..', 'frontend'), { index: 'index.html' }));

  // eslint-disable-next-line no-unused-vars
  app.use(function (err, req, res, next) {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ ok: false, error: 'Request body must be valid JSON.' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ ok: false, error: 'Request too large.' });
    }
    logLine('server_error', { message: err && err.message });
    res.status(500).json({ ok: false, error: 'Something went wrong.' });
  });

  return app;
}

module.exports = { createApp };
