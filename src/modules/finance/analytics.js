'use strict';
/**
 * Analytics (blueprint §11): revenue, order counts, best sellers,
 * channel mix, hourly demand. All computed from the order ledger.
 * no separate analytics store, so numbers always agree with finance.
 */
const { paginate } = require('../../util');

const ok = (body, status = 200) => ({ status, body });

function registerAnalyticsRoutes(router, { store, auth }) {
  router.get('/api/v1/analytics/overview', (req) => {
    const actor = auth.requirePermission(req, 'analytics.read');
    const orders = store.filter('orders', (o) => o.tenantId === actor.tenantId);
    const completed = orders.filter((o) => o.status === 'COMPLETED');
    return ok({
      totalOrders: orders.length,
      completedOrders: completed.length,
      revenuePaise: completed.reduce((s, o) => s + o.totalPaise, 0),
      avgOrderPaise: completed.length ? Math.round(completed.reduce((s, o) => s + o.totalPaise, 0) / completed.length) : 0,
    });
  });

  router.get('/api/v1/analytics/best-sellers', (req) => {
    const actor = auth.requirePermission(req, 'analytics.read');
    const byItem = {};
    for (const order of store.filter('orders', (o) => o.tenantId === actor.tenantId && o.status !== 'CANCELLED' && o.status !== 'REJECTED')) {
      for (const line of order.lines) {
        const entry = (byItem[line.menuItemId] ||= { menuItemId: line.menuItemId, name: line.name, qty: 0, revenuePaise: 0 });
        entry.qty += line.qty;
        entry.revenuePaise += line.lineTotalPaise;
      }
    }
    const sorted = Object.values(byItem).sort((a, b) => b.qty - a.qty);
    return ok(paginate(sorted, req.query));
  });

  router.get('/api/v1/analytics/channels', (req) => {
    const actor = auth.requirePermission(req, 'analytics.read');
    const byChannel = {};
    for (const order of store.filter('orders', (o) => o.tenantId === actor.tenantId)) {
      const entry = (byChannel[order.channel] ||= { channel: order.channel, orders: 0, revenuePaise: 0 });
      entry.orders++;
      entry.revenuePaise += order.totalPaise;
    }
    return ok({ channels: Object.values(byChannel) });
  });

  router.get('/api/v1/analytics/hourly', (req) => {
    const actor = auth.requirePermission(req, 'analytics.read');
    const hours = new Array(24).fill(0);
    for (const order of store.filter('orders', (o) => o.tenantId === actor.tenantId)) {
      hours[Number(new Date(order.createdAt).getUTCHours())]++;
    }
    return ok({ hours });
  });
}

module.exports = { registerAnalyticsRoutes };
