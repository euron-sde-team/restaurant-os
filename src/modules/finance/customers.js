'use strict';
/**
 * CRM, loyalty and coupons (blueprint sections 11.3 to 11.5).
 * - Loyalty: 1 point per ₹100 spent; 100 points = ₹100 off.
 * - Coupons: percent or fixed, expiry and usage limits; validate()
 *   returns the discount for a given cart total, without mutating state.
 */
const { newId, nowIso, requireFields, badRequest, paginate } = require('../../util');
const money = require('../../money');

const ok = (body, status = 200) => ({ status, body });

const POINTS_PER_100_RUPEES = 1;
const POINTS_FOR_100_RUPEES_OFF = 100;

function registerCustomerRoutes(router, { store, auth }) {
  router.post('/api/v1/customers', (req, ctx) => {
    const actor = auth.requirePermission(req, 'customer.write');
    requireFields(ctx.body, ['name', 'phone']);
    if (store.find('customers', (c) => c.tenantId === actor.tenantId && c.phone === ctx.body.phone)) {
      throw badRequest('Customer already exists for this phone');
    }
    const customer = store.insert('customers', {
      id: newId('customer'), tenantId: actor.tenantId, name: ctx.body.name,
      phone: ctx.body.phone, email: ctx.body.email || null,
      createdAt: nowIso(),
    });
    store.insert('loyaltyAccounts', { id: newId('loyalty'), tenantId: actor.tenantId, customerId: customer.id, points: 0, lifetimeSpentPaise: 0 });
    store.save();
    return ok({ customer }, 201);
  });

  router.get('/api/v1/customers', (req) => {
    const actor = auth.requireTenant(req);
    return ok(paginate(store.filter('customers', (c) => c.tenantId === actor.tenantId), req.query));
  });

  // Loyalty accrual on completed orders (idempotent per order).
  router.post('/api/v1/customers/:id/loyalty/accrue', (req, ctx) => {
    const actor = auth.requirePermission(req, 'customer.write');
    const customer = auth.owned('customers', ctx.params.id, actor.tenantId, 'Customer');
    requireFields(ctx.body, ['orderId']);
    const order = auth.owned('orders', ctx.body.orderId, actor.tenantId, 'Order');
    if (order.status !== 'COMPLETED') throw badRequest(`Order is ${order.status}, not COMPLETED`);
    if (store.find('idempotencyKeys', (k) => k.key === `loyalty:${order.id}`)) {
      return { status: 200, body: { alreadyAccrued: true } };
    }
    store.insert('idempotencyKeys', { id: newId('idem'), key: `loyalty:${order.id}`, createdAt: nowIso() });
    const account = store.find('loyaltyAccounts', (l) => l.customerId === customer.id);
    const earned = Math.floor(order.totalPaise / 10000) * POINTS_PER_100_RUPEES; // ₹100 = 10000 paise
    store.update('loyaltyAccounts', account.id, {
      points: account.points + earned, lifetimeSpentPaise: account.lifetimeSpentPaise + order.totalPaise,
    });
    store.save();
    return ok({ account: store.findById('loyaltyAccounts', account.id), earned });
  });

  router.post('/api/v1/coupons', (req, ctx) => {
    const actor = auth.requirePermission(req, 'customer.write');
    requireFields(ctx.body, ['code', 'type', 'value']);
    if (!['percent', 'fixed'].includes(ctx.body.type)) throw badRequest('type must be percent or fixed');
    if (ctx.body.type === 'percent' && !(ctx.body.value > 0 && ctx.body.value <= 100)) throw badRequest('percent value must be 1 to 100');
    if (ctx.body.type === 'fixed') money.assertPaise(ctx.body.value, 'value');
    const coupon = store.insert('coupons', {
      id: newId('coupon'), tenantId: actor.tenantId, code: String(ctx.body.code).toUpperCase(),
      type: ctx.body.type, value: ctx.body.value, minOrderPaise: ctx.body.minOrderPaise ?? 0,
      expiresAt: ctx.body.expiresAt || null, maxUses: ctx.body.maxUses ?? null,
      uses: 0, active: true, createdAt: nowIso(),
    });
    store.save();
    return ok({ coupon }, 201);
  });

  router.post('/api/v1/coupons/:code/validate', (req, ctx) => {
    const actor = auth.requireTenant(req);
    requireFields(ctx.body, ['cartTotalPaise']);
    const coupon = store.find('coupons', (c) => c.tenantId === actor.tenantId && c.code === String(ctx.params.code).toUpperCase());
    if (!coupon) throw badRequest(`Unknown coupon: ${ctx.params.code}`);
    if (!coupon.active) throw badRequest('Coupon is inactive');
    if (coupon.expiresAt && Date.parse(coupon.expiresAt) < Date.now()) throw badRequest('Coupon has expired');
    if (coupon.maxUses !== null && coupon.uses >= coupon.maxUses) throw badRequest('Coupon usage limit reached');
    const total = money.assertPaise(ctx.body.cartTotalPaise);
    if (total < coupon.minOrderPaise) throw badRequest(`Coupon requires a minimum order of ${coupon.minOrderPaise} paise`);
    const discountPaise = coupon.type === 'percent'
      ? money.percent(total, coupon.value)
      : Math.min(coupon.value, total);
    return ok({ coupon, discountPaise });
  });

  router.post('/api/v1/coupons/:code/redeem', (req, ctx) => {
    const actor = auth.requirePermission(req, 'customer.write');
    const coupon = store.find('coupons', (c) => c.tenantId === actor.tenantId && c.code === String(ctx.params.code).toUpperCase());
    if (!coupon) throw badRequest(`Unknown coupon: ${ctx.params.code}`);
    if (coupon.maxUses !== null && coupon.uses >= coupon.maxUses) throw badRequest('Coupon usage limit reached');
    store.update('coupons', coupon.id, { uses: coupon.uses + 1 });
    store.save();
    return ok({ coupon: store.findById('coupons', coupon.id) });
  });

  router.get('/api/v1/customers/:id/history', (req, ctx) => {
    const actor = auth.requireTenant(req);
    const customer = auth.owned('customers', ctx.params.id, actor.tenantId, 'Customer');
    const orders = store.filter('orders', (o) => o.tenantId === actor.tenantId && o.customerId === customer.id);
    return ok({ customer, orders, totalSpentPaise: orders.filter((o) => o.status === 'COMPLETED').reduce((s, o) => s + o.totalPaise, 0) });
  });
}

module.exports = { registerCustomerRoutes, POINTS_PER_100_RUPEES, POINTS_FOR_100_RUPEES_OFF };
