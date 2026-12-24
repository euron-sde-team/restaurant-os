'use strict';
/**
 * Event outbox (blueprint §17). State changes write an outbox row in the
 * same store mutation; delivery happens via publishPending() (a worker
 * would do this in production; here it's synchronous and testable).
 * Clients recover by refetching state, never by trusting one socket msg.
 */
const { newId, nowIso } = require('../../util');

function emit(store, tenantId, type, payload = {}) {
  return store.insert('events', {
    id: newId('evt'), tenantId, type, payload, published: false, attempts: 0,
    createdAt: nowIso(),
  });
}

function publishPending(store, handler) {
  const pending = store.filter('events', (e) => !e.published);
  for (const event of pending) {
    try {
      if (handler) handler(event);
      store.update('events', event.id, { published: true, publishedAt: nowIso() });
    } catch (err) {
      store.update('events', event.id, { attempts: (event.attempts || 0) + 1, lastError: err.message });
    }
  }
  store.save();
  return pending.length;
}

module.exports = { emit, publishPending };
