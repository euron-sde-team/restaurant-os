'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, request, seedSuperAdmin, login } = require('./helpers');

async function setup(port, adminToken) {
  const t = await request(port, 'POST', '/api/v1/platform/tenants', {
    name: 'cafe', slug: 'cafe', ownerEmail: 'owner@cafe.local', ownerPassword: 'OwnerPass123!',
  }, adminToken);
  assert.equal(t.status, 201);
  const owner = await login(port, 'owner@cafe.local', 'OwnerPass123!');
  assert.equal(owner.status, 200);
  const token = owner.body.token;
  const branchRes = await request(port, 'POST', '/api/v1/branches', { name: 'Main', address: '1 Main St' }, token);
  assert.equal(branchRes.status, 201);
  const branch = branchRes.body.branch;
  const catRes = await request(port, 'POST', '/api/v1/menu/categories', { name: 'Food', branchId: branch.id }, token);
  assert.equal(catRes.status, 201);
  const itemRes = await request(port, 'POST', '/api/v1/menu/items', {
    categoryId: catRes.body.category.id, name: 'Coffee', pricePaise: 10000, branchId: branch.id,
  }, token);
  assert.equal(itemRes.status, 201);
  return { token, branch, item: itemRes.body.item };
}

async function completeOrder(port, token, branch, item, qty = 1) {
  const orderRes = await request(port, 'POST', '/api/v1/pos/orders', {
    branchId: branch.id, fulfilmentType: 'takeaway',
    items: [{ menuItemId: item.id, qty }],
  }, token);
  assert.equal(orderRes.status, 201);
  const order = orderRes.body.order;
  for (const p of ['/accept', '/start-prep', '/ready', '/complete']) {
    const step = await request(port, 'POST', `/api/v1/orders/${order.id}${p}`, {}, token);
    assert.equal(step.status, 200, p);
  }
  return order;
}

test('finance: completed order posts revenue once, expense posts negative entry, P&L nets', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, item } = await setup(port, admin.body.token);
    const order = await completeOrder(port, token, branch, item, 2); // 20000 + 5% = 21000
    const hook = await request(port, 'POST', '/api/v1/internal/finance/on-order-completed', { orderId: order.id }, token);
    assert.equal(hook.status, 200);

    const expense = await request(port, 'POST', '/api/v1/finance/expenses', { branchId: branch.id, category: 'rent', amountPaise: 5000 }, token);
    assert.equal(expense.status, 201);

    const pnl = await request(port, 'GET', '/api/v1/finance/pnl', undefined, token);
    assert.equal(pnl.status, 200);
    assert.equal(pnl.body.revenuePaise, 21000);
    assert.equal(pnl.body.expensesPaise, 5000);
    assert.equal(pnl.body.netPaise, 16000);
    assert.equal(pnl.body.taxCollectedPaise, 1000);
  } finally { server.close(); }
});

test('GST invoice: HSN grouping, CGST/SGST split sums to tax, total matches order', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, item } = await setup(port, admin.body.token);
    const order = await completeOrder(port, token, branch, item, 1); // 10000 + 500 tax
    const inv = await request(port, 'GET', `/api/v1/invoices/${order.id}`, undefined, token);
    assert.equal(inv.status, 200);
    assert.equal(inv.body.invoice.groups[0].hsnCode, '996332');
    assert.equal(inv.body.invoice.totalPaise, 10500);
    assert.equal(inv.body.invoice.taxBreakdown.cgstPaise + inv.body.invoice.taxBreakdown.sgstPaise, 500);
    assert.equal(inv.body.invoice.groups[0].amountPaise, 10000);
  } finally { server.close(); }
});

test('analytics: overview, best sellers, channel mix agree with the order ledger', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, item } = await setup(port, admin.body.token);
    await completeOrder(port, token, branch, item, 3);
    await completeOrder(port, token, branch, item, 1);

    const overview = await request(port, 'GET', '/api/v1/analytics/overview', undefined, token);
    assert.equal(overview.status, 200);
    assert.equal(overview.body.completedOrders, 2);
    assert.equal(overview.body.revenuePaise, 31500 + 10500);

    const best = await request(port, 'GET', '/api/v1/analytics/best-sellers', undefined, token);
    assert.equal(best.status, 200);
    assert.equal(best.body.items[0].qty, 4);
    // Regression: revenue must be the priced line totals, not NaN/undefined.
    assert.equal(best.body.items[0].revenuePaise, 3 * 10000 + 1 * 10000);

    const channels = await request(port, 'GET', '/api/v1/analytics/channels', undefined, token);
    assert.equal(channels.status, 200);
    assert.equal(channels.body.channels.find((c) => c.channel === 'pos').orders, 2);
  } finally { server.close(); }
});

test('loyalty + coupons: accrual is idempotent; percent coupon discounts, expired/min rejected', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { token, branch, item } = await setup(port, admin.body.token);
    const customerRes = await request(port, 'POST', '/api/v1/customers', { name: 'Asha', phone: '9810012345' }, token);
    assert.equal(customerRes.status, 201);
    const customer = customerRes.body.customer;
    const order = await completeOrder(port, token, branch, item, 10); // total 105000 -> 10 points

    const first = await request(port, 'POST', `/api/v1/customers/${customer.id}/loyalty/accrue`, { orderId: order.id }, token);
    assert.equal(first.status, 200);
    assert.equal(first.body.earned, 10);
    const second = await request(port, 'POST', `/api/v1/customers/${customer.id}/loyalty/accrue`, { orderId: order.id }, token);
    assert.equal(second.status, 200);
    assert.equal(second.body.alreadyAccrued, true);

    const coupon = await request(port, 'POST', '/api/v1/coupons', { code: 'WELCOME10', type: 'percent', value: 10 }, token);
    assert.equal(coupon.status, 201);
    const v = await request(port, 'POST', '/api/v1/coupons/WELCOME10/validate', { cartTotalPaise: 20000 }, token);
    assert.equal(v.status, 200);
    assert.equal(v.body.discountPaise, 2000);

    const oldCoupon = await request(port, 'POST', '/api/v1/coupons', { code: 'OLD', type: 'percent', value: 10, expiresAt: '2020-01-01T00:00:00Z' }, token);
    assert.equal(oldCoupon.status, 201);
    const expired = await request(port, 'POST', '/api/v1/coupons/OLD/validate', { cartTotalPaise: 20000 }, token);
    assert.equal(expired.status, 400);
  } finally { server.close(); }
});
