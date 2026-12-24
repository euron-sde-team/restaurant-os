'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, request, seedSuperAdmin, login } = require('./helpers');

async function setup(port, adminToken) {
  const t = await request(port, 'POST', '/api/v1/platform/tenants', {
    name: 'tandoori', slug: 'tandoori', ownerEmail: 'chef@tandoori.local', ownerPassword: 'OwnerPass123!',
  }, adminToken);
  assert.equal(t.status, 201);
  const owner = await login(port, 'chef@tandoori.local', 'OwnerPass123!');
  assert.equal(owner.status, 200);
  const branchRes = await request(port, 'POST', '/api/v1/branches', { name: 'Main', address: '1 Main St' }, owner.body.token);
  assert.equal(branchRes.status, 201);
  const catRes = await request(port, 'POST', '/api/v1/menu/categories', { name: 'Food', branchId: branchRes.body.branch.id }, owner.body.token);
  assert.equal(catRes.status, 201);
  const grillRes = await request(port, 'POST', '/api/v1/menu/items', {
    categoryId: catRes.body.category.id, name: 'Tandoori Chicken', pricePaise: 29900, branchId: branchRes.body.branch.id, station: 'grill',
  }, owner.body.token);
  assert.equal(grillRes.status, 201);
  const saladRes = await request(port, 'POST', '/api/v1/menu/items', {
    categoryId: catRes.body.category.id, name: 'Green Salad', pricePaise: 9900, branchId: branchRes.body.branch.id, station: 'cold',
  }, owner.body.token);
  assert.equal(saladRes.status, 201);
  return { token: owner.body.token, branch: branchRes.body.branch, grill: grillRes.body.item, salad: saladRes.body.item };
}

test('POS: shift, order, split into exact parts, partial payments accumulate, overpay rejected', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, grill, salad } = await setup(port, admin.body.token);

    const shift = await request(port, 'POST', '/api/v1/pos/shifts/open', { branchId: branch.id, openingCashPaise: 100000 }, token);
    assert.equal(shift.status, 201);

    const order = await request(port, 'POST', '/api/v1/pos/orders', {
      branchId: branch.id, paymentMethod: 'cash', fulfilmentType: 'dine_in',
      items: [{ menuItemId: grill.id, qty: 1 }, { menuItemId: salad.id, qty: 1 }],
    }, token);
    assert.equal(order.status, 201);
    const total = order.body.order.totalPaise; // 39800 + 5% GST = 41790
    assert.equal(total, 41790);

    const split = await request(port, 'POST', `/api/v1/pos/orders/${order.body.order.id}/split`, { parts: 3 }, token);
    assert.equal(split.status, 200);
    assert.deepEqual(split.body.parts, [13930, 13930, 13930]);

    const p1 = await request(port, 'POST', `/api/v1/pos/orders/${order.body.order.id}/payments`, { method: 'cash', amountPaise: 13930 }, token);
    assert.equal(p1.status, 200);
    assert.equal(p1.body.outstandingPaise, 27860);
    const over = await request(port, 'POST', `/api/v1/pos/orders/${order.body.order.id}/payments`, { method: 'cash', amountPaise: 30000 }, token);
    assert.equal(over.status, 400);
    const p2 = await request(port, 'POST', `/api/v1/pos/orders/${order.body.order.id}/payments`, { method: 'card', amountPaise: 27860 }, token);
    assert.equal(p2.status, 200);
    const final = app.store.findById('orders', order.body.order.id);
    assert.equal(final.paymentStatus, 'PAID');

    const closed = await request(port, 'POST', `/api/v1/pos/shifts/${shift.body.shift.id}/close`, {}, token);
    assert.equal(closed.status, 200);
    assert.equal(closed.body.shift.expectedClosingPaise, 100000 + 13930); // only cash counts toward drawer
  } finally { server.close(); }
});

