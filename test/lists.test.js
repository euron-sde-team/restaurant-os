'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, request, seedSuperAdmin, login } = require('./helpers');

async function setupTenant(port, adminToken, slug, email) {
  const t = await request(port, 'POST', '/api/v1/platform/tenants', {
    name: slug, slug, ownerEmail: email, ownerPassword: 'OwnerPass123!',
  }, adminToken);
  assert.equal(t.status, 201);
  const owner = await login(port, email, 'OwnerPass123!');
  assert.equal(owner.status, 200);
  const token = owner.body.token;
  const branchRes = await request(port, 'POST', '/api/v1/branches', { name: 'Main', address: '1 Main St' }, token);
  assert.equal(branchRes.status, 201);
  const branch = branchRes.body.branch;
  const catRes = await request(port, 'POST', '/api/v1/menu/categories', { name: 'Mains', branchId: branch.id }, token);
  assert.equal(catRes.status, 201);
  const itemRes = await request(port, 'POST', '/api/v1/menu/items', {
    categoryId: catRes.body.category.id, name: 'Veg Burger', pricePaise: 14900, branchId: branch.id,
  }, token);
  assert.equal(itemRes.status, 201);
  return { token, branch, item: itemRes.body.item };
}

async function assertPaginated(port, path, token, expectedTotal) {
  const plain = await request(port, 'GET', path, undefined, token);
  assert.equal(plain.status, 200, path);
  assert.ok(Array.isArray(plain.body.items), `${path} returns items array`);
  assert.ok(plain.body.pagination && typeof plain.body.pagination === 'object', `${path} returns pagination`);
  assert.equal(typeof plain.body.pagination.total, 'number', `${path} pagination.total is a number`);
  assert.equal(plain.body.pagination.page, 1, `${path} defaults to page 1`);
  assert.equal(plain.body.pagination.perPage, 20, `${path} defaults to perPage 20`);
  if (expectedTotal !== undefined) assert.equal(plain.body.pagination.total, expectedTotal, `${path} total`);

  const paged = await request(port, 'GET', `${path}?page=1&perPage=1`, undefined, token);
  assert.equal(paged.status, 200, `${path}?page=1&perPage=1`);
  assert.ok(Array.isArray(paged.body.items), `${path} paged returns items array`);
  assert.ok(paged.body.pagination && typeof paged.body.pagination === 'object', `${path} paged returns pagination`);
  assert.equal(paged.body.pagination.page, 1);
  assert.equal(paged.body.pagination.perPage, 1);
  assert.equal(paged.body.items.length, Math.min(1, plain.body.pagination.total));
  assert.equal(paged.body.pagination.total, plain.body.pagination.total, `${path} total is stable with pagination params`);

  if (plain.body.pagination.total > 1) {
    const second = await request(port, 'GET', `${path}?page=2&perPage=1`, undefined, token);
    assert.equal(second.status, 200, `${path}?page=2&perPage=1`);
    assert.equal(second.body.items.length, 1);
    assert.notEqual(second.body.items[0].id, paged.body.items[0].id, `${path} page 2 returns a different row`);
  }
}

