'use strict';
/**
 * Unified Order Management System (blueprint §6). One create path for
 * online, POS, QR, phone and waiter orders. All channels get the same
 * order record, four independent statuses, price snapshots, audit trail
 * and outbox events. Online payments are PENDING until a verified
 * webhook marks them PAID; cash/pay-at-counter confirm immediately.
 */
const { newId, nowIso, requireFields, badRequest, paginate } = require('../../util');
const money = require('../../money');
const { priceLine, priceCart } = require('../menu/pricing');
const { transition } = require('./state-machines');
const { emit, publishPending } = require('./events');
const { createMockGateway, handleWebhook } = require('./payments');

const ok = (body, status = 200) => ({ status, body });
const ORDER_CHANNELS = ['online', 'pos', 'qr', 'phone', 'waiter', 'marketplace'];
const FULFILMENT_TYPES = ['delivery', 'takeaway', 'dine_in'];

function createOrder({ store, auth, actor, body, channel, gateway = null }) {
  requireFields(body, ['branchId', 'items']);
  if (!ORDER_CHANNELS.includes(channel)) throw badRequest(`Unknown channel: ${channel}`);
  if (body.items.length === 0) throw badRequest('Order must have at least one item');
  const branch = auth.owned('branches', body.branchId, actor.tenantId, 'Branch');
  const fulfilmentType = body.fulfilmentType || 'delivery';
  if (!FULFILMENT_TYPES.includes(fulfilmentType)) throw badRequest('fulfilmentType must be delivery, takeaway or dine_in');

  // Re-price server-side from current menu state. Never trust client totals.
  const lines = body.items.map((entry) => {
    requireFields(entry, ['menuItemId']);
    const item = auth.owned('menuItems', entry.menuItemId, actor.tenantId, 'Menu item');
    if (!item.isAvailable) throw badRequest(`Item "${item.name}" is unavailable`);
    return priceLine(item, entry);
  });

  const isOnline = channel === 'online' || channel === 'marketplace' || channel === 'qr';
  const method = body.paymentMethod || (isOnline ? 'upi' : 'cash');
  const onlineMethods = ['upi', 'card', 'netbanking', 'wallet'];
  const summary = priceCart(lines, {
    discountPercent: body.discountPercent || 0,
    taxPercent: body.taxPercent ?? store.findById('tenants', actor.tenantId)?.taxConfig?.gstPercent ?? 5,
    deliveryFeePaise: fulfilmentType === 'delivery' ? (body.deliveryFeePaise ?? branch.deliveryFeePaise ?? 0) : 0,
    freeDeliveryAbovePaise: fulfilmentType === 'delivery' ? branch.freeDeliveryAbovePaise ?? null : null,
  });

  const order = store.insert('orders', {
    id: newId('order'), tenantId: actor.tenantId, branchId: branch.id,
    channel, fulfilmentType, customerId: body.customerId || null,
    tableId: body.tableId || null,
    status: 'CREATED', paymentStatus: onlineMethods.includes(method) ? 'PENDING' : 'PAID',
    kitchenStatus: 'QUEUED', deliveryStatus: fulfilmentType === 'delivery' ? 'UNASSIGNED' : null,
    paymentMethod: method, lines: summary.lines,
    subtotalPaise: summary.subtotalPaise, discountPaise: summary.discountPaise,
    taxPaise: summary.taxPaise, taxPercent: summary.taxPercent,
    deliveryFeePaise: summary.deliveryFeePaise, totalPaise: summary.totalPaise,
    notes: body.notes || '', rejectionReason: null,
    createdAt: nowIso(), updatedAt: nowIso(),
  });
  store.insert('orderEvents', {
    id: newId('oe'), orderId: order.id, tenantId: actor.tenantId, from: null, to: 'CREATED',
    machine: 'commercial', actorId: actor.user.id, reason: null, createdAt: nowIso(),
  });
  emit(store, actor.tenantId, 'order.created', { orderId: order.id, branchId: branch.id, totalPaise: order.totalPaise });

  // Payment intent for online methods (mock gateway unless overridden).
  const gw = gateway || createMockGateway('dev-webhook-secret');
  if (onlineMethods.includes(method)) {
    const intent = gw.createIntent({ amountPaise: order.totalPaise, currency: 'INR', orderId: order.id });
    store.insert('payments', {
      id: newId('pay'), tenantId: actor.tenantId, orderId: order.id,
      gateway: gw.name, gatewayIntentId: intent.intentId, method,
      amountPaise: order.totalPaise, currency: 'INR', status: 'PENDING', createdAt: nowIso(),
    });
  }
  store.save();
  publishPending(store);
  return order;
}

function moveOrder({ store, auth, actor, orderId, machine, next, reason = null }) {
  const order = auth.owned('orders', orderId, actor.tenantId, 'Order');
  const current = machine === 'commercial' ? order.status
    : machine === 'payment' ? order.paymentStatus
    : machine === 'kitchen' ? order.kitchenStatus
    : order.deliveryStatus;
  transition(machine, current, next);
  const field = { commercial: 'status', payment: 'paymentStatus', kitchen: 'kitchenStatus', delivery: 'deliveryStatus' }[machine];
  if (next === 'REJECTED' && reason) store.update('orders', order.id, { rejectionReason: reason });
  store.update('orders', order.id, { [field]: next, updatedAt: nowIso() });
  store.insert('orderEvents', {
    id: newId('oe'), orderId: order.id, tenantId: actor.tenantId, from: current, to: next,
    machine, actorId: actor.user.id, reason, createdAt: nowIso(),
  });
  emit(store, actor.tenantId, `order.${next.toLowerCase()}`, { orderId: order.id, machine });
  store.save();
  publishPending(store);
  return store.findById('orders', order.id);
}

