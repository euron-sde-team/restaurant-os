'use strict';
/**
 * Auth + tenancy guards.
 *
 * Tenant context comes ONLY from a verified token (or from a super-admin
 * action). Handlers call `requireAuth`, `requireTenant`, `requirePermission`
 * Never read `body.tenantId` as authority. Every scoped lookup goes
 * through `owned()` so a record belonging to another tenant 404s instead
 * of leaking its existence.
 */
const { unauthorized, forbidden, notFound, badRequest, newId, nowIso } = require('../../util');
const { hasPermission } = require('./permissions');
const { signToken, verifyToken } = require('./tokens');

function buildAuth({ store, config }) {
  function authenticate(req) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw unauthorized();
    const payload = verifyToken(token, config.jwtSecret);
    const user = store.findById('users', payload.userId);
    if (!user || user.status !== 'active') throw unauthorized('User is not active');
    return { user, claims: payload };
  }

  function requireAuth(req) {
    const auth = authenticate(req);
    const membership = auth.claims.tenantId
      ? store.find('memberships', (m) => m.userId === auth.user.id && m.tenantId === auth.claims.tenantId)
      : null;
    return {
      user: auth.user,
      tenantId: auth.claims.tenantId || null,
      role: membership ? membership.role : (auth.claims.role || null),
      branchId: auth.claims.branchId || null,
      isSuperAdmin: auth.claims.role === 'super_admin',
    };
  }

  function requireSuperAdmin(req) {
    const ctx = requireAuth(req);
    if (!ctx.isSuperAdmin) throw forbidden('Super Admin access required');
    return ctx;
  }

  function requireTenant(req) {
    const ctx = requireAuth(req);
    if (ctx.isSuperAdmin) return ctx; // super admin acts across tenants, audited
    if (!ctx.tenantId) throw forbidden('Tenant context required');
    const tenant = store.findById('tenants', ctx.tenantId);
    if (!tenant || tenant.status !== 'active') throw forbidden('Tenant is not active');
    return ctx;
  }

  function requirePermission(req, permission) {
    const ctx = requireTenant(req);
    if (ctx.isSuperAdmin) return ctx;
    if (!hasPermission(ctx.role, permission)) throw forbidden(`Missing permission: ${permission}`);
    return ctx;
  }

  /** Find a record and prove it belongs to this tenant. */
  function owned(coll, id, tenantId, what = 'Resource') {
    const rec = store.findById(coll, id);
    if (!rec || rec.tenantId !== tenantId) throw notFound(what);
    return rec;
  }

  function audit(actor, action, target, details = {}) {
    return store.insert('auditLogs', {
      id: newId('audit'), actorId: actor.user.id, actorEmail: actor.user.email,
      tenantId: actor.tenantId || null, action, target, details,
      ip: actor.ip || null, createdAt: nowIso(),
    });
  }

  function issueToken(user, extra = {}) {
    return signToken({ userId: user.id, email: user.email, ...extra }, config.jwtSecret);
  }

  function createUser({ email, passwordHash, name, status = 'active', mustChangePassword = false }) {
    if (store.find('users', (u) => u.email === email)) throw badRequest('Email already registered');
    return store.insert('users', {
      id: newId('user'), email, name, passwordHash, status,
      mustChangePassword, createdAt: nowIso(),
    });
  }

  function addMembership({ userId, tenantId, role, branchId = null }) {
    if (store.find('memberships', (m) => m.userId === userId && m.tenantId === tenantId)) {
      throw badRequest('User is already a member of this tenant');
    }
    return store.insert('memberships', { id: newId('membership'), userId, tenantId, role, branchId, createdAt: nowIso() });
  }

  return {
    authenticate, requireAuth, requireSuperAdmin, requireTenant, requirePermission,
    owned, audit, issueToken, createUser, addMembership,
  };
}

module.exports = { buildAuth, hashPassword: require('./passwords').hashPassword, verifyPassword: require('./passwords').verifyPassword };
