'use strict';
/**
 * Role → permission matrix (blueprint §12). A trailing `.*` grants every
 * permission in that domain. Super Admin bypasses all tenant permissions.
 */
const DOMAINS = ['tenant', 'menu', 'order', 'kitchen', 'pos', 'inventory', 'procurement', 'delivery', 'finance', 'staff', 'analytics', 'tables', 'customer'];

const ALL = DOMAINS.map((d) => `${d}.*`);

const ROLE_PERMISSIONS = {
  super_admin: ['platform.admin', ...ALL],
  owner: [...ALL],
  manager: ['menu.*', 'order.*', 'pos.*', 'kitchen.*', 'inventory.*', 'procurement.*', 'delivery.*', 'tables.*', 'analytics.read', 'finance.read', 'staff.read'],
  cashier: ['pos.*', 'order.read', 'order.write', 'finance.read'],
  chef: ['kitchen.*', 'menu.read', 'order.read'],
  waiter: ['order.read', 'order.write', 'tables.read', 'tables.write'],
  inventory_manager: ['inventory.*', 'procurement.*', 'menu.read', 'analytics.read'],
  accountant: ['finance.*', 'analytics.read', 'order.read'],
  delivery_manager: ['delivery.*', 'order.read'],
  delivery_partner: ['delivery.read', 'delivery.write'],
  customer: ['customer.order', 'customer.read'],
};

function hasPermission(role, permission) {
  const grants = ROLE_PERMISSIONS[role];
  if (!grants) return false;
  if (grants.includes(permission)) return true;
  const [domain] = permission.split('.');
  return grants.includes(`${domain}.*`);
}

const ROLES = Object.keys(ROLE_PERMISSIONS);

module.exports = { hasPermission, ROLE_PERMISSIONS, ROLES, DOMAINS };
