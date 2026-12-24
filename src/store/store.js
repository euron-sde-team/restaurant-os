'use strict';
/**
 * JsonStore: single-file JSON persistence with atomic writes.
 *
 * The domain code talks to this interface only, never to the filesystem
 * directly. It is the seam where Postgres (with tenant_id + RLS) drops in
 * later without touching module logic. In-memory mode (no file) is used
 * by the test suite.
 */
const fs = require('node:fs');
const path = require('node:path');
const { nowIso } = require('../util');

const COLLECTIONS = [
  'tenants', 'plans', 'subscriptions', 'users', 'memberships', 'branches',
  'categories', 'menuItems', 'orders', 'orderEvents', 'payments',
  'transactions', 'kitchenTickets', 'ingredients', 'stockMovements',
  'recipes', 'suppliers', 'purchaseOrders', 'drivers', 'assignments',
  'tables', 'reservations', 'shifts', 'expenses', 'ledgerEntries',
  'auditLogs', 'events', 'coupons', 'loyaltyAccounts', 'reviews',
  'customers', 'sessions', 'idempotencyKeys', 'settings', 'featureFlags',
  'integrations',
];

function emptyDb() {
  const db = {};
  for (const c of COLLECTIONS) db[c] = [];
  db.meta = { createdAt: nowIso(), version: 1 };
  return db;
}

class JsonStore {
  constructor(filePath = null) {
    this.file = filePath;
    this.db = emptyDb();
    if (filePath && fs.existsSync(filePath)) {
      this.db = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      for (const c of COLLECTIONS) if (!Array.isArray(this.db[c])) this.db[c] = [];
    }
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.db, null, 2));
    fs.renameSync(tmp, this.file); // atomic replace
  }

  all(coll) { return this.db[coll]; }

  find(coll, pred) { return this.db[coll].find(pred); }

  findById(coll, id) { return this.db[coll].find((r) => r.id === id); }

  filter(coll, pred) { return this.db[coll].filter(pred); }

  insert(coll, record) {
    this.db[coll].push(record);
    return record;
  }

  update(coll, id, patch) {
    const rec = this.findById(coll, id);
    if (!rec) return null;
    Object.assign(rec, patch);
    return rec;
  }

  remove(coll, id) {
    const before = this.db[coll].length;
    this.db[coll] = this.db[coll].filter((r) => r.id !== id);
    return this.db[coll].length !== before;
  }

  /** Run fn, persist once. Throws roll nothing back in-memory mode by design.
   *  domain modules validate before mutating so a throw means no writes. */
  transaction(fn) {
    const result = fn(this);
    this.save();
    return result;
  }

  reset() {
    this.db = emptyDb();
    if (this.file && fs.existsSync(this.file)) fs.unlinkSync(this.file);
  }
}

module.exports = { JsonStore, COLLECTIONS, emptyDb };
