'use strict';
/**
 * Seed a demo tenant (Super Admin + one restaurant with menu, ingredient
 * stock, a recipe, drivers and a table) and then drive 18 realistic orders
 * through the public HTTP API (POS, online and QR) so revenue, average
 * order value, best sellers and the KDS show real numbers. Most seeded
 * orders are completed and paid; a few are left in progress.
 * Idempotent: re-running does nothing if the super admin already exists.
 */
const http = require('node:http');
const path = require('node:path');
const { JsonStore } = require('../src/store/store');
const { createApp } = require('../src/app');
const { createServer } = require('../src/http/server');
const { hashPassword } = require('../src/modules/auth/passwords');
const { newId, nowIso } = require('../src/util');
const { recordMovement } = require('../src/modules/business/inventory');

const dataFile = path.resolve(__dirname, '..', 'data', 'restaurant-os.json');
const store = new JsonStore(dataFile);

if (store.find('users', (u) => u.isSuperAdmin)) {
  console.log('Seed skipped: super admin already exists.');
  process.exit(0);
}

const superAdmin = store.insert('users', {
  id: 'user_super', email: 'admin@restaurantos.local', name: 'Super Admin',
  passwordHash: hashPassword('SuperAdmin123!'), isSuperAdmin: true, status: 'active',
});

const plan = store.insert('plans', {
  id: newId('plan'), name: 'Growth', slug: 'growth', monthlyPricePaise: 149900,
  maxBranches: 3, maxStaff: 25, features: ['pos', 'kds', 'inventory', 'delivery'],
  isActive: true, createdAt: nowIso(),
});

const tenant = store.insert('tenants', {
  id: newId('tenant'), name: 'Tandoori Nights', slug: 'tandoori-nights',
  email: 'owner@tandoori.local', phone: '9000000000', gstin: '27AACTN1234F1Z5',
  taxConfig: { gstPercent: 5 }, status: 'active', planId: plan.id, createdAt: nowIso(),
});
const owner = store.insert('users', {
  id: newId('user'), email: 'owner@tandoori.local', name: 'Owner',
  passwordHash: hashPassword('OwnerPass123!'), isSuperAdmin: false, status: 'active',
});
store.insert('memberships', { id: newId('membership'), tenantId: tenant.id, userId: owner.id, role: 'owner', status: 'active' });

const branch = store.insert('branches', {
  id: newId('branch'), tenantId: tenant.id, name: 'Andheri West',
  address: '12 Link Road, Andheri West, Mumbai', deliveryFeePaise: 4000,
  freeDeliveryAbovePaise: 49900, createdAt: nowIso(),
});

const starters = store.insert('categories', {
  id: newId('cat'), tenantId: tenant.id, branchId: branch.id, name: 'Starters', sortOrder: 1,
});
const mains = store.insert('categories', {
  id: newId('cat'), tenantId: tenant.id, branchId: branch.id, name: 'Mains', sortOrder: 2,
});
const beverages = store.insert('categories', {
  id: newId('cat'), tenantId: tenant.id, branchId: branch.id, name: 'Beverages', sortOrder: 3,
});
const desserts = store.insert('categories', {
  id: newId('cat'), tenantId: tenant.id, branchId: branch.id, name: 'Desserts', sortOrder: 4,
});

const addItem = (categoryId, name, description, pricePaise, veg, station, isPopular) => store.insert('menuItems', {
  id: newId('item'), tenantId: tenant.id, branchId: branch.id, categoryId,
  name, description, pricePaise, veg, station, isAvailable: true, isPopular, createdAt: nowIso(),
});

const chicken = addItem(starters.id, 'Tandoori Chicken', 'Charcoal-grilled, served with onion rings', 32900, false, 'grill', true);
const dal = addItem(starters.id, 'Dal Tadka', 'Yellow lentils finished with ghee and garlic', 14900, true, 'main', false);
const paneer = addItem(mains.id, 'Paneer Butter Masala', 'Cottage cheese simmered in a rich tomato gravy', 28900, true, 'main', true);
const biryani = addItem(mains.id, 'Chicken Biryani', 'Layered basmati with chicken, saffron and fried onions', 24900, false, 'main', true);
const naan = addItem(mains.id, 'Butter Naan', 'Tandoor-baked flatbread brushed with butter', 4900, true, 'main', false);
const chai = addItem(beverages.id, 'Masala Chai', 'Assam tea with ginger, cardamom and milk', 6900, true, 'main', false);
const coldCoffee = addItem(beverages.id, 'Cold Coffee', 'Blended coffee with vanilla ice cream', 12900, true, 'main', false);
const lassi = addItem(beverages.id, 'Mango Lassi', 'Thick yoghurt smoothie with Alphonso mango', 11900, true, 'main', false);
const gulabJamun = addItem(desserts.id, 'Gulab Jamun (2 pc)', 'Warm khoya dumplings in rose syrup', 9900, true, 'main', false);

