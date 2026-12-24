'use strict';
/** Finance module aggregator: ledger, invoices, analytics, CRM. */
const { registerFinanceRoutes } = require('./finance');
const { registerAnalyticsRoutes } = require('./analytics');
const { registerCustomerRoutes } = require('./customers');

function registerFinanceModule(router, deps) {
  registerFinanceRoutes(router, deps);
  registerAnalyticsRoutes(router, deps);
  registerCustomerRoutes(router, deps);
}

module.exports = { registerFinanceModule };
