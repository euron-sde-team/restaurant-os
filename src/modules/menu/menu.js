'use strict';
/**
 * Menu module: branches, categories, menu items (variants/add-ons/
 * ingredients for recipes), and cart pricing. Public read endpoints
 * (customer browsing) require a tenant token; writes require menu.write.
 */
const { newId, nowIso, requireFields, badRequest, notFound, paginate, isObject } = require('../../util');
const money = require('../../money');
const { priceLine, priceCart } = require('./pricing');

const ok = (body, status = 200) => ({ status, body });

function registerMenuRoutes(router, { store, auth }) {
  // ---- Branches ---------------------------------------------------------
  router.post('/api/v1/branches', (req, ctx) => {
    const actor = auth.requirePermission(req, 'tenant.write');
    requireFields(ctx.body, ['name', 'address']);
    const branch = store.insert('branches', {
      id: newId('branch'), tenantId: actor.tenantId, name: ctx.body.name, address: ctx.body.address,
      phone: ctx.body.phone || null, deliveryRadiusKm: ctx.body.deliveryRadiusKm ?? 5,
      deliveryFeePaise: money.assertPaise(ctx.body.deliveryFeePaise ?? 0, 'deliveryFeePaise'),
      freeDeliveryAbovePaise: ctx.body.freeDeliveryAbovePaise ?? null,
      openingHours: ctx.body.openingHours || null, status: 'active', createdAt: nowIso(),
    });
    store.save();
    return ok({ branch }, 201);
  });

  router.get('/api/v1/branches', (req) => {
    const actor = auth.requireTenant(req);
    const branches = store.filter('branches', (b) => b.tenantId === actor.tenantId);
    return ok(paginate(branches, req.query));
  });

  router.get('/api/v1/branches/:id', (req, ctx) => {
    const actor = auth.requireTenant(req);
    return ok({ branch: auth.owned('branches', ctx.params.id, actor.tenantId, 'Branch') });
  });

  // ---- Categories -------------------------------------------------------
  router.post('/api/v1/menu/categories', (req, ctx) => {
    const actor = auth.requirePermission(req, 'menu.write');
    requireFields(ctx.body, ['name']);
    const category = store.insert('categories', {
      id: newId('category'), tenantId: actor.tenantId, branchId: ctx.body.branchId || null,
      name: ctx.body.name, sortOrder: ctx.body.sortOrder ?? 0, isAvailable: ctx.body.isAvailable !== false,
      createdAt: nowIso(),
    });
    store.save();
    return ok({ category }, 201);
  });

  router.get('/api/v1/menu/categories', (req) => {
    const actor = auth.requireTenant(req);
    let cats = store.filter('categories', (c) => c.tenantId === actor.tenantId);
    if (req.query.branchId) cats = cats.filter((c) => c.branchId === req.query.branchId || !c.branchId);
    return ok(paginate(cats, req.query));
  });

  // ---- Menu items -------------------------------------------------------
  router.post('/api/v1/menu/items', (req, ctx) => {
    const actor = auth.requirePermission(req, 'menu.write');
    requireFields(ctx.body, ['categoryId', 'name', 'pricePaise']);
    auth.owned('categories', ctx.body.categoryId, actor.tenantId, 'Category');
    if (ctx.body.branchId) auth.owned('branches', ctx.body.branchId, actor.tenantId, 'Branch');
    const item = store.insert('menuItems', {
      id: newId('item'), tenantId: actor.tenantId, categoryId: ctx.body.categoryId,
      branchId: ctx.body.branchId || null, name: ctx.body.name,
      description: ctx.body.description || '', pricePaise: money.assertPaise(ctx.body.pricePaise),
      veg: ctx.body.veg !== false, allergens: ctx.body.allergens || [],
      prepTimeMinutes: ctx.body.prepTimeMinutes ?? 15,
      variants: Array.isArray(ctx.body.variants) ? ctx.body.variants : [],
      addOns: Array.isArray(ctx.body.addOns) ? ctx.body.addOns : [],
      station: ctx.body.station || 'main',
      isPopular: !!ctx.body.isPopular, isAvailable: ctx.body.isAvailable !== false,
      createdAt: nowIso(),
    });
    store.save();
    return ok({ item }, 201);
  });

  router.get('/api/v1/menu/items', (req) => {
    const actor = auth.requireTenant(req);
    let items = store.filter('menuItems', (i) => i.tenantId === actor.tenantId);
    if (req.query.categoryId) items = items.filter((i) => i.categoryId === req.query.categoryId);
    if (req.query.branchId) items = items.filter((i) => i.branchId === req.query.branchId || !i.branchId);
    if (req.query.available === 'true') items = items.filter((i) => i.isAvailable);
    return ok(paginate(items, req.query));
  });

  router.get('/api/v1/menu/items/:id', (req, ctx) => {
    const actor = auth.requireTenant(req);
    return ok({ item: auth.owned('menuItems', ctx.params.id, actor.tenantId, 'Menu item') });
  });

  router.patch('/api/v1/menu/items/:id', (req, ctx) => {
    const actor = auth.requirePermission(req, 'menu.write');
    const item = auth.owned('menuItems', ctx.params.id, actor.tenantId, 'Menu item');
    const patch = {};
    for (const key of ['name', 'description', 'veg', 'allergens', 'prepTimeMinutes', 'variants', 'addOns', 'station', 'isPopular', 'isAvailable']) {
      if (ctx.body[key] !== undefined) patch[key] = ctx.body[key];
    }
    if (ctx.body.pricePaise !== undefined) patch.pricePaise = money.assertPaise(ctx.body.pricePaise);
    store.update('menuItems', item.id, patch);
    store.save();
    return ok({ item: store.findById('menuItems', item.id) });
  });

  // ---- Cart pricing (stateless; checkout in M4 consumes this) -----------
  router.post('/api/v1/cart/price', (req, ctx) => {
    const actor = auth.requireTenant(req);
    if (!isObject(ctx.body) || !Array.isArray(ctx.body.items)) throw badRequest('items array required');
    if (ctx.body.items.length === 0) throw badRequest('Cart must have at least one item');
    const branch = ctx.body.branchId ? auth.owned('branches', ctx.body.branchId, actor.tenantId, 'Branch') : null;
    const lines = ctx.body.items.map((entry) => {
      requireFields(entry, ['menuItemId']);
      const item = auth.owned('menuItems', entry.menuItemId, actor.tenantId, 'Menu item');
      if (!item.isAvailable) throw badRequest(`Item "${item.name}" is unavailable`);
      return priceLine(item, entry);
    });
    const summary = priceCart(lines, {
      discountPercent: ctx.body.discountPercent || 0,
      taxPercent: ctx.body.taxPercent ?? (store.findById('tenants', actor.tenantId)?.taxConfig?.gstPercent ?? 5),
      deliveryFeePaise: ctx.body.deliveryFeePaise ?? branch?.deliveryFeePaise ?? 0,
      freeDeliveryAbovePaise: ctx.body.freeDeliveryAbovePaise ?? branch?.freeDeliveryAbovePaise ?? null,
    });
    return ok({ summary });
  });
}

module.exports = { registerMenuRoutes };
