'use strict';
/**
 * Money is always integer minor units (paise for INR). No floats, ever.
 * Rounding is half-up at each tax/discount boundary, matching how a
 * receipt prints: one documented rule, tested to the paise.
 */
const { badRequest } = require('./util');

function assertPaise(v, name = 'amount') {
  if (!Number.isInteger(v) || v < 0) throw badRequest(`${name} must be a non-negative integer (paise)`);
  return v;
}

function add(...amounts) {
  amounts.forEach((a) => assertPaise(a));
  return amounts.reduce((s, a) => s + a, 0);
}

function mul(amount, qty) {
  assertPaise(amount);
  if (!Number.isInteger(qty) || qty <= 0) throw badRequest('qty must be a positive integer');
  return amount * qty;
}

function percent(amount, pct, name = 'percent') {
  assertPaise(amount);
  if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100) {
    throw badRequest(`${name} must be between 0 and 100`);
  }
  return Math.round((amount * pct) / 100); // half-up
}

function splitBill(total, parts, name = 'parts') {
  assertPaise(total);
  if (!Number.isInteger(parts) || parts <= 0) throw badRequest(`${name} must be a positive integer`);
  const base = Math.floor(total / parts);
  const rem = total - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < rem ? 1 : 0));
}

const formatINR = (paise) => {
  assertPaise(paise);
  const rupees = Math.floor(paise / 100);
  const cents = String(paise % 100).padStart(2, '0');
  return `₹${rupees.toLocaleString('en-IN')}.${cents}`;
};

module.exports = { assertPaise, add, mul, percent, splitBill, formatINR };
