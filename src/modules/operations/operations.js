'use strict';
/**
 * Operations module: POS billing (shifts, split/partial payments),
 * Kitchen Display System (station routing, ticket lifecycle), tables,
 * reservations and QR codes.
 *
 * POS orders go through the SAME createOrder() as online orders (M4).
 * no separate billing logic. Splits are recorded as transactions against
 * the order; partial payments accumulate until fully paid.
 */
const crypto = require('node:crypto');
const { newId, nowIso, requireFields, badRequest, notFound, paginate, conflict } = require('../../util');
const money = require('../../money');
const { createOrder, moveOrder } = require('../orders/orders');
const { emit, publishPending } = require('../orders/events');
const { createMockGateway } = require('../orders/payments');

const ok = (body, status = 200) => ({ status, body });

// Walk the commercial machine forward step by step toward `target`.
// Kitchen progress drives the commercial lifecycle: creating tickets means
// the kitchen has accepted the order, and every station being ready means
// the order is ready, whether or not accept/start-prep were called first.
const COMMERCIAL_STEPS = { CREATED: 'CONFIRMED', CONFIRMED: 'PREPARING', PREPARING: 'READY' };
function advanceCommercial(store, auth, actor, order, target) {
  let current = order;
  while (current.status !== target) {
    const next = COMMERCIAL_STEPS[current.status];
    if (!next) return current; // already at or past target, or terminal
    current = moveOrder({ store, auth, actor, orderId: current.id, machine: 'commercial', next });
  }
  return current;
}

