'use strict';
/**
 * Inventory (blueprint §9). Stock is an append-only ledger of
 * StockMovements; ingredient balances are derived from it. Recipe
 * deduction runs when an order is accepted, exactly once per order
 * (idempotency key), and never lets stock go below zero.
 */
const { newId, nowIso, requireFields, badRequest, paginate } = require('../../util');

const ok = (body, status = 200) => ({ status, body });

/** Balance for one ingredient at one branch, derived from the ledger. */
function ingredientBalance(store, tenantId, branchId, ingredientId) {
  return store.filter('stockMovements', (m) => m.tenantId === tenantId && m.branchId === branchId && m.ingredientId === ingredientId)
    .reduce((sum, m) => sum + m.qtyDelta, 0);
}

function recordMovement(store, { tenantId, branchId, ingredientId, kind, qtyDelta, reason, refId }) {
  const movement = store.insert('stockMovements', {
    id: newId('sm'), tenantId, branchId, ingredientId, kind, qtyDelta,
    reason: reason || null, refId: refId || null, createdAt: nowIso(),
  });
  return movement;
}

function deductForOrder({ store, order }) {
  // Idempotent: one deduction pass per order, forever.
  if (store.find('idempotencyKeys', (k) => k.key === `inventory:${order.id}`)) return { alreadyDeducted: true };
  store.insert('idempotencyKeys', { id: newId('idem'), key: `inventory:${order.id}`, createdAt: nowIso() });

  let deducted = 0;
  for (const line of order.lines) {
    const recipe = store.find('recipes', (r) => r.menuItemId === line.menuItemId);
    if (!recipe) continue;
    for (const component of recipe.components) {
      const qtyNeeded = component.qtyPerUnit * line.qty;
      const balance = ingredientBalance(store, order.tenantId, order.branchId, component.ingredientId);
      if (qtyNeeded > balance) {
        throw badRequest(`Insufficient stock: ingredient ${component.ingredientId} needs ${qtyNeeded}, has ${balance}`);
      }
      recordMovement(store, {
        tenantId: order.tenantId, branchId: order.branchId, ingredientId: component.ingredientId,
        kind: 'usage', qtyDelta: -qtyNeeded, reason: 'order', refId: order.id,
      });
      deducted++;
    }
  }
  store.save();
  return { deducted };
}

function registerInventoryRoutes(router, { store, auth }) {
  router.post('/api/v1/inventory/ingredients', (req, ctx) => {
    const actor = auth.requirePermission(req, 'inventory.write');
    requireFields(ctx.body, ['name', 'unit']);
    const ingredient = store.insert('ingredients', {
      id: newId('ing'), tenantId: actor.tenantId, name: ctx.body.name, unit: ctx.body.unit,
      lowStockThreshold: ctx.body.lowStockThreshold ?? 0, createdAt: nowIso(),
    });
    store.save();
    return ok({ ingredient }, 201);
  });

  router.get('/api/v1/inventory/ingredients', (req) => {
    const actor = auth.requireTenant(req);
    const ingredients = store.filter('ingredients', (i) => i.tenantId === actor.tenantId);
    return ok(paginate(ingredients.map((i) => ({
      ...i,
      balances: store.filter('stockMovements', (m) => m.ingredientId === i.id)
        .reduce((acc, m) => { acc[m.branchId] = (acc[m.branchId] || 0) + m.qtyDelta; return acc; }, {}),
    })), req.query));
  });

  router.post('/api/v1/inventory/movements', (req, ctx) => {
    const actor = auth.requirePermission(req, 'inventory.write');
    requireFields(ctx.body, ['branchId', 'ingredientId', 'kind', 'qtyDelta']);
    auth.owned('branches', ctx.body.branchId, actor.tenantId, 'Branch');
    auth.owned('ingredients', ctx.body.ingredientId, actor.tenantId, 'Ingredient');
    if (typeof ctx.body.qtyDelta !== 'number' || ctx.body.qtyDelta === 0) throw badRequest('qtyDelta must be a non-zero number');
    const movement = recordMovement(store, {
      tenantId: actor.tenantId, branchId: ctx.body.branchId, ingredientId: ctx.body.ingredientId,
      kind: ctx.body.kind, qtyDelta: ctx.body.qtyDelta, reason: ctx.body.reason,
    });
    store.save();
    return ok({ movement }, 201);
  });

  router.post('/api/v1/inventory/recipes', (req, ctx) => {
    const actor = auth.requirePermission(req, 'inventory.write');
    requireFields(ctx.body, ['menuItemId', 'components']);
    auth.owned('menuItems', ctx.body.menuItemId, actor.tenantId, 'Menu item');
    if (!Array.isArray(ctx.body.components) || ctx.body.components.length === 0) {
      throw badRequest('components must be a non-empty array');
    }
    for (const c of ctx.body.components) {
      if (!c.ingredientId || !(c.qtyPerUnit > 0)) throw badRequest('each component needs ingredientId and qtyPerUnit > 0');
      auth.owned('ingredients', c.ingredientId, actor.tenantId, 'Ingredient');
    }
    // One recipe per menu item: replace if it already exists.
    const existing = store.find('recipes', (r) => r.menuItemId === ctx.body.menuItemId);
    if (existing) store.remove('recipes', existing.id);
    const recipe = store.insert('recipes', {
      id: newId('recipe'), tenantId: actor.tenantId, menuItemId: ctx.body.menuItemId,
      components: ctx.body.components, createdAt: nowIso(),
    });
    store.save();
    return ok({ recipe }, 201);
  });

  router.post('/api/v1/inventory/orders/:id/deduct', (req, ctx) => {
    const actor = auth.requirePermission(req, 'inventory.write');
    const order = auth.owned('orders', ctx.params.id, actor.tenantId, 'Order');
    const result = deductForOrder({ store, order });
    return ok({ orderId: order.id, ...result });
  });

  router.get('/api/v1/inventory/low-stock', (req) => {
    const actor = auth.requireTenant(req);
    const out = [];
    for (const ing of store.filter('ingredients', (i) => i.tenantId === actor.tenantId)) {
      if (!ing.lowStockThreshold) continue;
      const balances = {};
      for (const m of store.filter('stockMovements', (x) => x.ingredientId === ing.id)) {
        balances[m.branchId] = (balances[m.branchId] || 0) + m.qtyDelta;
      }
      for (const [branchId, balance] of Object.entries(balances)) {
        if (balance < ing.lowStockThreshold) out.push({ ingredientId: ing.id, name: ing.name, branchId, balance, threshold: ing.lowStockThreshold });
      }
    }
    return ok({ items: out });
  });
}

module.exports = { registerInventoryRoutes, ingredientBalance, recordMovement, deductForOrder };
