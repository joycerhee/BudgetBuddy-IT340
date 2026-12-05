'use strict';

/*
 * Optional authenticator-app sign-in (TOTP).
 * A person turns it on in Settings. After that, login asks for the 6-digit
 * code from their phone app instead of emailing a code. People who never
 * turn it on keep the email code from app.js.
 *
 * Stored on the user as totp = { enabled, secret, pendingSecret, lastStep }.
 * lastStep is the 30-second window of the last accepted code, so the same
 * code cannot be used twice. The secret is never logged or sent back after
 * setup.
 */

const security = require('./security');
const totp = require('./totp');

const ISSUER = 'BudgetBuddy';

function cleanCode(value) {
  return typeof value === 'string' ? value.replace(/\s/g, '') : '';
}

function isOn(user) {
  return !!(user && user.totp && user.totp.enabled && user.totp.secret);
}

/* Checks a login code against the user's app and remembers the step it used. */
async function checkAppCode(store, userId, code) {
  const user = await store.findUserById(userId);
  if (!isOn(user)) return false;
  const step = totp.verify(user.totp.secret, cleanCode(code), user.totp.lastStep);
  if (step === null) return false;
  await store.updateUserTotp(user.id, Object.assign({}, user.totp, { lastStep: step }));
  return true;
}

function mountTwoFactor(app, ctx) {
  const store = ctx.store;
  const requireAuth = ctx.requireAuth;
  const wrap = ctx.wrap;
  const record = ctx.record;
  const limited = security.makeLimiter(10, 60 * 1000);

  function who(req) {
    return { userId: req.user.id, email: req.user.email, ip: req.ip };
  }

  app.get('/api/mfa/app', requireAuth, function (req, res) {
    res.json({ ok: true, enabled: isOn(req.user) });
  });

  /* Step 1: make a secret. It only counts once the person proves their app has it. */
  app.post('/api/mfa/app/setup', requireAuth, wrap(async function (req, res) {
    if (isOn(req.user)) {
      return res.status(400).json({ ok: false, error: 'The authenticator app is already on.' });
    }
    const secret = totp.generateSecret();
    await store.updateUserTotp(req.user.id, { enabled: false, pendingSecret: secret });
    await record('app_mfa_setup_started', who(req));
    res.json({ ok: true, secret: secret, otpauthUrl: totp.otpauthUrl(req.user.email, secret, ISSUER) });
  }));

  /* Step 2: the code from the app must match before it is switched on. */
  app.post('/api/mfa/app/enable', requireAuth, wrap(async function (req, res) {
    if (limited('app-mfa:' + req.ip)) {
      return res.status(429).json({ ok: false, error: 'Too many attempts. Try again in a minute.' });
    }
    const pending = req.user.totp && req.user.totp.pendingSecret;
    if (!pending) return res.status(400).json({ ok: false, error: 'Start the setup first.' });
    const step = totp.verify(pending, cleanCode(req.body && req.body.code), null);
    if (step === null) {
      await record('app_mfa_enable_failed', who(req));
      return res.status(400).json({ ok: false, error: 'That code is not right. Check that the time on your phone is correct and try again.' });
    }
    await store.updateUserTotp(req.user.id, {
      enabled: true,
      secret: pending,
      lastStep: step,
      enabledAt: new Date().toISOString()
    });
    await record('app_mfa_enabled', who(req));
    res.json({ ok: true });
  }));

  /* Turning it off needs the password and a current code. */
  app.post('/api/mfa/app/disable', requireAuth, wrap(async function (req, res) {
    if (limited('app-mfa:' + req.ip)) {
      return res.status(429).json({ ok: false, error: 'Too many attempts. Try again in a minute.' });
    }
    if (!isOn(req.user)) return res.status(400).json({ ok: false, error: 'The authenticator app is not on.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const password = typeof body.password === 'string' && body.password.length <= 128 ? body.password : '';
    const passwordOk = password !== '' && await security.verifyPassword(password, req.user.passwordHash);
    const step = totp.verify(req.user.totp.secret, cleanCode(body.code), req.user.totp.lastStep);
    if (!passwordOk || step === null) {
      await record('app_mfa_disable_failed', who(req));
      return res.status(400).json({ ok: false, error: 'Your password or code is not right.' });
    }
    await store.updateUserTotp(req.user.id, null);
    await record('app_mfa_disabled', who(req));
    res.json({ ok: true });
  }));
}

module.exports = { mountTwoFactor, checkAppCode, isOn };
