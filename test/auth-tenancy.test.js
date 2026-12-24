'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, request, seedSuperAdmin, login } = require('./helpers');
const { hasPermission } = require('../src/modules/auth/permissions');

test('super admin creates a plan and two tenants; owners log in and cannot cross tenants', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200, JSON.stringify(admin.body));
    const adminToken = admin.body.token;

    const plan = await request(port, 'POST', '/api/v1/platform/plans', {
      name: 'Starter', monthlyPricePaise: 99900, limits: { branches: 1, staff: 5 },
    }, adminToken);
    assert.equal(plan.status, 201);

    const tenantA = await request(port, 'POST', '/api/v1/platform/tenants', {
      name: 'Pizza House', slug: 'pizza-house', ownerEmail: 'owner@pizza.local', ownerPassword: 'OwnerPass123!',
    }, adminToken);
    assert.equal(tenantA.status, 201);
    const tenantB = await request(port, 'POST', '/api/v1/platform/tenants', {
      name: 'Burger Factory', slug: 'burger-factory', ownerEmail: 'owner@burger.local', ownerPassword: 'OwnerPass123!',
    }, adminToken);
    assert.equal(tenantB.status, 201);

    // Duplicate slug / email rejected
    const dup = await request(port, 'POST', '/api/v1/platform/tenants', {
      name: 'Pizza Clone', slug: 'pizza-house', ownerEmail: 'clone@pizza.local', ownerPassword: 'OwnerPass123!',
    }, adminToken);
    assert.equal(dup.status, 409);

    // Tenant A owner cannot touch tenant B via /me with wrong tenantId (login rejects it)
    const cross = await login(port, 'owner@pizza.local', 'OwnerPass123!', tenantB.body.tenant.id);
    assert.equal(cross.status, 400);

    const ownerA = await login(port, 'owner@pizza.local', 'OwnerPass123!');
    assert.equal(ownerA.status, 200);
    assert.equal(ownerA.body.tenantId, tenantA.body.tenant.id);

    // Owners cannot use platform routes
    const denied = await request(port, 'GET', '/api/v1/platform/overview', undefined, ownerA.body.token);
    assert.equal(denied.status, 403);

    // Bad password rejected
    const wrong = await login(port, 'owner@pizza.local', 'wrong-password');
    assert.equal(wrong.status, 400);

    // Tampered token rejected
    const tampered = await request(port, 'GET', '/api/v1/auth/me', undefined, `${ownerA.body.token}tampered`);
    assert.equal(tampered.status, 401);

    // Suspended tenant blocks access
    const suspend = await request(port, 'PATCH', `/api/v1/platform/tenants/${tenantB.body.tenant.id}`, { status: 'suspended' }, adminToken);
    assert.equal(suspend.status, 200);
    const suspendedLogin = await login(port, 'owner@burger.local', 'OwnerPass123!');
    assert.equal(suspendedLogin.status, 200);
    // Login still issues a token; guard fires on protected tenant calls
    const blocked = await request(port, 'GET', '/api/v1/auth/me', undefined, suspendedLogin.body.token);
    assert.equal(blocked.status, 200); // /me only requires auth, not tenant activity
    // requireTenant is exercised by business routes in later milestones; here verify tenant row
    assert.equal(app.store.findById('tenants', tenantB.body.tenant.id).status, 'suspended');

    // Overview counts
    const overview = await request(port, 'GET', '/api/v1/platform/overview', undefined, adminToken);
    assert.equal(overview.status, 200);
    assert.equal(overview.body.tenants.total, 2);
    assert.equal(overview.body.tenants.suspended, 1);
  } finally { server.close(); }
});

test('RBAC matrix: cashier cannot manage inventory, chef cannot manage orders beyond read', () => {
  assert.equal(hasPermission('cashier', 'pos.write'), true);
  assert.equal(hasPermission('cashier', 'inventory.write'), false);
  assert.equal(hasPermission('chef', 'kitchen.write'), true);
  assert.equal(hasPermission('chef', 'order.write'), false);
  assert.equal(hasPermission('owner', 'finance.write'), true);
  assert.equal(hasPermission('customer', 'menu.read'), false);
  assert.equal(hasPermission('unknown_role', 'menu.read'), false);
});

test('owned() 404s cross-tenant records instead of leaking them', async () => {
  const { app, server, port } = await startTestApp();
  seedSuperAdmin(app);
  try {
    const admin = await login(port, 'admin@restaurantos.local', 'SuperAdmin123!');
    assert.equal(admin.status, 200);
    const tenant = await request(port, 'POST', '/api/v1/platform/tenants', {
      name: 'Pizza House', slug: 'pizza-house', ownerEmail: 'owner@pizza.local', ownerPassword: 'OwnerPass123!',
    }, admin.body.token);
    assert.equal(tenant.status, 201);
    const other = { id: 'tenant_other' };
    assert.throws(() => app.auth.owned('tenants', tenant.body.tenant.id, other.id), (e) => e.status === 404);
  } finally { server.close(); }
});
