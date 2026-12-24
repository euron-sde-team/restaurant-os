'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createApp } = require('../src/app');
const { createServer } = require('../src/http/server');
const { JsonStore } = require('../src/store/store');
const money = require('../src/money');

function startServer(app) {
  return new Promise((resolve) => {
    const server = createServer(app.router, { store: app.store, auth: app.auth, config: app.config }, null);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function request(port, method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request(
      { host: '127.0.0.1', port, method, path, headers: data ? { 'Content-Type': 'application/json' } : {} },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => resolve({ status: res.statusCode, body: raw ? JSON.parse(raw) : null }));
      },
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('health endpoint reports ok', async () => {
  const app = createApp({ store: new JsonStore(null) });
  const { server, port } = await startServer(app);
  try {
    const res = await request(port, 'GET', '/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.service, 'restaurant-os');
  } finally { server.close(); }
});

test('unknown route returns 404 error envelope', async () => {
  const app = createApp({ store: new JsonStore(null) });
  const { server, port } = await startServer(app);
  try {
    const res = await request(port, 'GET', '/api/v1/nope');
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  } finally { server.close(); }
});

test('invalid JSON returns 400 BAD_JSON', async () => {
  const app = createApp({ store: new JsonStore(null) });
  app.router.post('/api/v1/echo', (req, ctx) => ({ status: 200, body: ctx.body }));
  const { server, port } = await startServer(app);
  try {
    const res = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/v1/echo', headers: { 'Content-Type': 'application/json' } }, (r) => {
        let raw = ''; r.on('data', (c) => { raw += c; }); r.on('end', () => resolve({ status: r.statusCode, body: JSON.parse(raw) }));
      });
      req.on('error', reject);
      req.end('{not json');
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'BAD_JSON');
  } finally { server.close(); }
});

test('money: integer paise only, half-up rounding, splitBill sums to total', () => {
  assert.equal(money.percent(24900, 5), 1245);
  assert.equal(money.percent(100, 12.5), 13); // 12.5 rounds half-up
  assert.deepEqual(money.splitBill(100, 3), [34, 33, 33]);
  assert.equal(money.splitBill(101, 4).reduce((a, b) => a + b, 0), 101);
  assert.throws(() => money.assertPaise(1.5));
  assert.throws(() => money.percent(100, 101));
  assert.equal(money.formatINR(24900), '₹249.00');
});

test('JsonStore round-trips through a file and enforces nothing externally', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const file = path.join(os.tmpdir(), `ros-test-${process.pid}.json`);
  const store = new JsonStore(file);
  store.insert('tenants', { id: 'tenant_1', name: 'Pizza House' });
  store.save();
  const reloaded = new JsonStore(file);
  assert.equal(reloaded.findById('tenants', 'tenant_1').name, 'Pizza House');
  fs.unlinkSync(file);
});
