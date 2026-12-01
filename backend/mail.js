'use strict';

/*
 * Sends mail through the Resend HTTP API.
 * https://resend.com/docs/api-reference/emails/send-email
 * The API key stays on the server. With no key, sendMail reports skipped
 * and the caller decides what the visitor may do.
 */

async function sendMail(message) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM || 'BudgetBuddy <onboarding@resend.dev>';
  if (!key) return { ok: false, skipped: true };

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json',
      'Idempotency-Key': message.idempotencyKey
    },
    body: JSON.stringify({
      from: from,
      to: [message.to],
      subject: message.subject,
      html: message.html
    })
  });

  const body = await response.json().catch(function () { return {}; });
  if (!response.ok) {
    const reason = body && (body.message || body.name) ? (body.message || body.name) : 'Email was not accepted.';
    return { ok: false, error: reason };
  }
  return { ok: true, id: body.id };
}

module.exports = { sendMail };
