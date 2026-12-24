'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, request, seedSuperAdmin, login } = require('./helpers');
const { priceLine, priceCart } = require('../src/modules/menu/pricing');

async function makeTenant(port, adminToken, slug, email) {
  const t = await request(port, 'POST', '/api/v1/platform/tenants', {
    name: slug, slug, ownerEmail: email, ownerPassword: 'OwnerPass123!',
  }, adminToken);
  assert.equal(t.status, 201);
  const owner = await login(port, email, 'OwnerPass123!');
  assert.equal(owner.status, 200);
  return { tenant: t.body.tenant, ownerToken: owner.body.token };
}

const margherita = {
  id: 'item_1', name: 'Margherita Pizza', pricePaise: 19900, veg: true,
  variants: [
    { id: 'v_reg', name: 'Regular', pricePaise: 19900 },
    { id: 'v_med', name: 'Medium', pricePaise: 24900, isDefault: true },
    { id: 'v_lrg', name: 'Large', pricePaise: 34900 },
  ],
  addOns: [
    { id: 'a_cheese', name: 'Extra cheese', pricePaise: 4000 },
    { id: 'a_olives', name: 'Olives', pricePaise: 3000 },
  ],
};

test('pricing: variant + add-ons + quantity, half-up tax and cart discount', () => {
  const line = priceLine(margherita, { variantId: 'v_med', addOnIds: ['a_cheese', 'a_olives'], qty: 2 });
  assert.equal(line.unitPrice, 24900 + 4000 + 3000); // 31900
  assert.equal(line.totalPaise, 63800);

  const cart = priceCart([line], { discountPercent: 10, taxPercent: 5, deliveryFeePaise: 3000 });
  assert.equal(cart.subtotalPaise, 63800);
  assert.equal(cart.discountPaise, 6380);
  assert.equal(cart.taxPaise, 2871); // (63800 - 6380) * 5% = 2871
  assert.equal(cart.totalPaise, 57420 + cart.taxPaise + 3000);
});

test('pricing: default variant when none selected, errors on unknown variant/add-on', () => {
  const line = priceLine(margherita, {});
  assert.equal(line.variantId, 'v_med');
  assert.throws(() => priceLine(margherita, { variantId: 'nope' }), /Variant nope/);
  assert.throws(() => priceLine(margherita, { addOnIds: ['nope'] }), /Add-on nope/);
});

test('free delivery threshold applies to taxable amount', () => {
  const cart = priceCart([{ totalPaise: 60000 }], { deliveryFeePaise: 3000, freeDeliveryAbovePaise: 50000 });
  assert.equal(cart.deliveryFeePaise, 0);
  const under = priceCart([{ totalPaise: 40000 }], { deliveryFeePaise: 3000, freeDeliveryAbovePaise: 50000 });
  assert.equal(under.deliveryFeePaise, 3000);
});

test('menu CRUD is tenant-isolated and cart re-validates availability/pricing', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const { tenant, ownerToken } = await makeTenant(port, admin.body.token, 'pizza-house', 'owner@pizza.local');
    const { ownerToken: otherToken } = await makeTenant(port, admin.body.token, 'burger-factory', 'owner@burger.local');

    const branch = await request(port, 'POST', '/api/v1/branches', { name: 'MG Road', address: '1 MG Road' }, ownerToken);
    assert.equal(branch.status, 201);
    const cat = await request(port, 'POST', '/api/v1/menu/categories', { name: 'Pizzas', branchId: branch.body.branch.id }, ownerToken);
    assert.equal(cat.status, 201);

    const item = await request(port, 'POST', '/api/v1/menu/items', {
      categoryId: cat.body.category.id, name: 'Margherita Pizza', pricePaise: 19900,
      variants: margherita.variants, addOns: margherita.addOns, branchId: branch.body.branch.id,
    }, ownerToken);
    assert.equal(item.status, 201);

    // Other tenant cannot see or price it
    const leak = await request(port, 'GET', `/api/v1/menu/items/${item.body.item.id}`, undefined, otherToken);
    assert.equal(leak.status, 404);

    const priced = await request(port, 'POST', '/api/v1/cart/price', {
      branchId: branch.body.branch.id,
      items: [{ menuItemId: item.body.item.id, variantId: 'v_med', addOnIds: ['a_cheese'], qty: 1 }],
    }, ownerToken);
    assert.equal(priced.status, 200);
    assert.equal(priced.body.summary.lines[0].unitPrice, 28900);
    assert.equal(priced.body.summary.taxPercent, 5);

    // Marking unavailable blocks pricing
    const patch = await request(port, 'PATCH', `/api/v1/menu/items/${item.body.item.id}`, { isAvailable: false }, ownerToken);
    assert.equal(patch.status, 200);
    const blocked = await request(port, 'POST', '/api/v1/cart/price', {
      items: [{ menuItemId: item.body.item.id, qty: 1 }],
    }, ownerToken);
    assert.equal(blocked.status, 400);
  } finally { server.close(); }
});
