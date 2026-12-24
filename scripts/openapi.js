'use strict';
/**
 * Emit a minimal OpenAPI 3.0 document from the route table (docs only;
 * route registration order is the source of truth). Run: npm run docs:api
 */
const fs = require('node:fs');
const path = require('node:path');
const { Router } = require('../src/http/router');

const router = new Router();
// Registration of routes happens inside createApp; replicate the route
// table by scanning module files for router.<method>('/path' literals.
const roots = ['src/modules', 'src/app.js'];
const patterns = [];
for (const root of roots) {
  const files = [];
  const walk = (target) => {
    const stat = fs.statSync(path.resolve(__dirname, '..', target));
    if (stat.isFile()) { if (target.endsWith('.js')) files.push(path.resolve(__dirname, '..', target)); return; }
    for (const entry of fs.readdirSync(path.resolve(__dirname, '..', target), { withFileTypes: true })) {
      walk(path.join(target, entry.name));
    }
  };
  walk(root);
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/router\.(get|post|patch|delete)\('([^']+)'/g)) {
      patterns.push({ method: m[1], path: m[2] });
    }
  }
}
const paths = {};
for (const { method, path: p } of [...new Set(patterns.map((r) => `${r.method} ${r.path}`))].map((s) => {
  const [method, path] = s.split(' '); return { method, path };
})) {
  (paths[p] ||= {})[method] = {
    tags: ['restaurant-os'], summary: `${method.toUpperCase()} ${p}`,
    responses: { 200: { description: 'OK' }, 400: { description: 'Bad request' }, 401: { description: 'Unauthorized' }, 403: { description: 'Forbidden' }, 404: { description: 'Not found' } },
  };
}
const doc = {
  openapi: '3.0.3',
  info: { title: 'RestaurantOS API', version: '1.0.0', description: 'Multi-tenant restaurant operating system. All money in integer paise.' },
  paths,
};
const out = path.resolve(__dirname, '..', 'docs', 'openapi.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(doc, null, 2));
console.log(`Wrote ${Object.keys(paths).length} paths to docs/openapi.json`);
