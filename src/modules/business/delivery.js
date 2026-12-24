'use strict';
/**
 * Delivery & workforce (blueprint §8, §9.6): driver records, assignment
 * of delivery orders to drivers, assignment status tracking, and
 * shift rosters. Assignment reuses the M4 delivery state machine.
 */
const { newId, nowIso, requireFields, badRequest, paginate } = require('../../util');
const { moveOrder } = require('../orders/orders');

const ok = (body, status = 200) => ({ status, body });

function registerDeliveryRoutes(router, { store, auth }) {
  router.post('/api/v1/drivers', (req, ctx) => {
    const actor = auth.requirePermission(req, 'delivery.write');
    requireFields(ctx.body, ['name', 'phone']);
    const driver = store.insert('drivers', {
      id: newId('driver'), tenantId: actor.tenantId, name: ctx.body.name,
      phone: ctx.body.phone, vehicleNumber: ctx.body.vehicleNumber || null,
      status: 'available', createdAt: nowIso(),
    });
    store.save();
    return ok({ driver }, 201);
  });

  router.get('/api/v1/drivers', (req) => {
    const actor = auth.requireTenant(req);
    return ok(paginate(store.filter('drivers', (d) => d.tenantId === actor.tenantId), req.query));
  });

  // Assign a delivery order to a driver. The order's delivery machine
  // must be UNASSIGNED; assignment moves it to ASSIGNED atomically.
  router.post('/api/v1/delivery/assign', (req, ctx) => {
    const actor = auth.requirePermission(req, 'delivery.write');
    requireFields(ctx.body, ['orderId', 'driverId']);
    const order = auth.owned('orders', ctx.body.orderId, actor.tenantId, 'Order');
    const driver = auth.owned('drivers', ctx.body.driverId, actor.tenantId, 'Driver');
    if (order.fulfilmentType !== 'delivery') throw badRequest('Order is not a delivery order');
    if (order.deliveryStatus !== 'UNASSIGNED') throw badRequest(`Delivery status is ${order.deliveryStatus}, not UNASSIGNED`);
    if (driver.status !== 'available') throw badRequest(`Driver is ${driver.status}`);

    const assignment = store.insert('assignments', {
      id: newId('assignment'), tenantId: actor.tenantId, orderId: order.id,
      driverId: driver.id, status: 'ASSIGNED', createdAt: nowIso(),
    });
    moveOrder({ store, auth, actor, orderId: order.id, machine: 'delivery', next: 'ASSIGNED' });
    store.update('drivers', driver.id, { status: 'on_delivery' });
    store.save();
    return ok({ assignment, order: store.findById('orders', order.id) }, 201);
  });

  router.post('/api/v1/delivery/complete', (req, ctx) => {
    const actor = auth.requirePermission(req, 'delivery.write');
    requireFields(ctx.body, ['orderId']);
    const order = auth.owned('orders', ctx.body.orderId, actor.tenantId, 'Order');
    if (order.deliveryStatus !== 'PICKED_UP') throw badRequest(`Delivery status is ${order.deliveryStatus}, not PICKED_UP`);
    const assignment = store.find('assignments', (a) => a.orderId === order.id && a.status === 'ASSIGNED');
    if (assignment) store.update('assignments', assignment.id, { status: 'DELIVERED', completedAt: nowIso() });
    moveOrder({ store, auth, actor, orderId: order.id, machine: 'delivery', next: 'DELIVERED' });
    if (assignment) store.update('drivers', assignment.driverId, { status: 'available' });
    store.save();
    return ok({ order: store.findById('orders', order.id) });
  });

  router.post('/api/v1/delivery/fail', (req, ctx) => {
    const actor = auth.requirePermission(req, 'delivery.write');
    requireFields(ctx.body, ['orderId']);
    const order = auth.owned('orders', ctx.body.orderId, actor.tenantId, 'Order');
    if (!['PICKED_UP', 'ASSIGNED'].includes(order.deliveryStatus)) {
      throw badRequest(`Delivery status is ${order.deliveryStatus}, cannot fail`);
    }
    const assignment = store.find('assignments', (a) => a.orderId === order.id && a.status === 'ASSIGNED');
    if (assignment) {
      store.update('assignments', assignment.id, { status: 'FAILED', failedAt: nowIso() });
      store.update('drivers', assignment.driverId, { status: 'available' });
    }
    moveOrder({ store, auth, actor, orderId: order.id, machine: 'delivery', next: 'FAILED' });
    store.save();
    return ok({ order: store.findById('orders', order.id) });
  });

  router.get('/api/v1/delivery/assignments', (req) => {
    const actor = auth.requireTenant(req);
    return ok(paginate(store.filter('assignments', (a) => a.tenantId === actor.tenantId), req.query));
  });

  // Workforce: roster entries (who, where, when). Shifts themselves are
  // POS cashier shifts in M5; this is the staffing plan.
  router.post('/api/v1/staff/roster', (req, ctx) => {
    const actor = auth.requirePermission(req, 'staff.write');
    requireFields(ctx.body, ['branchId', 'memberId', 'date', 'role']);
    auth.owned('branches', ctx.body.branchId, actor.tenantId, 'Branch');
    const entry = store.insert('sessions', {
      id: newId('roster'), tenantId: actor.tenantId, branchId: ctx.body.branchId,
      memberId: ctx.body.memberId, date: ctx.body.date, role: ctx.body.role,
      startTime: ctx.body.startTime || '09:00', endTime: ctx.body.endTime || '17:00',
      kind: 'roster', createdAt: nowIso(),
    });
    store.save();
    return ok({ roster: entry }, 201);
  });
}

module.exports = { registerDeliveryRoutes };
