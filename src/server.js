'use strict';
const path = require('node:path');
const { createApp } = require('./app');
const { createServer } = require('./http/server');

const app = createApp();
const webDir = path.resolve(__dirname, '..', app.config.webDir);
const server = createServer(app.router, { store: app.store, auth: app.auth, config: app.config }, webDir);

server.listen(app.config.port, () => {
  console.log(`RestaurantOS API listening on http://localhost:${app.config.port}`);
  console.log(`Data file: ${app.config.dataFile || '(in-memory)'}`);
});
