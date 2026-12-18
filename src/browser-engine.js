'use strict';
// Browser demo: runs the same handler as the server, inside the page.
// Used only by the static build (npm run build:demo) for GitHub Pages.
// The supplied input files are embedded as text; changes are kept in this
// browser's storage, so every visitor gets their own copy of the data.

const { Store } = require('./store');
const { profileInput } = require('./profile');
const { createHandler } = require('./handlers');
const { CASES, runCase, caseList } = require('./cases');

const STORAGE_KEY = 'application-api-demo:v1';

function storagePersist() {
  return {
    read() {
      try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch { return null; }
    },
    write(data) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch { /* storage full or blocked: keep working in memory */ }
    },
  };
}

function parseUrl(url) {
  const u = new URL(url, 'http://demo.local');
  return { path: u.pathname, query: Object.fromEntries(u.searchParams), url: u.pathname + u.search };
}

function createEngine(data) {
  const profile = profileInput(data);
  const store = new Store({ profile, persist: storagePersist() });
  const { handle } = createHandler({ store, workingCopy: 'this browser (demo)', mode: 'demo' });

  function toRequest(method, url, body, raw) {
    const { path, query, url: full } = parseUrl(url);
    const req = { method, path, query, url: full };
    if (raw !== undefined) {
      try { req.body = raw === '' ? undefined : JSON.parse(raw); } catch { req.bodyError = 'invalid_json'; }
    } else {
      req.body = body;
    }
    return req;
  }

  async function runValidation(ids) {
    const chosen = ids && ids.length ? CASES.filter((c) => ids.includes(c.id)) : CASES;
    const results = [];
    for (const c of chosen) {
      // A fresh in-memory copy of the original data for every case.
      const fresh = createHandler({ store: new Store({ profile }), mode: 'demo' });
      const send = async (req) => {
        const out = fresh.handle(toRequest(req.method, req.path, req.body, req.raw));
        return { status: out.status, body: JSON.parse(JSON.stringify(out.body)), trace: out.trace };
      };
      results.push(await runCase(c, send, profile));
    }
    return { wrote_files: false, demo: true, results };
  }

  // Same shape as a fetch() through the real server.
  async function request(method, url, body, { raw } = {}) {
    const { path } = parseUrl(url);
    if (method === 'GET' && path === '/api/validation/cases') return { status: 200, headers: {}, body: { items: caseList() } };
    if (method === 'POST' && path === '/api/validation/run') {
      const ids = body && Array.isArray(body.ids) ? body.ids : null;
      return { status: 200, headers: {}, body: await runValidation(ids) };
    }
    const out = handle(toRequest(method, url, body, raw));
    return { status: out.status, headers: out.headers, body: JSON.parse(JSON.stringify(out.body)) };
  }

  return { request, profile };
}

module.exports = { createEngine };