const chickenIng = store.insert('ingredients', { id: newId('ing'), tenantId: tenant.id, name: 'Chicken (whole)', unit: 'kg', lowStockThreshold: 5, createdAt: nowIso() });
const lentils = store.insert('ingredients', { id: newId('ing'), tenantId: tenant.id, name: 'Toor Dal', unit: 'kg', lowStockThreshold: 5, createdAt: nowIso() });
recordMovement(store, { tenantId: tenant.id, branchId: branch.id, ingredientId: chickenIng.id, kind: 'purchase', qtyDelta: 25, reason: 'seed' });
recordMovement(store, { tenantId: tenant.id, branchId: branch.id, ingredientId: lentils.id, kind: 'purchase', qtyDelta: 25, reason: 'seed' });
store.insert('recipes', {
  id: newId('recipe'), tenantId: tenant.id, menuItemId: chicken.id,
  components: [{ ingredientId: chickenIng.id, qtyPerUnit: 0.5 }], createdAt: nowIso(),
});

const driver = store.insert('drivers', { id: newId('driver'), tenantId: tenant.id, name: 'Ravi Kumar', phone: '9810012345', vehicleNumber: 'MH02AB1234', status: 'available', createdAt: nowIso() });
store.insert('drivers', { id: newId('driver'), tenantId: tenant.id, name: 'Anita Sharma', phone: '9820012345', vehicleNumber: 'MH02CD5678', status: 'available', createdAt: nowIso() });
const table = store.insert('tables', {
  id: newId('table'), tenantId: tenant.id, branchId: branch.id, label: 'T1', seats: 4,
  status: 'available', qrSecret: 'demo-qr-secret', createdAt: nowIso(),
});

store.save();

// 18 demo orders: 15 completed and paid, 1 ready, 1 still preparing, 1 fresh.
// [channel, fulfilment, stage, [[itemId, qty], ...]]
const ORDER_SPECS = [
  ['pos', 'dine_in', 'completed', [[chicken.id, 2], [naan.id, 2]]],
  ['pos', 'takeaway', 'completed', [[biryani.id, 2]]],
  ['online', 'delivery', 'completed', [[chicken.id, 1], [dal.id, 1]]],
  ['online', 'takeaway', 'completed', [[paneer.id, 1], [naan.id, 2], [chai.id, 2]]],
  ['qr', 'dine_in', 'completed', [[dal.id, 2], [chai.id, 2]]],
  ['pos', 'dine_in', 'completed', [[biryani.id, 1], [chicken.id, 1]]],
  ['online', 'delivery', 'completed', [[paneer.id, 2]]],
  ['online', 'takeaway', 'completed', [[coldCoffee.id, 2], [lassi.id, 1]]],
  ['pos', 'takeaway', 'completed', [[chicken.id, 1], [naan.id, 1]]],
  ['qr', 'dine_in', 'completed', [[biryani.id, 2], [lassi.id, 2]]],
  ['online', 'delivery', 'completed', [[chicken.id, 2], [dal.id, 1]]],
  ['pos', 'dine_in', 'completed', [[paneer.id, 1], [gulabJamun.id, 2]]],
  ['online', 'takeaway', 'completed', [[dal.id, 1], [naan.id, 3]]],
  ['qr', 'dine_in', 'completed', [[chicken.id, 1], [chai.id, 1]]],
  ['online', 'delivery', 'completed', [[biryani.id, 1]]],
  ['online', 'takeaway', 'preparing', [[paneer.id, 1]]],
  ['pos', 'dine_in', 'ready', [[chicken.id, 2]]],
  ['online', 'delivery', 'created', [[dal.id, 2]]],
];

