'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, request, seedSuperAdmin, login } = require('./helpers');

test('E2E journey: tenant to menu to order to inventory to KDS to ledger to invoice', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    // Platform: super admin creates a tenant.
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const tenantRes = await request(port, 'POST', '/api/v1/platform/tenants', {
      name: 'Journey Cafe', slug: 'journey', ownerEmail: 'owner@journey.local', ownerPassword: 'OwnerPass123!',
    }, admin.body.token);
    assert.equal(tenantRes.status, 201);
    const owner = await login(port, 'owner@journey.local', 'OwnerPass123!');
    assert.equal(owner.status, 200);
    const token = owner.body.token;

    // Menu + inventory: one item, one ingredient, one recipe.
    const branchRes = await request(port, 'POST', '/api/v1/branches', { name: 'Main', address: '1 Main St' }, token);
    assert.equal(branchRes.status, 201);
    const branch = branchRes.body.branch;
    const catRes = await request(port, 'POST', '/api/v1/menu/categories', { name: 'Food', branchId: branch.id }, token);
    assert.equal(catRes.status, 201);
    const itemRes = await request(port, 'POST', '/api/v1/menu/items', {
      categoryId: catRes.body.category.id, name: 'Masala Dosa', pricePaise: 15000, branchId: branch.id, station: 'main',
    }, token);
    assert.equal(itemRes.status, 201);
    const item = itemRes.body.item;
    const ingRes = await request(port, 'POST', '/api/v1/inventory/ingredients', { name: 'Rice', unit: 'kg' }, token);
    assert.equal(ingRes.status, 201);
    const ing = ingRes.body.ingredient;
    const mv = await request(port, 'POST', '/api/v1/inventory/movements', { branchId: branch.id, ingredientId: ing.id, kind: 'purchase', qtyDelta: 10 }, token);
    assert.equal(mv.status, 201);
    const recipe = await request(port, 'POST', '/api/v1/inventory/recipes', { menuItemId: item.id, components: [{ ingredientId: ing.id, qtyPerUnit: 0.2 }] }, token);
    assert.equal(recipe.status, 201);

    // Order: online, cash. Accept deducts stock; KDS fans out; ready to complete.
    // No start-prep: kitchen ticket progress must drive the order to READY.
    const orderRes = await request(port, 'POST', '/api/v1/orders', {
      branchId: branch.id, fulfilmentType: 'takeaway', channel: 'online',
      paymentMethod: 'cash', items: [{ menuItemId: item.id, qty: 2 }],
    }, token);
    assert.equal(orderRes.status, 201);
    const order = orderRes.body.order;
    assert.equal(order.totalPaise, 31500); // 30000 + 5% GST

    const accept = await request(port, 'POST', `/api/v1/orders/${order.id}/accept`, {}, token);
    assert.equal(accept.status, 200);
    const deducted = await request(port, 'POST', `/api/v1/inventory/orders/${order.id}/deduct`, {}, token);
    assert.equal(deducted.status, 200);
    assert.equal(deducted.body.deducted, 1);
    const ingredients = await request(port, 'GET', '/api/v1/inventory/ingredients', undefined, token);
    assert.equal(ingredients.status, 200);
    const ingredient = ingredients.body.items.find((i) => i.id === ing.id);
    assert.equal(ingredient.balances[branch.id], 9.6); // 10 minus 2 x 0.2

    const ticketsRes = await request(port, 'POST', `/api/v1/kitchen/tickets/from-order/${order.id}`, {}, token);
    assert.equal(ticketsRes.status, 201);
    const tickets = ticketsRes.body.tickets;
    assert.equal(tickets.length, 1);
    for (const t of tickets) {
      const ready = await request(port, 'POST', `/api/v1/kitchen/tickets/${t.id}/ready`, {}, token);
      assert.equal(ready.status, 200);
    }
    const fetched = await request(port, 'GET', `/api/v1/orders/${order.id}`, undefined, token);
    assert.equal(fetched.status, 200);
    assert.equal(fetched.body.order.status, 'READY');

    const complete = await request(port, 'POST', `/api/v1/orders/${order.id}/complete`, {}, token);
    assert.equal(complete.status, 200);
    assert.equal(complete.body.order.status, 'COMPLETED');
    const hook = await request(port, 'POST', '/api/v1/internal/finance/on-order-completed', { orderId: order.id }, token);
    assert.equal(hook.status, 200);
    assert.equal(hook.body.posted, true);

    const ledger = app.store.filter('ledgerEntries', (e) => e.orderId === order.id);
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0].account, 'REVENUE');
    assert.equal(ledger[0].amountPaise, 31500);

    // Finance + invoice agree with the order.
    const pnl = await request(port, 'GET', '/api/v1/finance/pnl', undefined, token);
    assert.equal(pnl.status, 200);
    assert.equal(pnl.body.revenuePaise, 31500);
    const inv = await request(port, 'GET', `/api/v1/invoices/${order.id}`, undefined, token);
    assert.equal(inv.status, 200);
    assert.equal(inv.body.invoice.totalPaise, 31500);
    assert.equal(inv.body.invoice.groups[0].hsnCode, '996332');
  } finally { server.close(); }
});
