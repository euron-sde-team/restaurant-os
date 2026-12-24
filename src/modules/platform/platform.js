'use strict';
/**
 * Platform (Super Admin) module + auth endpoints.
 *
 * Every route here is super-admin only except login/me. Tenant creation
 * also creates the owner account and membership atomically; suspending a
 * tenant blocks all tenant access because requireTenant checks status.
 */
const { newId, nowIso, requireFields, badRequest, paginate, notFound, conflict } = require('../../util');
const { hashPassword, verifyPassword } = require('../auth/passwords');
const { ROLES } = require('../auth/permissions');

const ok = (body, status = 200) => ({ status, body });

function registerPlatformRoutes(router, { store, auth }) {
  // ---- Auth -------------------------------------------------------------
  router.post('/api/v1/auth/login', (req, ctx) => {
    requireFields(ctx.body, ['email', 'password']);
    const user = store.find('users', (u) => u.email === ctx.body.email);
    if (!user || !verifyPassword(ctx.body.password, user.passwordHash)) {
      throw badRequest('Invalid email or password');
    }
    if (user.status !== 'active') throw badRequest('Account is not active');
    if (user.mustChangePassword) return ok({ error: 'PASSWORD_CHANGE_REQUIRED' }, 403);

    if (user.isSuperAdmin) {
      return ok({ token: auth.issueToken(user, { role: 'super_admin' }), user: publicUser(user) });
    }

    const memberships = store.filter('memberships', (m) => m.userId === user.id);
    let membership = null;
    if (ctx.body.tenantId) {
      membership = memberships.find((m) => m.tenantId === ctx.body.tenantId);
      if (!membership) throw badRequest('User is not a member of this tenant');
    } else if (memberships.length === 1) {
      membership = memberships[0];
    } else {
      return ok({ error: 'TENANT_REQUIRED', memberships: memberships.map((m) => ({ tenantId: m.tenantId, role: m.role })) }, 200);
    }
    return ok({
      token: auth.issueToken(user, { tenantId: membership.tenantId, role: membership.role, branchId: membership.branchId }),
      user: publicUser(user),
      tenantId: membership.tenantId,
      role: membership.role,
    });
  });

  router.get('/api/v1/auth/me', (req) => {
    const ctx = auth.requireAuth(req);
    const tenant = ctx.tenantId ? store.findById('tenants', ctx.tenantId) : null;
    return ok({ user: publicUser(ctx.user), tenantId: ctx.tenantId, role: ctx.role, branchId: ctx.branchId, tenant: tenant ? { id: tenant.id, name: tenant.name, slug: tenant.slug } : null });
  });

  // ---- Super Admin ------------------------------------------------------
  router.get('/api/v1/platform/overview', (req) => {
    auth.requireSuperAdmin(req);
    return ok({
      tenants: { total: store.all('tenants').length, active: store.all('tenants').filter((t) => t.status === 'active').length, suspended: store.all('tenants').filter((t) => t.status === 'suspended').length },
      branches: store.all('branches').length,
      users: store.all('users').length,
      orders: store.all('orders').length,
      grossOrderValuePaise: store.all('orders').reduce((s, o) => s + (o.totalPaise || 0), 0),
    });
  });

  router.get('/api/v1/platform/plans', (req) => {
    auth.requireSuperAdmin(req);
    return ok(paginate(store.all('plans'), req.query));
  });

  router.post('/api/v1/platform/plans', (req, ctx) => {
    const actor = auth.requireSuperAdmin(req);
    requireFields(ctx.body, ['name', 'monthlyPricePaise', 'limits']);
    if (store.find('plans', (p) => p.name === ctx.body.name)) throw conflict(`Plan "${ctx.body.name}" already exists`);
    const plan = store.insert('plans', {
      id: newId('plan'), name: ctx.body.name, monthlyPricePaise: ctx.body.monthlyPricePaise,
      limits: ctx.body.limits, features: ctx.body.features || [], createdAt: nowIso(),
    });
    store.save();
    auth.audit(actor, 'plan.create', plan.id, { name: plan.name });
    return ok({ plan }, 201);
  });

  router.patch('/api/v1/platform/plans/:id', (req, ctx) => {
    const actor = auth.requireSuperAdmin(req);
    const plan = store.findById('plans', ctx.params.id);
    if (!plan) throw notFound('Plan');
    const patch = {};
    for (const key of ['name', 'monthlyPricePaise', 'limits', 'features']) if (ctx.body[key] !== undefined) patch[key] = ctx.body[key];
    store.update('plans', plan.id, patch);
    store.save();
    auth.audit(actor, 'plan.update', plan.id, patch);
    return ok({ plan: store.findById('plans', plan.id) });
  });

  router.get('/api/v1/platform/tenants', (req) => {
    auth.requireSuperAdmin(req);
    return ok(paginate(store.all('tenants'), req.query));
  });

  router.post('/api/v1/platform/tenants', (req, ctx) => {
    const actor = auth.requireSuperAdmin(req);
    requireFields(ctx.body, ['name', 'slug', 'ownerEmail', 'ownerPassword']);
    if (!ROLES.includes('owner')) throw badRequest('Invalid role');
    if (store.find('tenants', (t) => t.slug === ctx.body.slug)) throw conflict(`Slug "${ctx.body.slug}" is taken`);
    if (store.find('users', (u) => u.email === ctx.body.ownerEmail)) throw conflict('Owner email already registered');
    const tenant = store.insert('tenants', {
      id: newId('tenant'), name: ctx.body.name, slug: ctx.body.slug, status: 'active',
      planId: ctx.body.planId || null, currency: ctx.body.currency || 'INR',
      taxConfig: ctx.body.taxConfig || { gstPercent: 5 }, createdAt: nowIso(),
    });
    const owner = auth.createUser({
      email: ctx.body.ownerEmail, name: ctx.body.ownerName || ctx.body.ownerEmail,
      passwordHash: hashPassword(ctx.body.ownerPassword),
    });
    auth.addMembership({ userId: owner.id, tenantId: tenant.id, role: 'owner' });
    store.save();
    auth.audit(actor, 'tenant.create', tenant.id, { name: tenant.name, slug: tenant.slug, owner: owner.email });
    return ok({ tenant, owner: publicUser(owner) }, 201);
  });

  router.get('/api/v1/platform/tenants/:id', (req, ctx) => {
    auth.requireSuperAdmin(req);
    const tenant = store.findById('tenants', ctx.params.id);
    if (!tenant) throw notFound('Tenant');
    return ok({ tenant, subscription: store.find('subscriptions', (s) => s.tenantId === tenant.id) || null });
  });

  router.patch('/api/v1/platform/tenants/:id', (req, ctx) => {
    const actor = auth.requireSuperAdmin(req);
    const tenant = store.findById('tenants', ctx.params.id);
    if (!tenant) throw notFound('Tenant');
    if (ctx.body.status && !['active', 'suspended'].includes(ctx.body.status)) throw badRequest('status must be active or suspended');
    const patch = {};
    for (const key of ['name', 'status', 'currency', 'taxConfig']) if (ctx.body[key] !== undefined) patch[key] = ctx.body[key];
    store.update('tenants', tenant.id, patch);
    store.save();
    auth.audit(actor, 'tenant.update', tenant.id, patch);
    return ok({ tenant: store.findById('tenants', tenant.id) });
  });

  router.post('/api/v1/platform/tenants/:id/subscription', (req, ctx) => {
    const actor = auth.requireSuperAdmin(req);
    requireFields(ctx.body, ['planId']);
    const tenant = store.findById('tenants', ctx.params.id);
    if (!tenant) throw notFound('Tenant');
    if (!store.findById('plans', ctx.body.planId)) throw notFound('Plan');
    const existing = store.find('subscriptions', (s) => s.tenantId === tenant.id);
    const sub = existing
      ? store.update('subscriptions', existing.id, { planId: ctx.body.planId, status: 'active', updatedAt: nowIso() })
      : store.insert('subscriptions', { id: newId('sub'), tenantId: tenant.id, planId: ctx.body.planId, status: 'active', createdAt: nowIso() });
    store.update('tenants', tenant.id, { planId: ctx.body.planId });
    store.save();
    auth.audit(actor, 'subscription.assign', tenant.id, { planId: ctx.body.planId });
    return ok({ subscription: sub }, existing ? 200 : 201);
  });

  router.get('/api/v1/platform/audit-logs', (req) => {
    auth.requireSuperAdmin(req);
    const logs = [...store.all('auditLogs')].reverse();
    return ok(paginate(req.query.tenantId ? logs.filter((l) => l.tenantId === req.query.tenantId) : logs, req.query));
  });
}

function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name, status: user.status };
}

module.exports = { registerPlatformRoutes };
