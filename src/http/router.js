'use strict';
/**
 * Tiny method+path router with `:param` segments. Deliberately dependency
 * free; handlers are async (req, ctx) => {status, body} or throw fail().
 */
class Router {
  constructor() { this.routes = []; }

  add(method, pattern, handler) {
    const parts = pattern.split('/').filter(Boolean);
    this.routes.push({ method: method.toUpperCase(), pattern, parts, handler });
    return this;
  }

  get(pattern, handler) { return this.add('GET', pattern, handler); }
  post(pattern, handler) { return this.add('POST', pattern, handler); }
  patch(pattern, handler) { return this.add('PATCH', pattern, handler); }
  delete(pattern, handler) { return this.add('DELETE', pattern, handler); }

  match(method, urlPath) {
    const parts = urlPath.split('/').filter(Boolean);
    for (const route of this.routes) {
      if (route.method !== method.toUpperCase() || route.parts.length !== parts.length) continue;
      const params = {};
      let ok = true;
      for (let i = 0; i < parts.length; i += 1) {
        if (route.parts[i].startsWith(':')) {
          try { params[route.parts[i].slice(1)] = decodeURIComponent(parts[i]); } catch { ok = false; break; }
        } else if (route.parts[i] !== parts[i]) { ok = false; break; }
      }
      if (ok) return { route, params };
    }
    return null;
  }
}

module.exports = { Router };