function registerOperationsRoutes(router, { store, auth, config }) {
  const gateway = store._gateway || createMockGateway(config.webhookSecret);

  // ---- POS shifts -------------------------------------------------------
  router.post('/api/v1/pos/shifts/open', (req, ctx) => {
    const actor = auth.requirePermission(req, 'pos.write');
    requireFields(ctx.body, ['branchId']);
    auth.owned('branches', ctx.body.branchId, actor.tenantId, 'Branch');
    const openShift = store.find('shifts', (s) => s.tenantId === actor.tenantId && s.branchId === ctx.body.branchId && s.cashierId === actor.user.id && s.status === 'open');
    if (openShift) throw conflict('You already have an open shift at this branch');
    const shift = store.insert('shifts', {
      id: newId('shift'), tenantId: actor.tenantId, branchId: ctx.body.branchId,
      cashierId: actor.user.id, openingCashPaise: money.assertPaise(ctx.body.openingCashPaise ?? 0, 'openingCashPaise'),
      closingCashPaise: null, status: 'open', openedAt: nowIso(), closedAt: null,
    });
    store.save();
    return ok({ shift }, 201);
  });

  router.post('/api/v1/pos/shifts/:id/close', (req, ctx) => {
    const actor = auth.requirePermission(req, 'pos.write');
    const shift = auth.owned('shifts', ctx.params.id, actor.tenantId, 'Shift');
    if (shift.status !== 'open') throw badRequest('Shift is not open');
    const cashPaid = store.filter('transactions', (t) => t.tenantId === actor.tenantId && t.method === 'cash' && t.status === 'completed')
      .filter((t) => t.createdAt >= shift.openedAt);
    const expectedClosing = shift.openingCashPaise + cashPaid.reduce((s, t) => s + t.amountPaise, 0);
    const closingCashPaise = money.assertPaise(ctx.body?.closingCashPaise ?? expectedClosing, 'closingCashPaise');
    store.update('shifts', shift.id, { closingCashPaise, expectedClosingPaise: expectedClosing, status: 'closed', closedAt: nowIso() });
    store.save();
    return ok({ shift: store.findById('shifts', shift.id) });
  });

  router.get('/api/v1/pos/shifts', (req) => {
    const actor = auth.requireTenant(req);
    return ok(paginate(store.filter('shifts', (s) => s.tenantId === actor.tenantId), req.query));
  });

  // ---- POS orders -------------------------------------------------------
  router.post('/api/v1/pos/orders', (req, ctx) => {
    const actor = auth.requirePermission(req, 'pos.write');
    const order = createOrder({ store, auth, actor, body: ctx.body, channel: 'pos', gateway });
    return ok({ order }, 201);
  });

  router.post('/api/v1/pos/orders/:id/bill', (req, ctx) => {
    const actor = auth.requirePermission(req, 'pos.write');
    const order = auth.owned('orders', ctx.params.id, actor.tenantId, 'Order');
    // GST invoice is a snapshot of the order's frozen prices.
    const invoice = {
      invoiceId: `INV-${order.id.slice(-8).toUpperCase()}`,
      orderId: order.id, tenantId: order.tenantId, branchId: order.branchId,
      issuedAt: nowIso(), lines: order.lines,
      subtotalPaise: order.subtotalPaise, discountPaise: order.discountPaise,
      taxPercent: order.taxPercent, taxPaise: order.taxPaise,
      deliveryFeePaise: order.deliveryFeePaise, totalPaise: order.totalPaise,
    };
    store.save();
    return ok({ invoice });
  });

  router.post('/api/v1/pos/orders/:id/payments', (req, ctx) => {
    const actor = auth.requirePermission(req, 'pos.write');
    requireFields(ctx.body, ['method', 'amountPaise']);
    const order = auth.owned('orders', ctx.params.id, actor.tenantId, 'Order');
    const amount = money.assertPaise(ctx.body.amountPaise);
    const paid = store.filter('transactions', (t) => t.orderId === order.id && t.status === 'completed')
      .reduce((s, t) => s + t.amountPaise, 0);
    if (paid + amount > order.totalPaise) throw badRequest('Payment exceeds outstanding balance');
    store.insert('transactions', {
      id: newId('txn'), tenantId: actor.tenantId, orderId: order.id, paymentId: null,
      kind: 'payment', amountPaise: amount, method: ctx.body.method,
      status: 'completed', createdAt: nowIso(),
    });
    const newPaid = paid + amount;
    if (newPaid >= order.totalPaise && order.paymentStatus !== 'PAID') {
      store.update('orders', order.id, { paymentStatus: 'PAID' });
      emit(store, actor.tenantId, 'payment.completed', { orderId: order.id, totalPaise: order.totalPaise });
    }
    store.save();
    publishPending(store);
    return ok({ paidPaise: newPaid, outstandingPaise: order.totalPaise - newPaid, order: store.findById('orders', order.id) });
  });

  router.post('/api/v1/pos/orders/:id/split', (req, ctx) => {
    const actor = auth.requirePermission(req, 'pos.write');
    requireFields(ctx.body, ['parts']);
    const order = auth.owned('orders', ctx.params.id, actor.tenantId, 'Order');
    const parts = money.splitBill(order.totalPaise, ctx.body.parts);
    return ok({ orderId: order.id, parts, note: 'Collect each part via POST /payments; partial payments accumulate.' });
  });

  // ---- KDS ---------------------------------------------------------------
  router.get('/api/v1/kitchen/tickets', (req) => {
    const actor = auth.requireTenant(req);
    let tickets = store.filter('kitchenTickets', (t) => t.tenantId === actor.tenantId);
    if (req.query.station) tickets = tickets.filter((t) => t.station === req.query.station);
    if (req.query.status) tickets = tickets.filter((t) => t.status === req.query.status);
    return ok(paginate(tickets, req.query));
  });

  router.post('/api/v1/kitchen/tickets/from-order/:orderId', (req, ctx) => {
    const actor = auth.requirePermission(req, 'kitchen.write');
    const order = auth.owned('orders', ctx.params.orderId, actor.tenantId, 'Order');
    if (order.kitchenStatus === 'QUEUED') {
      moveOrder({ store, auth, actor, orderId: order.id, machine: 'kitchen', next: 'PREPARING' });
    }
    // Creating kitchen tickets means the kitchen has accepted the order:
    // bring the commercial machine up to PREPARING from CREATED/CONFIRMED
    // so the order can later reach READY and COMPLETED.
    advanceCommercial(store, auth, actor, order, 'PREPARING');
    // Route each line to its station: one ticket per station, item-level.
    const byStation = {};
    for (const line of order.lines) {
      const item = store.findById('menuItems', line.menuItemId);
      const station = item?.station || 'main';
      (byStation[station] ||= []).push(line);
    }
    const tickets = Object.entries(byStation).map(([station, lines]) => store.insert('kitchenTickets', {
      id: newId('ticket'), tenantId: actor.tenantId, orderId: order.id,
      station, status: 'PREPARING', lines, createdAt: nowIso(),
    }));
    store.save();
    return ok({ tickets }, 201);
  });

  router.post('/api/v1/kitchen/tickets/:id/ready', (req, ctx) => {
    const actor = auth.requirePermission(req, 'kitchen.write');
    const ticket = auth.owned('kitchenTickets', ctx.params.id, actor.tenantId, 'Kitchen ticket');
    if (ticket.status !== 'PREPARING') throw badRequest(`Ticket is ${ticket.status}, not PREPARING`);
    store.update('kitchenTickets', ticket.id, { status: 'READY', readyAt: nowIso() });
    // When every station ticket for the order is ready, the order is ready,
    // from whatever commercial state it is in (CREATED, CONFIRMED or PREPARING).
    const siblings = store.filter('kitchenTickets', (t) => t.orderId === ticket.orderId);
    if (siblings.length && siblings.every((t) => t.status === 'READY')) {
      const order = store.findById('orders', ticket.orderId);
      if (order && ['CREATED', 'CONFIRMED', 'PREPARING'].includes(order.status)) {
        advanceCommercial(store, auth, actor, order, 'READY');
      }
    }
    store.save();
    return ok({ ticket: store.findById('kitchenTickets', ticket.id) });
  });

  router.get('/api/v1/kitchen/performance', (req) => {
    const actor = auth.requireTenant(req);
    const tickets = store.filter('kitchenTickets', (t) => t.tenantId === actor.tenantId && t.readyAt);
    const byStation = {};
    for (const t of tickets) {
      const elapsedMs = Date.parse(t.readyAt) - Date.parse(t.createdAt);
      (byStation[t.station] ||= []).push(elapsedMs);
    }
    const summary = Object.fromEntries(Object.entries(byStation).map(([station, times]) => [
      station, { tickets: times.length, avgPrepSeconds: Math.round(times.reduce((a, b) => a + b, 0) / times.length / 1000) },
    ]));
    return ok({ byStation: summary });
  });

  // ---- Tables / reservations / QR ---------------------------------------
  router.post('/api/v1/tables', (req, ctx) => {
    const actor = auth.requirePermission(req, 'tables.write');
    requireFields(ctx.body, ['branchId', 'label']);
    auth.owned('branches', ctx.body.branchId, actor.tenantId, 'Branch');
    const table = store.insert('tables', {
      id: newId('table'), tenantId: actor.tenantId, branchId: ctx.body.branchId,
      label: ctx.body.label, seats: ctx.body.seats ?? 2, status: 'available',
      qrSecret: crypto.randomBytes(16).toString('hex'), createdAt: nowIso(),
    });
    store.save();
    return ok({ table, qrCode: `${table.id}.${table.qrSecret}` }, 201);
  });

  router.get('/api/v1/tables', (req) => {
    const actor = auth.requireTenant(req);
    let tables = store.filter('tables', (t) => t.tenantId === actor.tenantId);
    if (req.query.branchId) tables = tables.filter((t) => t.branchId === req.query.branchId);
    return ok(paginate(tables, req.query));
  });

  router.post('/api/v1/tables/:id/reserve', (req, ctx) => {
    const actor = auth.requireTenant(req);
    const table = auth.owned('tables', ctx.params.id, actor.tenantId, 'Table');
    requireFields(ctx.body, ['date', 'time', 'partySize']);
    if (store.find('reservations', (r) => r.tableId === table.id && r.date === ctx.body.date && r.time === ctx.body.time && r.status === 'confirmed')) {
      throw conflict('Table already reserved at that time');
    }
    const reservation = store.insert('reservations', {
      id: newId('reservation'), tenantId: actor.tenantId, branchId: table.branchId,
      tableId: table.id, customerName: ctx.body.customerName || 'Walk-in',
      customerPhone: ctx.body.customerPhone || null, date: ctx.body.date, time: ctx.body.time,
      partySize: ctx.body.partySize, status: 'confirmed', createdAt: nowIso(),
    });
    store.save();
    return ok({ reservation }, 201);
  });

  router.post('/api/v1/tables/:id/occupy', (req, ctx) => {
    const actor = auth.requirePermission(req, 'tables.write');
    const table = auth.owned('tables', ctx.params.id, actor.tenantId, 'Table');
    if (table.status === 'occupied') throw conflict('Table is already occupied');
    store.update('tables', table.id, { status: 'occupied' });
    store.save();
    return ok({ table: store.findById('tables', table.id) });
  });

  router.post('/api/v1/tables/:id/free', (req, ctx) => {
    const actor = auth.requirePermission(req, 'tables.write');
    const table = auth.owned('tables', ctx.params.id, actor.tenantId, 'Table');
    store.update('tables', table.id, { status: 'available' });
    store.save();
    return ok({ table: store.findById('tables', table.id) });
  });

  // QR ordering entry point: validates the secret, then creates an order
  // pinned to branch + table. Tampered QR codes are rejected here.
  router.post('/api/v1/qr/:tableId/:secret/orders', (req, ctx) => {
    const actor = auth.requireTenant(req);
    const table = auth.owned('tables', ctx.params.tableId, actor.tenantId, 'Table');
    if (ctx.params.secret !== table.qrSecret) throw badRequest('Invalid QR code for this table');
    const order = createOrder({
      store, auth, actor, channel: 'qr', gateway,
      body: { ...ctx.body, branchId: table.branchId, tableId: table.id, fulfilmentType: 'dine_in' },
    });
    return ok({ order }, 201);
  });
}

module.exports = { registerOperationsRoutes };
