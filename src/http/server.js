'use strict';
/**
 * HTTP layer. Zero dependencies (node:http). Converts domain errors to the
 * platform error envelope, enforces a body-size cap, and serves the static
 * web UI from web/ when present. Context object (store, app) is built once
 * and passed to every handler.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const STATIC_TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body too large'), { status: 413, code: 'PAYLOAD_TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function createServer(router, ctx, webDir) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const match = router.match(req.method, url.pathname);

      if (!match) {
        if (req.method === 'GET' && webDir && serveStatic(req, res, webDir, url.pathname)) return;
        sendJson(res, 404, { error: { code: 'NOT_FOUND', message: `No route: ${req.method} ${url.pathname}` } });
        return;
      }

      let body = null;
      let rawBody = '';
      if (['POST', 'PATCH', 'PUT'].includes(req.method)) {
        rawBody = await readBody(req);
        if (rawBody.trim()) {
          try { body = JSON.parse(rawBody); } catch {
            sendJson(res, 400, { error: { code: 'BAD_JSON', message: 'Request body is not valid JSON' } });
            return;
          }
        }
      }

      req.query = Object.fromEntries(url.searchParams.entries());
      const result = await match.route.handler(req, {
        ...ctx,
        params: match.params,
        query: req.query,
        body,
        rawBody,
        headers: req.headers,
      });

      if (result && typeof result === 'object' && 'status' in result && 'body' in result) {
        sendJson(res, result.status, result.body);
      } else {
        sendJson(res, 200, result === undefined ? { ok: true } : result);
      }
    } catch (err) {
      const status = err.status || 500;
      if (status >= 500) console.error(err);
      sendJson(res, status, {
        error: {
          code: err.code || 'INTERNAL_ERROR',
          message: err.message || 'Internal server error',
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      });
    }
  });
}

function serveStatic(req, res, webDir, pathname) {
  const safe = path.normalize(path.join(webDir, pathname === '/' ? 'index.html' : pathname));
  if (!safe.startsWith(path.resolve(webDir)) || !fs.existsSync(safe) || !fs.statSync(safe).isFile()) return false;
  const data = fs.readFileSync(safe);
  res.writeHead(200, { 'Content-Type': STATIC_TYPES[path.extname(safe)] || 'application/octet-stream', 'Content-Length': data.length });
  res.end(data);
  return true;
}

module.exports = { createServer, sendJson };
