'use strict';
module.exports = {
  createApp: require('./app').createApp,
  defaultConfig: require('./app').defaultConfig,
  JsonStore: require('./store/store').JsonStore,
  money: require('./money'),
  auth: require('./modules/auth/auth'),
  pricing: require('./modules/menu/pricing'),
  stateMachines: require('./modules/orders/state-machines'),
};
