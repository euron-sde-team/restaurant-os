'use strict';
/**
 * Business module: inventory, procurement, delivery and workforce.
 * plus the finance hooks. Order acceptance triggers recipe deduction;
 * order completion posts revenue to the finance ledger. Both hooks are
 * idempotent, so a retry can never double-post.
 */
const { newId, nowIso, badRequest } = require('../../util');
const { registerInventoryRoutes, deductForOrder } = require('./inventory');
const { registerProcurementRoutes } = require('./procurement');
const { registerDeliveryRoutes } = require('./delivery');

function registerBusinessRoutes(router, { store, auth, config }) {
  registerInventoryRoutes(router, { store, auth });
  registerProcurementRoutes(router, { store, auth });
  registerDeliveryRoutes(router, { store, auth });

  // Hook: accepted orders consume stock once. Registered as an event
  // subscriber over the outbox. publishPending() is invoked after every
  // state change, so deduction happens as part of the accept flow.
  router.post('/api/v1/internal/inventory/on-order-accepted', (req, ctx) => {
    const actor = auth.requireTenant(req);
    const order = auth.owned('orders', ctx.body.orderId, actor.tenantId, 'Order');
    if (order.status !== 'CONFIRMED') throw badRequest(`Order is ${order.status}, not CONFIRMED`);
    return { status: 200, body: deductForOrder({ store, order }) };
  });

  router.post('/api/v1/internal/finance/on-order-completed', (req, ctx) => {
    const actor = auth.requireTenant(req);
    const order = auth.owned('orders', ctx.body.orderId, actor.tenantId, 'Order');
    if (order.status !== 'COMPLETED') throw badRequest(`Order is ${order.status}, not COMPLETED`);
    if (store.find('idempotencyKeys', (k) => k.key === `ledger:${order.id}`)) {
      return { status: 200, body: { alreadyPosted: true } };
    }
    store.insert('idempotencyKeys', { id: newId('idem'), key: `ledger:${order.id}`, createdAt: nowIso() });
    store.insert('ledgerEntries', {
      id: newId('ledger'), tenantId: actor.tenantId, orderId: order.id,
      account: 'REVENUE', kind: 'order_completed', amountPaise: order.totalPaise,
      taxPaise: order.taxPaise, createdAt: nowIso(),
    });
    store.save();
    return { status: 200, body: { posted: true, amountPaise: order.totalPaise } };
  });
}

module.exports = { registerBusinessRoutes };
