'use strict';

/*
 * Shared checks for BudgetBuddy.
 * Passwords use Node's built-in scrypt. One-time email codes use SHA-256.
 * Nothing here logs a password, a code, or a hash.
 */

const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}

function cleanName(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ');
  return name.length >= 1 && name.length <= 100 ? name : null;
}

function validPassword(value) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128;
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return 'scrypt$' + salt.toString('hex') + '$' + key.toString('hex');
}

async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const expected = Buffer.from(parts[2], 'hex');
  if (expected.length === 0) return false;
  const actual = await scrypt(password, Buffer.from(parts[1], 'hex'), expected.length);
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function hashCode(challengeId, code) {
  return sha256(String(challengeId) + ':' + String(code));
}

function hashesEqual(a, b) {
  const left = Buffer.from(String(a), 'hex');
  const right = Buffer.from(String(b), 'hex');
  if (left.length === 0 || left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function newId() {
  return crypto.randomBytes(16).toString('hex');
}

function newCode() {
  return crypto.randomInt(0, 1000000).toString().padStart(6, '0');
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}

/* Refuse a state-changing request from another site.
 * A missing Sec-Fetch-Site header is allowed only when Origin is present
 * and is not the string "null". Requests with no fetch metadata at all
 * (older tools) still need an Origin. */
function rejectCrossSite(req, res, next) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
  const site = req.get('Sec-Fetch-Site');
  if (site) {
    if (site !== 'same-origin' && site !== 'none') {
      return res.status(403).json({ ok: false, error: 'Cross-site request blocked.' });
    }
    return next();
  }
  const origin = req.get('Origin');
  if (!origin || origin === 'null') {
    return res.status(403).json({ ok: false, error: 'Cross-site request blocked.' });
  }
  next();
}

function makeLimiter(max, windowMs) {
  const buckets = new Map();
  const timer = setInterval(function () {
    const now = Date.now();
    buckets.forEach(function (entry, key) {
      if (entry.resetAt < now) buckets.delete(key);
    });
  }, windowMs);
  timer.unref();
  return function limited(key) {
    const now = Date.now();
    let entry = buckets.get(key);
    if (!entry || entry.resetAt < now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }
    entry.count += 1;
    return entry.count > max;
  };
}

module.exports = {
  cleanEmail,
  cleanName,
  validPassword,
  hashPassword,
  verifyPassword,
  sha256,
  hashCode,
  hashesEqual,
  newId,
  newCode,
  escapeHtml,
  rejectCrossSite,
  makeLimiter
};
