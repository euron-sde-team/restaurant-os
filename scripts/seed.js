'use strict';
/**
 * Seed a demo tenant (Super Admin + one restaurant with menu, ingredient
 * stock, a recipe, a driver and a table) so `npm start` is immediately
 * explorable. Idempotent: re-running does nothing if the super admin
 * already exists. Uses only the public API surface (no HTTP) so it works
 * offline.
 */
const path = require('node:path');
const { JsonStore } = require('../src/store/store');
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
const cat = store.insert('categories', {
  id: newId('cat'), tenantId: tenant.id, branchId: branch.id, name: 'Starters', sortOrder: 1,
});
const chicken = store.insert('menuItems', {
  id: newId('item'), tenantId: tenant.id, branchId: branch.id, categoryId: cat.id,
  name: 'Tandoori Chicken', description: 'Charcoal-grilled, served with onion rings',
  pricePaise: 32900, veg: false, station: 'grill', isAvailable: true, isPopular: true, createdAt: nowIso(),
});
const dal = store.insert('menuItems', {
  id: newId('item'), tenantId: tenant.id, branchId: branch.id, categoryId: cat.id,
  name: 'Dal Tadka', description: 'Yellow lentils finished with ghee and garlic',
  pricePaise: 14900, veg: true, station: 'main', isAvailable: true, isPopular: false, createdAt: nowIso(),
});

const chickenIng = store.insert('ingredients', { id: newId('ing'), tenantId: tenant.id, name: 'Chicken (whole)', unit: 'kg', lowStockThreshold: 5, createdAt: nowIso() });
const lentils = store.insert('ingredients', { id: newId('ing'), tenantId: tenant.id, name: 'Toor Dal', unit: 'kg', lowStockThreshold: 5, createdAt: nowIso() });
recordMovement(store, { tenantId: tenant.id, branchId: branch.id, ingredientId: chickenIng.id, kind: 'purchase', qtyDelta: 25, reason: 'seed' });
recordMovement(store, { tenantId: tenant.id, branchId: branch.id, ingredientId: lentils.id, kind: 'purchase', qtyDelta: 25, reason: 'seed' });
store.insert('recipes', {
  id: newId('recipe'), tenantId: tenant.id, menuItemId: chicken.id,
  components: [{ ingredientId: chickenIng.id, qtyPerUnit: 0.5 }], createdAt: nowIso(),
});

store.insert('drivers', { id: newId('driver'), tenantId: tenant.id, name: 'Ravi Kumar', phone: '9810012345', vehicleNumber: 'MH02AB1234', status: 'available', createdAt: nowIso() });
const table = store.insert('tables', {
  id: newId('table'), tenantId: tenant.id, branchId: branch.id, label: 'T1', seats: 4,
  status: 'available', qrSecret: 'demo-qr-secret', createdAt: nowIso(),
});

store.save();
console.log('Seeded RestaurantOS demo data:');
console.log(`  Super Admin: admin@restaurantos.local / SuperAdmin123!`);
console.log(`  Tenant owner: owner@tandoori.local / OwnerPass123! (slug: ${tenant.slug})`);
console.log(`  Branch: ${branch.name} | Table T1 QR secret: demo-qr-secret`);
