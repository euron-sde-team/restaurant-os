'use strict';
/**
 * App factory: wires store + router. Module routes are mounted in
 * buildRouter() as they land (M2 to M7). This module is the only place that
 * knows route ordering; domain modules export route-registration functions.
 */
const { Router } = require('./http/router');
const { JsonStore } = require('./store/store');
const { newId, nowIso } = require('./util');
const { buildAuth } = require('./modules/auth/auth');
const { registerPlatformRoutes } = require('./modules/platform/platform');
const { registerMenuRoutes } = require('./modules/menu/menu');
const { registerOrderRoutes } = require('./modules/orders/orders');
const { registerOperationsRoutes } = require('./modules/operations/operations');
const { registerBusinessRoutes } = require('./modules/business/business');
const { registerFinanceModule } = require('./modules/finance/finance-index');

function defaultConfig(env = process.env) {
  return {
    port: parseInt(env.PORT, 10) || 3000,
    dataFile: env.RESTAURANT_OS_DATA || 'data/restaurant-os.json',
    webDir: env.RESTAURANT_OS_WEB || 'web',
    apiKey: env.RESTAURANT_OS_API_KEY || '',
    webhookSecret: env.RESTAURANT_OS_WEBHOOK_SECRET || 'dev-webhook-secret',
    jwtSecret: env.RESTAURANT_OS_JWT_SECRET || 'dev-secret-change-me',
  };
}

function createApp(options = {}) {
  const config = { ...defaultConfig(), ...options };
  const store = options.store || new JsonStore(config.dataFile || null);
  const auth = buildAuth({ store, config });
  const router = new Router();

  router.get('/health', () => ({
    status: 200,
    body: { status: 'ok', service: 'restaurant-os', version: require('../package.json').version, time: nowIso() },
  }));

  router.get('/api/v1/meta', (req, ctx) => ({
    status: 200,
    body: { apiVersion: 'v1', serverTime: nowIso(), id: newId('meta') },
  }));

  registerPlatformRoutes(router, { store, auth, config });
  registerMenuRoutes(router, { store, auth, config });
  registerOrderRoutes(router, { store, auth, config });
  registerOperationsRoutes(router, { store, auth, config });
  registerBusinessRoutes(router, { store, auth, config });
  registerFinanceModule(router, { store, auth, config });

  return { router, store, auth, config };
}

module.exports = { createApp, defaultConfig };
