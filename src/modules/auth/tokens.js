'use strict';
/**
 * Stateless session tokens: base64url(JSON payload).base64url(HMAC-SHA256).
 * No JWT library needed. Payload carries the verified tenant context so
 * handlers never trust a client-supplied tenant_id without this check.
 */
const crypto = require('node:crypto');
const { unauthorized } = require('../../util');

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

const b64url = (buf) => Buffer.from(buf).toString('base64url');

function signToken(payload, secret) {
  const body = { ...payload, iat: Date.now(), exp: Date.now() + TOKEN_TTL_MS };
  const encoded = b64url(JSON.stringify(body));
  const signature = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

function verifyToken(token, secret) {
  if (typeof token !== 'string' || !token.includes('.')) throw unauthorized('Invalid token');
  const [encoded, signature] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw unauthorized('Invalid token');
  let payload;
  try { payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')); } catch {
    throw unauthorized('Invalid token');
  }
  if (!payload || typeof payload.exp !== 'number' || Date.now() > payload.exp) {
    throw unauthorized('Token expired');
  }
  return payload;
}

module.exports = { signToken, verifyToken, TOKEN_TTL_MS };
