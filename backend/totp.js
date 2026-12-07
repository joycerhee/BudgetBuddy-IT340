'use strict';

/*
 * Time-based one-time passwords (TOTP, RFC 6238) for multi-factor authentication.
 * Works with Google Authenticator, Microsoft Authenticator, Authy, etc.
 * Built only on Node's crypto module, so no extra library is needed.
 */

const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const DIGITS = 6;

function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(str) {
  const clean = String(str).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (let i = 0; i < clean.length; i++) {
    value = (value << 5) | ALPHABET.indexOf(clean[i]);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

// A new random 160-bit secret, as base32 text the user types into their authenticator app.
function generateSecret() {
  return base32Encode(crypto.randomBytes(20));
}

// The 6-digit code for one 30-second time step (HOTP, RFC 4226).
function codeForStep(secretB32, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = crypto.createHmac('sha1', base32Decode(secretB32)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 15;
  const number = ((hmac[offset] & 127) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return String(number % 10 ** DIGITS).padStart(DIGITS, '0');
}

function currentStep(nowMs) {
  return Math.floor((nowMs === undefined ? Date.now() : nowMs) / 1000 / STEP_SECONDS);
}

/*
 * Checks a code against the current step and one step either side (allows ~30s of clock drift).
 * Returns the step that matched, or null. A code from a step at or before lastUsedStep is
 * rejected so the same code can't be used twice.
 */
function verify(secretB32, code, lastUsedStep, nowMs) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const now = currentStep(nowMs);
  for (let step = now - 1; step <= now + 1; step++) {
    if (typeof lastUsedStep === 'number' && step <= lastUsedStep) continue;
    const expected = Buffer.from(codeForStep(secretB32, step));
    if (crypto.timingSafeEqual(expected, Buffer.from(code))) return step;
  }
  return null;
}

// The otpauth:// link authenticator apps understand (used for the setup key / QR code).
function otpauthUrl(accountName, secretB32, issuer) {
  const label = encodeURIComponent(issuer + ':' + accountName);
  return 'otpauth://totp/' + label + '?secret=' + secretB32 + '&issuer=' + encodeURIComponent(issuer) +
    '&algorithm=SHA1&digits=' + DIGITS + '&period=' + STEP_SECONDS;
}

module.exports = { generateSecret, codeForStep, currentStep, verify, otpauthUrl, base32Encode, base32Decode };