function api(port, method, path, body, token) {
  return new Promise((resolve, reject) => {
    const data = body !== undefined ? JSON.stringify(body) : null;
    const headers = {};
    if (data) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: raw ? JSON.parse(raw) : null }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

const must = (res, what) => {
  if (res.status >= 400) throw new Error('Seed step failed: ' + what + ' -> ' + res.status + ' ' + JSON.stringify(res.body));
  return res.body;
};

async function main() {
  const app = createApp({ store });
  const server = createServer(app.router, { store: app.store, auth: app.auth, config: app.config }, null);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    const loginRes = must(await api(port, 'POST', '/api/v1/auth/login', { email: 'owner@tandoori.local', password: 'OwnerPass123!' }), 'login');
    const token = loginRes.token;
    must(await api(port, 'POST', '/api/v1/pos/shifts/open', { branchId: branch.id, openingCashPaise: 50000 }, token), 'open shift');

    const createPos = async (items, fulfilment) => must(await api(port, 'POST', '/api/v1/pos/orders', { branchId: branch.id, fulfilmentType: fulfilment, paymentMethod: 'cash', items }, token), 'pos order').order;
    const createOnline = async (items, fulfilment) => must(await api(port, 'POST', '/api/v1/orders', { branchId: branch.id, fulfilmentType: fulfilment, paymentMethod: 'upi', items }, token), 'online order').order;
    const createQr = async (items) => must(await api(port, 'POST', '/api/v1/qr/' + table.id + '/' + table.qrSecret + '/orders', { items, paymentMethod: 'cash' }, token), 'qr order').order;

    const payUpi = async (order) => must(await api(port, 'POST', '/api/v1/pos/orders/' + order.id + '/payments', { method: 'upi', amountPaise: order.totalPaise }, token), 'upi payment');

    const toReady = async (orderId) => {
      must(await api(port, 'POST', '/api/v1/orders/' + orderId + '/accept', {}, token), 'accept');
      must(await api(port, 'POST', '/api/v1/inventory/orders/' + orderId + '/deduct', {}, token), 'inventory deduct');
      const tickets = must(await api(port, 'POST', '/api/v1/kitchen/tickets/from-order/' + orderId, {}, token), 'kitchen tickets').tickets;
      for (const t of tickets) {
        must(await api(port, 'POST', '/api/v1/kitchen/tickets/' + t.id + '/ready', {}, token), 'ticket ready');
      }
    };

    const deliver = async (orderId) => {
      must(await api(port, 'POST', '/api/v1/delivery/assign', { orderId, driverId: driver.id }, token), 'assign driver');
      must(await api(port, 'POST', '/api/v1/orders/' + orderId + '/delivery/pickup', {}, token), 'pickup');
      must(await api(port, 'POST', '/api/v1/delivery/complete', { orderId }, token), 'deliver');
    };

    for (const [channel, fulfilment, stage, lines] of ORDER_SPECS) {
      const items = lines.map(([menuItemId, qty]) => ({ menuItemId, qty }));
      let order;
      if (channel === 'pos') order = await createPos(items, fulfilment);
      else if (channel === 'qr') order = await createQr(items);
      else {
        order = await createOnline(items, fulfilment);
        await payUpi(order);
      }
      if (stage === 'created') continue;
      if (stage === 'preparing') {
        must(await api(port, 'POST', '/api/v1/orders/' + order.id + '/accept', {}, token), 'accept');
        must(await api(port, 'POST', '/api/v1/inventory/orders/' + order.id + '/deduct', {}, token), 'inventory deduct');
        must(await api(port, 'POST', '/api/v1/kitchen/tickets/from-order/' + order.id, {}, token), 'kitchen tickets');
        continue;
      }
      await toReady(order.id);
      if (stage === 'ready') continue;
      must(await api(port, 'POST', '/api/v1/orders/' + order.id + '/complete', {}, token), 'complete');
      must(await api(port, 'POST', '/api/v1/internal/finance/on-order-completed', { orderId: order.id }, token), 'finance hook');
      if (fulfilment === 'delivery') await deliver(order.id);
    }
  } finally {
    server.close();
  }
  store.save();
  console.log('Seeded RestaurantOS demo data:');
  console.log('  Super Admin: admin@restaurantos.local / SuperAdmin123!');
  console.log('  Tenant owner: owner@tandoori.local / OwnerPass123! (slug: ' + tenant.slug + ')');
  console.log('  Branch: ' + branch.name + ' | Table T1 QR secret: demo-qr-secret');
  console.log('  Demo orders: ' + ORDER_SPECS.length + ' (15 completed and paid, 1 ready, 1 preparing, 1 fresh)');
}

main().catch((err) => { console.error(err); process.exit(1); });
