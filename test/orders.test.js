'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startTestApp, request, seedSuperAdmin, login } = require('./helpers');
const { createMockGateway } = require('../src/modules/orders/payments');
const { transition } = require('../src/modules/orders/state-machines');

const SECRET = 'test-webhook-secret';

function signedRequest(port, path, body, signature) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request(
      { host: '127.0.0.1', port, method: 'POST', path, headers: { 'Content-Type': 'application/json', 'X-Signature': signature } },
      (res) => { let raw = ''; res.on('data', (c) => { raw += c; }); res.on('end', () => resolve({ status: res.statusCode, body: raw ? JSON.parse(raw) : null })); },
    );
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function setupTenantWithMenu(port, adminToken, slug, email) {
  const t = await request(port, 'POST', '/api/v1/platform/tenants', {
    name: slug, slug, ownerEmail: email, ownerPassword: 'OwnerPass123!',
  }, adminToken);
  assert.equal(t.status, 201);
  const owner = await login(port, email, 'OwnerPass123!');
  assert.equal(owner.status, 200);
  const token = owner.body.token;
  const branch = await request(port, 'POST', '/api/v1/branches', { name: 'Main', address: '1 Main St' }, token);
  assert.equal(branch.status, 201);
  const cat = await request(port, 'POST', '/api/v1/menu/categories', { name: 'Mains', branchId: branch.body.branch.id }, token);
  assert.equal(cat.status, 201);
  const item = await request(port, 'POST', '/api/v1/menu/items', {
    categoryId: cat.body.category.id, name: 'Veg Burger', pricePaise: 14900, branchId: branch.body.branch.id,
  }, token);
  assert.equal(item.status, 201);
  return { tenant: t.body.tenant, token, branch: branch.body.branch, item: item.body.item };
}

test('state machines: illegal jumps are rejected, legal paths accepted', () => {
  assert.throws(() => transition('commercial', 'CREATED', 'COMPLETED'), /Invalid commercial transition/);
  assert.throws(() => transition('payment', 'PAID', 'PENDING'), /Invalid payment transition/);
  assert.equal(transition('commercial', 'CREATED', 'CONFIRMED'), 'CONFIRMED');
  assert.equal(transition('delivery', 'UNASSIGNED', 'ASSIGNED'), 'ASSIGNED');
});

test('online order: payment stays PENDING until verified webhook; duplicate webhook is a no-op', async () => {
  const { app, server, port } = await startTestApp({ webhookSecret: SECRET });
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, item } = await setupTenantWithMenu(port, admin.body.token, 'pizza-house', 'owner@pizza.local');

    const order = await request(port, 'POST', '/api/v1/orders', {
      branchId: branch.id, paymentMethod: 'upi', fulfilmentType: 'delivery',
      items: [{ menuItemId: item.id, qty: 2 }],
    }, token);
    assert.equal(order.status, 201);
    assert.equal(order.body.order.status, 'CREATED');
    assert.equal(order.body.order.paymentStatus, 'PENDING');
    assert.equal(order.body.order.deliveryStatus, 'UNASSIGNED');
    assert.equal(order.body.order.totalPaise, 29800 + 1490 + 0); // subtotal + 5% GST, no delivery fee configured

    const payment = app.store.find('payments', (p) => p.orderId === order.body.order.id);
    assert.ok(payment, 'payment intent was created');

    // Bad signature rejected
    const bad = await signedRequest(port, '/api/v1/payments/webhook',
      { id: 'evt_1', type: 'payment.succeeded', payment: { intentId: payment.gatewayIntentId, reference: 'ref_1' } },
      'deadbeef');
    assert.equal(bad.status, 400);

    // Valid signature confirms payment
    const gateway = createMockGateway(SECRET);
    const event = { id: 'evt_1', type: 'payment.succeeded', payment: { intentId: payment.gatewayIntentId, reference: 'ref_1' } };
    const good = await signedRequest(port, '/api/v1/payments/webhook', event, gateway.signEvent(JSON.stringify(event)));
    assert.equal(good.status, 200);
    assert.equal(good.body.processed, true);
    assert.equal(app.store.findById('payments', payment.id).status, 'PAID');
    assert.equal(app.store.findById('orders', order.body.order.id).paymentStatus, 'PAID');

    // Duplicate delivery of the same event is idempotent
    const dup = await signedRequest(port, '/api/v1/payments/webhook', event, gateway.signEvent(JSON.stringify(event)));
    assert.equal(dup.status, 200);
    assert.equal(dup.body.duplicate, true);
    assert.equal(app.store.filter('transactions', (t) => t.paymentId === payment.id).length, 1);
  } finally { server.close(); }
});

test('cash order confirms payment immediately; commercial lifecycle enforces order', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, item } = await setupTenantWithMenu(port, admin.body.token, 'pizza-house', 'owner@pizza.local');

    const order = await request(port, 'POST', '/api/v1/orders', {
      branchId: branch.id, paymentMethod: 'cash', fulfilmentType: 'takeaway',
      items: [{ menuItemId: item.id, qty: 1 }],
    }, token);
    assert.equal(order.status, 201);
    assert.equal(order.body.order.paymentStatus, 'PAID');
    assert.equal(order.body.order.deliveryStatus, null);
    assert.equal(order.body.order.deliveryFeePaise, 0);

    const id = order.body.order.id;
    // Cannot jump straight to READY
    const skip = await request(port, 'POST', `/api/v1/orders/${id}/ready`, {}, token);
    assert.equal(skip.status, 409);

    for (const [path, expected] of [
      ['/accept', 'CONFIRMED'], ['/start-prep', 'PREPARING'], ['/ready', 'READY'], ['/complete', 'COMPLETED'],
    ]) {
      const res = await request(port, 'POST', `/api/v1/orders/${id}${path}`, {}, token);
      assert.equal(res.status, 200, path);
      assert.equal(res.body.order.status, expected);
    }

    // Terminal states do not move
    const after = await request(port, 'POST', `/api/v1/orders/${id}/cancel`, {}, token);
    assert.equal(after.status, 409);

    // Events + audit trail recorded
    assert.ok(app.store.filter('orderEvents', (e) => e.orderId === id).length >= 5);
    assert.ok(app.store.filter('events', (e) => e.tenantId === app.store.findById('orders', id).tenantId).length >= 1);
  } finally { server.close(); }
});