test('KDS: order fans out to one ticket per station; order ready only when all stations ready', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, grill, salad } = await setup(port, admin.body.token);

    const orderRes = await request(port, 'POST', '/api/v1/pos/orders', {
      branchId: branch.id, fulfilmentType: 'dine_in',
      items: [{ menuItemId: grill.id, qty: 1 }, { menuItemId: salad.id, qty: 1 }],
    }, token);
    assert.equal(orderRes.status, 201);
    const order = orderRes.body.order;

    // No accept/start-prep: creating tickets must drive the commercial machine.
    const made = await request(port, 'POST', `/api/v1/kitchen/tickets/from-order/${order.id}`, {}, token);
    assert.equal(made.status, 201);
    assert.equal(made.body.tickets.length, 2);
    assert.deepEqual(made.body.tickets.map((t) => t.station).sort(), ['cold', 'grill']);
    assert.equal(app.store.findById('orders', order.id).status, 'PREPARING');

    const grillTicket = made.body.tickets.find((t) => t.station === 'grill');
    const g = await request(port, 'POST', `/api/v1/kitchen/tickets/${grillTicket.id}/ready`, {}, token);
    assert.equal(g.status, 200);
    assert.equal(app.store.findById('orders', order.id).status, 'PREPARING'); // not all stations ready

    const coldTicket = made.body.tickets.find((t) => t.station === 'cold');
    const c = await request(port, 'POST', `/api/v1/kitchen/tickets/${coldTicket.id}/ready`, {}, token);
    assert.equal(c.status, 200);
    assert.equal(app.store.findById('orders', order.id).status, 'READY');

    const perf = await request(port, 'GET', '/api/v1/kitchen/performance', undefined, token);
    assert.equal(perf.status, 200);
    assert.equal(perf.body.byStation.grill.tickets, 1);
  } finally { server.close(); }
});

test('KDS regression: all tickets ready without start-prep reaches READY, then completion posts ledger revenue', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, grill } = await setup(port, admin.body.token);

    const orderRes = await request(port, 'POST', '/api/v1/pos/orders', {
      branchId: branch.id, fulfilmentType: 'takeaway',
      items: [{ menuItemId: grill.id, qty: 1 }],
    }, token);
    assert.equal(orderRes.status, 201);
    const order = orderRes.body.order;
    assert.equal(order.status, 'CREATED');

    const made = await request(port, 'POST', `/api/v1/kitchen/tickets/from-order/${order.id}`, {}, token);
    assert.equal(made.status, 201);
    assert.equal(made.body.tickets.length, 1);
    assert.equal(app.store.findById('orders', order.id).status, 'PREPARING');

    const r = await request(port, 'POST', `/api/v1/kitchen/tickets/${made.body.tickets[0].id}/ready`, {}, token);
    assert.equal(r.status, 200);
    assert.equal(app.store.findById('orders', order.id).status, 'READY');

    const done = await request(port, 'POST', `/api/v1/orders/${order.id}/complete`, {}, token);
    assert.equal(done.status, 200);
    assert.equal(done.body.order.status, 'COMPLETED');

    const hook = await request(port, 'POST', '/api/v1/internal/finance/on-order-completed', { orderId: order.id }, token);
    assert.equal(hook.status, 200);
    assert.equal(hook.body.posted, true);

    const entries = app.store.filter('ledgerEntries', (e) => e.orderId === order.id);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].account, 'REVENUE');
    assert.equal(entries[0].amountPaise, order.totalPaise);
  } finally { server.close(); }
});

test('tables: reserve conflicts, occupy/free, QR order validates secret and pins table', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, grill } = await setup(port, admin.body.token);

    const tableRes = await request(port, 'POST', '/api/v1/tables', { branchId: branch.id, label: 'T1', seats: 4 }, token);
    assert.equal(tableRes.status, 201);
    const table = tableRes.body;
    const [tableId, secret] = table.qrCode.split('.');

    const r1 = await request(port, 'POST', `/api/v1/tables/${tableId}/reserve`, { date: '2026-12-30', time: '19:00', partySize: 4, customerName: 'Asha' }, token);
    assert.equal(r1.status, 201);
    const r2 = await request(port, 'POST', `/api/v1/tables/${tableId}/reserve`, { date: '2026-12-30', time: '19:00', partySize: 2 }, token);
    assert.equal(r2.status, 409);

    const badQr = await request(port, 'POST', `/api/v1/qr/${tableId}/wrong/orders`, { items: [{ menuItemId: grill.id, qty: 1 }] }, token);
    assert.equal(badQr.status, 400);

    const qrOrder = await request(port, 'POST', `/api/v1/qr/${tableId}/${secret}/orders`, { items: [{ menuItemId: grill.id, qty: 1 }] }, token);
    assert.equal(qrOrder.status, 201);
    assert.equal(qrOrder.body.order.tableId, tableId);
    assert.equal(qrOrder.body.order.fulfilmentType, 'dine_in');

    const occ = await request(port, 'POST', `/api/v1/tables/${tableId}/occupy`, {}, token);
    assert.equal(occ.status, 200);
    assert.equal(occ.body.table.status, 'occupied');
  } finally { server.close(); }
});
