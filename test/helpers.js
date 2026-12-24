'use strict';
const http = require('node:http');
const { createApp } = require('../src/app');
const { createServer } = require('../src/http/server');
const { JsonStore } = require('../src/store/store');
const { hashPassword } = require('../src/modules/auth/passwords');

function startTestApp(options = {}) {
  const app = createApp({ store: new JsonStore(null), ...options });
  const server = createServer(app.router, { store: app.store, auth: app.auth, config: app.config }, null);
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ app, server, port: server.address().port })));
}

function request(port, method, path, body, token) {
  return new Promise((resolve, reject) => {
    const data = body !== undefined ? JSON.stringify(body) : null;
    const headers = {};
    if (data) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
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

function seedSuperAdmin(app) {
  const user = app.store.insert('users', {
    id: 'user_super', email: 'admin@restaurantos.local', name: 'Super Admin',
    passwordHash: hashPassword('SuperAdmin123!'), isSuperAdmin: true, status: 'active',
  });
  return user;
}

async function login(port, email, password, tenantId) {
  const body = { email, password };
  if (tenantId) body.tenantId = tenantId;
  return request(port, 'POST', '/api/v1/auth/login', body);
}

module.exports = { startTestApp, request, seedSuperAdmin, login };
