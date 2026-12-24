'use strict';
/**
 * Procurement (blueprint §9.4): suppliers, purchase orders, GRN
 * (goods-received note). Receiving a PO posts stock movements.
 * inventory is never edited by hand on receipt.
 */
const { newId, nowIso, requireFields, badRequest, paginate } = require('../../util');
const money = require('../../money');
const { recordMovement } = require('./inventory');

const ok = (body, status = 200) => ({ status, body });

function registerProcurementRoutes(router, { store, auth }) {
  router.post('/api/v1/suppliers', (req, ctx) => {
    const actor = auth.requirePermission(req, 'procurement.write');
    requireFields(ctx.body, ['name']);
    const supplier = store.insert('suppliers', {
      id: newId('supplier'), tenantId: actor.tenantId, name: ctx.body.name,
      contactName: ctx.body.contactName || null, phone: ctx.body.phone || null,
      email: ctx.body.email || null, address: ctx.body.address || null, createdAt: nowIso(),
    });
    store.save();
    return ok({ supplier }, 201);
  });

  router.get('/api/v1/suppliers', (req) => {
    const actor = auth.requireTenant(req);
    return ok(paginate(store.filter('suppliers', (s) => s.tenantId === actor.tenantId), req.query));
  });

  router.post('/api/v1/purchase-orders', (req, ctx) => {
    const actor = auth.requirePermission(req, 'procurement.write');
    requireFields(ctx.body, ['supplierId', 'branchId', 'lines']);
    auth.owned('suppliers', ctx.body.supplierId, actor.tenantId, 'Supplier');
    auth.owned('branches', ctx.body.branchId, actor.tenantId, 'Branch');
    if (!Array.isArray(ctx.body.lines) || ctx.body.lines.length === 0) throw badRequest('lines must be a non-empty array');
    const lines = ctx.body.lines.map((l) => {
      requireFields(l, ['ingredientId', 'qty', 'unitCostPaise']);
      auth.owned('ingredients', l.ingredientId, actor.tenantId, 'Ingredient');
      if (!(l.qty > 0)) throw badRequest('line qty must be > 0');
      return { ...l, unitCostPaise: money.assertPaise(l.unitCostPaise) };
    });
    const po = store.insert('purchaseOrders', {
      id: newId('po'), tenantId: actor.tenantId, supplierId: ctx.body.supplierId,
      branchId: ctx.body.branchId, status: 'DRAFT', lines,
      totalPaise: lines.reduce((s, l) => s + l.qty * l.unitCostPaise, 0),
      createdAt: nowIso(),
    });
    store.save();
    return ok({ purchaseOrder: po }, 201);
  });

  router.post('/api/v1/purchase-orders/:id/approve', (req, ctx) => {
    const actor = auth.requirePermission(req, 'procurement.write');
    const po = auth.owned('purchaseOrders', ctx.params.id, actor.tenantId, 'Purchase order');
    if (po.status !== 'DRAFT') throw badRequest(`PO is ${po.status}, not DRAFT`);
    store.update('purchaseOrders', po.id, { status: 'APPROVED', approvedAt: nowIso() });
    store.save();
    return ok({ purchaseOrder: store.findById('purchaseOrders', po.id) });
  });

  router.post('/api/v1/purchase-orders/:id/receive', (req, ctx) => {
    const actor = auth.requirePermission(req, 'procurement.write');
    const po = auth.owned('purchaseOrders', ctx.params.id, actor.tenantId, 'Purchase order');
    if (po.status !== 'APPROVED') throw badRequest(`PO is ${po.status}, not APPROVED. Approve before receiving`);
    for (const line of po.lines) {
      recordMovement(store, {
        tenantId: actor.tenantId, branchId: po.branchId, ingredientId: line.ingredientId,
        kind: 'purchase', qtyDelta: line.qty, reason: 'GRN', refId: po.id,
      });
    }
    store.update('purchaseOrders', po.id, { status: 'RECEIVED', receivedAt: nowIso() });
    store.save();
    return ok({ purchaseOrder: store.findById('purchaseOrders', po.id) });
  });

  router.get('/api/v1/purchase-orders', (req) => {
    const actor = auth.requireTenant(req);
    return ok(paginate(store.filter('purchaseOrders', (p) => p.tenantId === actor.tenantId), req.query));
  });
}

module.exports = { registerProcurementRoutes };
