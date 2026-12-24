'use strict';
const crypto = require('node:crypto');

const newId = (prefix) => `${prefix}_${crypto.randomUUID()}`;

function nowIso() { return new Date().toISOString(); }

function fail(status, code, message, details) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  if (details !== undefined) err.details = details;
  return err;
}
const badRequest = (message, details) => fail(400, 'BAD_REQUEST', message, details);
const unauthorized = (message = 'Authentication required') => fail(401, 'UNAUTHORIZED', message);
const forbidden = (message = 'Forbidden') => fail(403, 'FORBIDDEN', message);
const notFound = (what = 'Resource') => fail(404, 'NOT_FOUND', `${what} not found`);
const conflict = (message, details) => fail(409, 'CONFLICT', message, details);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function requireFields(body, fields) {
  if (!isObject(body)) throw badRequest('Request body must be a JSON object');
  for (const f of fields) {
    if (body[f] === undefined || body[f] === null || body[f] === '') {
      throw badRequest(`Missing required field: ${f}`);
    }
  }
}

function paginate(items, query) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const perPage = Math.min(100, Math.max(1, parseInt(query.perPage, 10) || 20));
  const start = (page - 1) * perPage;
  return {
    items: items.slice(start, start + perPage),
    pagination: { page, perPage, total: items.length, totalPages: Math.ceil(items.length / perPage) || 1 },
  };
}

module.exports = { newId, nowIso, fail, badRequest, unauthorized, forbidden, notFound, conflict, isObject, requireFields, paginate };
