'use strict';
// The API itself, written as one function: request in, response out.
// The Express server (src/app.js) and the browser demo (src/browser-engine.js)
// both call it, so they behave exactly the same.

const rules = require('./rules');

function decorate(app) {
  return {
    ...app,
    submitted_date_is_iso: rules.isIsoDate(app.submitted_date),
    allowed_next: rules.allowedNext(app.status),
  };
}

function createHandler({ store, workingCopy = '(in memory)', mode = 'server' }) {
  const requestLog = [];

  function route(req, step, reply) {
    const { method, path, query = {}, body } = req;
    const fail = (status, error, message, extra = {}) => reply(status, { error, message, ...extra });

    if (req.bodyError === 'too_large') return fail(413, 'TOO_LARGE', 'The request body is too large.');
    if (req.bodyError === 'invalid_json') {
      step('validator', 'fail');
      return fail(400, 'INVALID_JSON', 'The request body is not valid JSON.');
    }

    if (method === 'GET' && path === '/api/health') return reply(200, { ok: true, applications: store.applications.length, mode });

    if (method === 'GET' && path === '/api/meta') {
      const { records, ...profile } = store.profile;
      return reply(200, {
        mode,
        fields: rules.FIELDS,
        statuses: rules.STATUSES,
        roles: rules.ROLES,
        reviewer_roles: rules.REVIEWER_ROLES,
        transitions: rules.TRANSITIONS,
        input: profile,
        working_copy: workingCopy,
      });
    }

    // LIST
    if (method === 'GET' && path === '/api/applications') {
      const filters = {};
      const errors = [];
      const enumFilter = (name, values) => {
        const raw = query[name];
        if (raw === undefined || raw === '') return;
        const v = String(raw).trim().toLowerCase();
        if (!values.includes(v)) errors.push({ field: name, message: `must be one of: ${values.join(', ')}` });
        else filters[name] = v;
      };
      enumFilter('status', rules.STATUSES);
      enumFilter('role', rules.ROLES);
      enumFilter('reviewer_role', rules.REVIEWER_ROLES);
      if (errors.length) {
        step('validator', 'fail');
        return fail(400, 'INVALID_FILTER', 'One or more filters are not valid.', { details: errors });
      }
      step('validator');
      const items = store.list(filters).map(decorate);
      step('data');
      return reply(200, { total: items.length, filters, items });
    }

    // CREATE
    if (method === 'POST' && path === '/api/applications') {
      const { value, errors } = rules.validateCreate(body);
      if (errors.length) {
        step('validator', 'fail');
        return fail(400, 'VALIDATION_FAILED', 'The application was not created.', { details: errors });
      }
      step('validator');
      const created = store.create(value);
      step('data');
      return reply(201, { application: decorate(created) }, { Location: `/api/applications/${created.application_id}` });
    }

    const one = /^\/api\/applications\/([^/]+)$/.exec(path);
    if (method === 'GET' && one) {
      const id = decodeURIComponent(one[1]);
      const found = store.get(id);
      if (!found) {
        step('data', 'fail');
        return fail(404, 'NOT_FOUND', `Application ${id} was not found.`);
      }
      step('data');
      return reply(200, { application: decorate(found) });
    }

    // STATUS
    const st = /^\/api\/applications\/([^/]+)\/status$/.exec(path);
    if (method === 'PATCH' && st) {
      const id = decodeURIComponent(st[1]);
      const { status, errors } = rules.validateStatusBody(body);
      if (errors.length) {
        step('validator', 'fail');
        return fail(400, 'VALIDATION_FAILED', 'The status was not changed.', { details: errors });
      }
      step('validator');
      const found = store.get(id);
      if (!found) {
        step('data', 'fail');
        return fail(404, 'NOT_FOUND', `Application ${id} was not found.`);
      }
      if (!rules.findTransition(found.status, status)) {
        step('workflow', 'fail');
        const why = found.status === status ? `It is already ${status}.` : `${found.status} → ${status} is not an allowed move.`;
        return fail(409, 'INVALID_TRANSITION', `The status was not changed. ${why}`, {
          current_status: found.status,
          requested_status: status,
          allowed_next: rules.allowedNext(found.status),
        });
      }
      step('workflow');
      const previous = store.setStatus(found, status);
      step('data');
      return reply(200, { previous_status: previous, application: decorate(found) });
    }

    // Helpers for the visual UI (not part of the three required endpoints).
    if (method === 'GET' && path === '/api/requests') return reply(200, { items: requestLog });
    if (method === 'GET' && path === '/api/history') return reply(200, { items: store.history.slice(-50).reverse() });
    if (method === 'POST' && path === '/api/reset') {
      store.reset();
      requestLog.length = 0;
      return reply(200, { ok: true, applications: store.applications.length });
    }

    return fail(404, 'NO_SUCH_ENDPOINT', `${method} ${req.url || path} is not an endpoint of this API.`);
  }

  // Every response carries a trace, e.g. "router:ok,validator:ok,data:ok".
  function handle(req) {
    const started = Date.now();
    const trace = [['router', 'ok']];
    const step = (stage, result = 'ok') => trace.push([stage, result]);
    let out;
    const reply = (status, body, headers = {}) => { out = { status, body, headers }; };
    route(req, step, reply);
    out.trace = trace.map(([s, r]) => `${s}:${r}`).join(',');
    out.headers['X-Request-Trace'] = out.trace;
    if (req.path !== '/api/requests' && req.path !== '/api/health') {
      requestLog.unshift({ at: new Date().toISOString(), method: req.method, path: req.url || req.path, status: out.status, ms: Date.now() - started, trace: out.trace });
      requestLog.length = Math.min(requestLog.length, 40);
    }
    return out;
  }

  return { handle, requestLog };
}

module.exports = { createHandler, decorate };