function registerOrderRoutes(router, { store, auth, config }) {
  const gateway = store._gateway || createMockGateway(config.webhookSecret);

  router.post('/api/v1/orders', (req, ctx) => {
    const actor = auth.requireTenant(req);
    if (actor.isSuperAdmin) return { status: 403, body: { error: { code: 'FORBIDDEN', message: 'Super Admin cannot place orders' } } };
    const order = createOrder({ store, auth, actor, body: ctx.body, channel: 'online', gateway });
    return ok({ order }, 201);
  });

  router.get('/api/v1/orders', (req) => {
    const actor = auth.requireTenant(req);
    let orders = store.filter('orders', (o) => o.tenantId === actor.tenantId);
    if (req.query.status) orders = orders.filter((o) => o.status === req.query.status);
    if (req.query.branchId) orders = orders.filter((o) => o.branchId === req.query.branchId);
    return ok(paginate(orders, req.query));
  });

  router.get('/api/v1/orders/:id', (req, ctx) => {
    const actor = auth.requireTenant(req);
    return ok({ order: auth.owned('orders', ctx.params.id, actor.tenantId, 'Order') });
  });

  const transitionRoute = (action, machine, next, permission, extra = {}) => (req, ctx) => {
    const actor = auth.requirePermission(req, permission);
    const order = moveOrder({ store, auth, actor, orderId: ctx.params.id, machine, next, reason: ctx.body?.reason });
    if (extra.after) extra.after(store, order);
    return ok({ order });
  };

  router.post('/api/v1/orders/:id/accept', transitionRoute('accept', 'commercial', 'CONFIRMED', 'order.write'));
  router.post('/api/v1/orders/:id/reject', transitionRoute('reject', 'commercial', 'REJECTED', 'order.write'));
  router.post('/api/v1/orders/:id/start-prep', transitionRoute('start-prep', 'commercial', 'PREPARING', 'order.write'));
  router.post('/api/v1/orders/:id/ready', transitionRoute('ready', 'commercial', 'READY', 'order.write'));
  router.post('/api/v1/orders/:id/complete', transitionRoute('complete', 'commercial', 'COMPLETED', 'order.write'));
  router.post('/api/v1/orders/:id/cancel', transitionRoute('cancel', 'commercial', 'CANCELLED', 'order.write'));
  router.post('/api/v1/orders/:id/dispatch', transitionRoute('dispatch', 'commercial', 'DISPATCHED', 'order.write'));
  router.post('/api/v1/orders/:id/kitchen/start', transitionRoute('kitchen-start', 'kitchen', 'PREPARING', 'kitchen.write'));
  router.post('/api/v1/orders/:id/kitchen/ready', transitionRoute('kitchen-ready', 'kitchen', 'READY', 'kitchen.write'));
  router.post('/api/v1/orders/:id/kitchen/serve', transitionRoute('kitchen-serve', 'kitchen', 'SERVED', 'kitchen.write'));
  router.post('/api/v1/orders/:id/delivery/assign', transitionRoute('delivery-assign', 'delivery', 'ASSIGNED', 'delivery.write'));
  router.post('/api/v1/orders/:id/delivery/pickup', transitionRoute('delivery-pickup', 'delivery', 'PICKED_UP', 'delivery.write'));
  router.post('/api/v1/orders/:id/delivery/deliver', transitionRoute('delivery-deliver', 'delivery', 'DELIVERED', 'delivery.write'));

  router.post('/api/v1/payments/webhook', (req, ctx) => {
    const signature = req.headers['x-signature'] || '';
    const result = handleWebhook({ store, gateway, config }, ctx.rawBody, signature, req);
    return ok(result);
  });

  router.post('/api/v1/payments/:id/refund', (req, ctx) => {
    const actor = auth.requirePermission(req, 'finance.write');
    const payment = auth.owned('payments', ctx.params.id, actor.tenantId, 'Payment');
    if (payment.status !== 'PAID') throw badRequest('Only PAID payments can be refunded');
    const amountPaise = money.assertPaise(ctx.body?.amountPaise ?? payment.amountPaise, 'amountPaise');
    if (amountPaise > payment.amountPaise) throw badRequest('Refund exceeds payment amount');
    store.update('payments', payment.id, { status: 'REFUND_PENDING' });
    store.insert('transactions', {
      id: newId('txn'), tenantId: payment.tenantId, orderId: payment.orderId,
      paymentId: payment.id, kind: 'refund', amountPaise, method: payment.method,
      status: 'pending', createdAt: nowIso(),
    });
    store.save();
    return ok({ payment: store.findById('payments', payment.id) }, 202);
  });
}

module.exports = { registerOrderRoutes, createOrder, moveOrder, ORDER_CHANNELS, FULFILMENT_TYPES };
