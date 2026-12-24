'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, request, seedSuperAdmin, login } = require('./helpers');

async function setup(port, adminToken) {
  const t = await request(port, 'POST', '/api/v1/platform/tenants', {
    name: 'thali', slug: 'thali', ownerEmail: 'owner@thali.local', ownerPassword: 'OwnerPass123!',
  }, adminToken);
  assert.equal(t.status, 201);
  const owner = await login(port, 'owner@thali.local', 'OwnerPass123!');
  assert.equal(owner.status, 200);
  const token = owner.body.token;
  const branchRes = await request(port, 'POST', '/api/v1/branches', { name: 'Main', address: '1 Main St' }, token);
  assert.equal(branchRes.status, 201);
  const branch = branchRes.body.branch;
  const catRes = await request(port, 'POST', '/api/v1/menu/categories', { name: 'Food', branchId: branch.id }, token);
  assert.equal(catRes.status, 201);
  const itemRes = await request(port, 'POST', '/api/v1/menu/items', {
    categoryId: catRes.body.category.id, name: 'Thali', pricePaise: 24900, branchId: branch.id,
  }, token);
  assert.equal(itemRes.status, 201);
  return { token, branch, item: itemRes.body.item };
}

async function stocked(port, token, branch, item) {
  const riceRes = await request(port, 'POST', '/api/v1/inventory/ingredients', { name: 'Rice', unit: 'kg', lowStockThreshold: 5 }, token);
  assert.equal(riceRes.status, 201);
  const rice = riceRes.body.ingredient;
  const dalRes = await request(port, 'POST', '/api/v1/inventory/ingredients', { name: 'Dal', unit: 'kg' }, token);
  assert.equal(dalRes.status, 201);
  const dal = dalRes.body.ingredient;
  const mv1 = await request(port, 'POST', '/api/v1/inventory/movements', { branchId: branch.id, ingredientId: rice.id, kind: 'purchase', qtyDelta: 10 }, token);
  assert.equal(mv1.status, 201);
  const mv2 = await request(port, 'POST', '/api/v1/inventory/movements', { branchId: branch.id, ingredientId: dal.id, kind: 'purchase', qtyDelta: 10 }, token);
  assert.equal(mv2.status, 201);
  const recipe = await request(port, 'POST', '/api/v1/inventory/recipes', {
    menuItemId: item.id,
    components: [{ ingredientId: rice.id, qtyPerUnit: 0.3 }, { ingredientId: dal.id, qtyPerUnit: 0.2 }],
  }, token);
  assert.equal(recipe.status, 201);
  return { rice, dal };
}

test('recipe deduction: order acceptance consumes stock exactly once; insufficient stock blocks', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, item } = await setup(port, admin.body.token);
    const { rice } = await stocked(port, token, branch, item);

    const orderRes = await request(port, 'POST', '/api/v1/pos/orders', {
      branchId: branch.id, fulfilmentType: 'takeaway',
      items: [{ menuItemId: item.id, qty: 2 }],
    }, token);
    assert.equal(orderRes.status, 201);
    const order = orderRes.body.order;
    const accept = await request(port, 'POST', `/api/v1/orders/${order.id}/accept`, {}, token);
    assert.equal(accept.status, 200);

    const first = await request(port, 'POST', `/api/v1/inventory/orders/${order.id}/deduct`, {}, token);
    assert.equal(first.status, 200);
    const second = await request(port, 'POST', `/api/v1/inventory/orders/${order.id}/deduct`, {}, token);
    assert.equal(second.status, 200);
    assert.equal(second.body.alreadyDeducted, true);

    // Rice: 10 - 0.3*2 = 9.4 (deducted once, not twice)
    const balance = app.store.filter('stockMovements', (m) => m.ingredientId === rice.id)
      .reduce((s, m) => s + m.qtyDelta, 0);
    assert.equal(balance, 9.4);

    // A huge order that would exceed stock is rejected
    const bigRes = await request(port, 'POST', '/api/v1/pos/orders', {
      branchId: branch.id, fulfilmentType: 'takeaway',
      items: [{ menuItemId: item.id, qty: 40 }],
    }, token);
    assert.equal(bigRes.status, 201);
    const big = bigRes.body.order;
    const bigAccept = await request(port, 'POST', `/api/v1/orders/${big.id}/accept`, {}, token);
    assert.equal(bigAccept.status, 200);
    const blocked = await request(port, 'POST', `/api/v1/inventory/orders/${big.id}/deduct`, {}, token);
    assert.equal(blocked.status, 400);
  } finally { server.close(); }
});