test('paginated lists: every list endpoint with and without page/perPage', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const adminToken = admin.body.token;

    // Platform seed data so the platform lists are non-empty.
    const planRes = await request(port, 'POST', '/api/v1/platform/plans', {
      name: 'Starter', monthlyPricePaise: 499900, limits: { branches: 2 },
    }, adminToken);
    assert.equal(planRes.status, 201);

    const { token, branch, item } = await setupTenant(port, adminToken, 'list-house', 'owner@lists.local');

    // Tenant-side records that the tenant lists filter by tenantId.
    const customerRes = await request(port, 'POST', '/api/v1/customers', { name: 'Asha', phone: '9810012345' }, token);
    assert.equal(customerRes.status, 201);
    const ingredientRes = await request(port, 'POST', '/api/v1/inventory/ingredients', { name: 'Rice', unit: 'kg' }, token);
    assert.equal(ingredientRes.status, 201);
    const supplierRes = await request(port, 'POST', '/api/v1/suppliers', { name: 'Farm Fresh' }, token);
    assert.equal(supplierRes.status, 201);
    const driverRes = await request(port, 'POST', '/api/v1/drivers', { name: 'Ravi', phone: '9000000001' }, token);
    assert.equal(driverRes.status, 201);
    const shiftRes = await request(port, 'POST', '/api/v1/pos/shifts/open', { branchId: branch.id, openingCashPaise: 100000 }, token);
    assert.equal(shiftRes.status, 201);
    const orderRes = await request(port, 'POST', '/api/v1/pos/orders', {
      branchId: branch.id, fulfilmentType: 'delivery', items: [{ menuItemId: item.id, qty: 1 }],
    }, token);
    assert.equal(orderRes.status, 201);
    const order = orderRes.body.order;
    const assignRes = await request(port, 'POST', '/api/v1/delivery/assign', { orderId: order.id, driverId: driverRes.body.driver.id }, token);
    assert.equal(assignRes.status, 201);
    const ticketsRes = await request(port, 'POST', `/api/v1/kitchen/tickets/from-order/${order.id}`, {}, token);
    assert.equal(ticketsRes.status, 201);
    const poRes = await request(port, 'POST', '/api/v1/purchase-orders', {
      supplierId: supplierRes.body.supplier.id, branchId: branch.id,
      lines: [{ ingredientId: ingredientRes.body.ingredient.id, qty: 5, unitCostPaise: 5000 }],
    }, token);
    assert.equal(poRes.status, 201);
    const tableRes = await request(port, 'POST', '/api/v1/tables', { branchId: branch.id, label: 'T1' }, token);
    assert.equal(tableRes.status, 201);
    const expenseRes = await request(port, 'POST', '/api/v1/finance/expenses', { branchId: branch.id, category: 'rent', amountPaise: 5000 }, token);
    assert.equal(expenseRes.status, 201);

    // Super-admin lists.
    await assertPaginated(port, '/api/v1/platform/tenants', adminToken, 1);
    await assertPaginated(port, '/api/v1/platform/plans', adminToken, 1);
    await assertPaginated(port, '/api/v1/platform/audit-logs', adminToken, undefined);

    // Tenant lists.
    await assertPaginated(port, '/api/v1/branches', token, 1);
    await assertPaginated(port, '/api/v1/menu/categories', token, 1);
    await assertPaginated(port, '/api/v1/menu/items', token, 1);
    await assertPaginated(port, '/api/v1/orders', token, 1);
    await assertPaginated(port, '/api/v1/pos/shifts', token, 1);
    await assertPaginated(port, '/api/v1/kitchen/tickets', token, 1);
    await assertPaginated(port, '/api/v1/tables', token, 1);
    await assertPaginated(port, '/api/v1/drivers', token, 1);
    await assertPaginated(port, '/api/v1/delivery/assignments', token, 1);
    await assertPaginated(port, '/api/v1/suppliers', token, 1);
    await assertPaginated(port, '/api/v1/purchase-orders', token, 1);
    await assertPaginated(port, '/api/v1/inventory/ingredients', token, 1);
    await assertPaginated(port, '/api/v1/customers', token, 1);
    await assertPaginated(port, '/api/v1/finance/ledger', token, 1);
    await assertPaginated(port, '/api/v1/analytics/best-sellers', token, 1);
  } finally { server.close(); }
});

test('paginated lists: pagination actually slices rows', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, item } = await setupTenant(port, admin.body.token, 'slice-house', 'owner@slice.local');

    for (const [i, name] of ['One', 'Two', 'Three'].entries()) {
      const c = await request(port, 'POST', '/api/v1/customers', { name, phone: `981000000${i}` }, token);
      assert.equal(c.status, 201);
    }
    void item; void branch;
    const pageOne = await request(port, 'GET', '/api/v1/customers?page=1&perPage=2', undefined, token);
    assert.equal(pageOne.status, 200);
    assert.equal(pageOne.body.items.length, 2);
    assert.equal(pageOne.body.pagination.total, 3);
    assert.equal(pageOne.body.pagination.totalPages, 2);
    const pageTwo = await request(port, 'GET', '/api/v1/customers?page=2&perPage=2', undefined, token);
    assert.equal(pageTwo.status, 200);
    assert.equal(pageTwo.body.items.length, 1);
    const ids = new Set([...pageOne.body.items, ...pageTwo.body.items].map((c) => c.id));
    assert.equal(ids.size, 3, 'pages do not overlap');
    const firstPage = await request(port, 'GET', '/api/v1/customers', undefined, token);
    assert.equal(firstPage.status, 200);
    assert.equal(firstPage.body.items.length, 3);
  } finally { server.close(); }
});