test('procurement: PO lifecycle draft -> approved -> received posts stock; receiving unapproved PO fails', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, item } = await setup(port, admin.body.token);
    const riceRes = await request(port, 'POST', '/api/v1/inventory/ingredients', { name: 'Rice', unit: 'kg' }, token);
    assert.equal(riceRes.status, 201);
    const rice = riceRes.body.ingredient;
    const supplierRes = await request(port, 'POST', '/api/v1/suppliers', { name: 'Farm Fresh' }, token);
    assert.equal(supplierRes.status, 201);
    const supplier = supplierRes.body.supplier;

    const poRes = await request(port, 'POST', '/api/v1/purchase-orders', {
      supplierId: supplier.id, branchId: branch.id,
      lines: [{ ingredientId: rice.id, qty: 20, unitCostPaise: 5000 }],
    }, token);
    assert.equal(poRes.status, 201);
    const po = poRes.body.purchaseOrder;
    assert.equal(po.totalPaise, 100000);
    assert.equal(po.status, 'DRAFT');

    const early = await request(port, 'POST', `/api/v1/purchase-orders/${po.id}/receive`, {}, token);
    assert.equal(early.status, 400);

    const approve = await request(port, 'POST', `/api/v1/purchase-orders/${po.id}/approve`, {}, token);
    assert.equal(approve.status, 200);
    const received = await request(port, 'POST', `/api/v1/purchase-orders/${po.id}/receive`, {}, token);
    assert.equal(received.status, 200);
    assert.equal(received.body.purchaseOrder.status, 'RECEIVED');
    const balance = app.store.filter('stockMovements', (m) => m.ingredientId === rice.id)
      .reduce((s, m) => s + m.qtyDelta, 0);
    assert.equal(balance, 20);
  } finally { server.close(); }
});

test('delivery: assign order to driver moves delivery machine and frees driver on completion', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, item } = await setup(port, admin.body.token);
    const driverRes = await request(port, 'POST', '/api/v1/drivers', { name: 'Ravi', phone: '9000000001' }, token);
    assert.equal(driverRes.status, 201);
    const driver = driverRes.body.driver;

    const orderRes = await request(port, 'POST', '/api/v1/pos/orders', {
      branchId: branch.id, fulfilmentType: 'delivery',
      items: [{ menuItemId: item.id, qty: 1 }],
    }, token);
    assert.equal(orderRes.status, 201);
    const order = orderRes.body.order;
    assert.equal(order.deliveryStatus, 'UNASSIGNED');

    const assigned = await request(port, 'POST', '/api/v1/delivery/assign', { orderId: order.id, driverId: driver.id }, token);
    assert.equal(assigned.status, 201);
    assert.equal(assigned.body.order.deliveryStatus, 'ASSIGNED');
    assert.equal(app.store.findById('drivers', driver.id).status, 'on_delivery');

    const again = await request(port, 'POST', '/api/v1/delivery/assign', { orderId: order.id, driverId: driver.id }, token);
    assert.equal(again.status, 400);

    const pickup = await request(port, 'POST', `/api/v1/orders/${order.id}/delivery/pickup`, {}, token);
    assert.equal(pickup.status, 200);
    const done = await request(port, 'POST', '/api/v1/delivery/complete', { orderId: order.id }, token);
    assert.equal(done.status, 200);
    assert.equal(done.body.order.deliveryStatus, 'DELIVERED');
    assert.equal(app.store.findById('drivers', driver.id).status, 'available');
  } finally { server.close(); }
});

test('finance hook: completed order posts revenue once; repeat is a no-op', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, item } = await setup(port, admin.body.token);
    const orderRes = await request(port, 'POST', '/api/v1/pos/orders', {
      branchId: branch.id, fulfilmentType: 'takeaway',
      items: [{ menuItemId: item.id, qty: 1 }],
    }, token);
    assert.equal(orderRes.status, 201);
    const order = orderRes.body.order;
    for (const p of ['/accept', '/start-prep', '/ready', '/complete']) {
      const step = await request(port, 'POST', `/api/v1/orders/${order.id}${p}`, {}, token);
      assert.equal(step.status, 200, p);
    }
    const first = await request(port, 'POST', '/api/v1/internal/finance/on-order-completed', { orderId: order.id }, token);
    assert.equal(first.status, 200);
    assert.equal(first.body.posted, true);
    const second = await request(port, 'POST', '/api/v1/internal/finance/on-order-completed', { orderId: order.id }, token);
    assert.equal(second.status, 200);
    assert.equal(second.body.alreadyPosted, true);
    assert.equal(app.store.filter('ledgerEntries', (e) => e.orderId === order.id).length, 1);
  } finally { server.close(); }
});
