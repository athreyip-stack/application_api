'use strict';
const path = require('path');
const express = require('express');
const rules = require('./rules');
const { Store } = require('./store');

// Every API response carries X-Request-Trace, e.g. "router:ok,validator:ok,data:ok".
// The UI uses it to draw the path a request took.
function tracer(req, res, next) {
  res.locals.trace = [['router', 'ok']];
  res.locals.step = (stage, result = 'ok') => res.locals.trace.push([stage, result]);
  const json = res.json.bind(res);
  res.json = (body) => {
    res.set('X-Request-Trace', res.locals.trace.map(([s, r]) => `${s}:${r}`).join(','));
    return json(body);
  };
  next();
}

function fail(res, status, error, message, extra = {}) {
  return res.status(status).json({ error, message, ...extra });
}

function decorate(app) {
  return {
    ...app,
    submitted_date_is_iso: rules.isIsoDate(app.submitted_date),
    allowed_next: rules.allowedNext(app.status),
  };
}

function createApp(options = {}) {
  const root = path.join(__dirname, '..');
  const dataDir = options.dataDir || path.join(root, 'data', 'original');
  const workingFile = options.workingFile === undefined ? path.join(root, 'output', 'applications.working.json') : options.workingFile;
  const store = new Store({ dataDir, workingFile });
  const app = express();
  const requestLog = [];

  app.disable('x-powered-by');
  app.set('etag', false);
  app.use('/api', tracer);
  app.use('/api', (req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      if (req.path === '/requests' || req.path === '/health') return;
      requestLog.unshift({
        at: new Date().toISOString(),
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        ms: Date.now() - started,
        trace: res.get('X-Request-Trace') || '',
      });
      requestLog.length = Math.min(requestLog.length, 40);
    });
    next();
  });
  app.use('/api', express.json({ limit: '20kb' }));

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, applications: store.applications.length });
  });

  // Field rules, workflow and input profile for the UI and the README.
  app.get('/api/meta', (req, res) => {
    const { records, ...profile } = store.profile;
    res.json({
      fields: rules.FIELDS,
      statuses: rules.STATUSES,
      roles: rules.ROLES,
      reviewer_roles: rules.REVIEWER_ROLES,
      transitions: rules.TRANSITIONS,
      input: profile,
      working_copy: workingFile ? path.relative(root, workingFile) : '(in memory)',
    });
  });

  // LIST
  app.get('/api/applications', (req, res) => {
    const filters = {};
    const errors = [];
    const enumFilter = (name, values) => {
      const raw = req.query[name];
      if (raw === undefined || raw === '') return;
      const v = String(raw).trim().toLowerCase();
      if (!values.includes(v)) errors.push({ field: name, message: `must be one of: ${values.join(', ')}` });
      else filters[name] = v;
    };
    enumFilter('status', rules.STATUSES);
    enumFilter('role', rules.ROLES);
    enumFilter('reviewer_role', rules.REVIEWER_ROLES);
    if (errors.length) {
      res.locals.step('validator', 'fail');
      return fail(res, 400, 'INVALID_FILTER', 'One or more filters are not valid.', { details: errors });
    }
    res.locals.step('validator');
    const items = store.list(filters).map(decorate);
    res.locals.step('data');
    res.json({ total: items.length, filters, items });
  });

  app.get('/api/applications/:id', (req, res) => {
    const found = store.get(req.params.id);
    if (!found) {
      res.locals.step('data', 'fail');
      return fail(res, 404, 'NOT_FOUND', `Application ${req.params.id} was not found.`);
    }
    res.locals.step('data');
    res.json({ application: decorate(found) });
  });

  // CREATE
  app.post('/api/applications', (req, res) => {
    const { value, errors } = rules.validateCreate(req.body);
    if (errors.length) {
      res.locals.step('validator', 'fail');
      return fail(res, 400, 'VALIDATION_FAILED', 'The application was not created.', { details: errors });
    }
    res.locals.step('validator');
    const created = store.create(value);
    res.locals.step('data');
    res.status(201).location(`/api/applications/${created.application_id}`).json({ application: decorate(created) });
  });

  // STATUS
  app.patch('/api/applications/:id/status', (req, res) => {
    const { status, errors } = rules.validateStatusBody(req.body);
    if (errors.length) {
      res.locals.step('validator', 'fail');
      return fail(res, 400, 'VALIDATION_FAILED', 'The status was not changed.', { details: errors });
    }
    res.locals.step('validator');
    const found = store.get(req.params.id);
    if (!found) {
      res.locals.step('data', 'fail');
      return fail(res, 404, 'NOT_FOUND', `Application ${req.params.id} was not found.`);
    }
    if (!rules.findTransition(found.status, status)) {
      res.locals.step('workflow', 'fail');
      const why = found.status === status ? `It is already ${status}.` : `${found.status} → ${status} is not an allowed move.`;
      return fail(res, 409, 'INVALID_TRANSITION', `The status was not changed. ${why}`, {
        current_status: found.status,
        requested_status: status,
        allowed_next: rules.allowedNext(found.status),
      });
    }
    res.locals.step('workflow');
    const previous = store.setStatus(found, status);
    res.locals.step('data');
    res.json({ previous_status: previous, application: decorate(found) });
  });

  // Helpers for the visual UI (not part of the three required endpoints).
  app.get('/api/requests', (req, res) => res.json({ items: requestLog }));
  app.get('/api/history', (req, res) => res.json({ items: store.history.slice(-50).reverse() }));
  app.post('/api/reset', (req, res) => {
    store.reset();
    requestLog.length = 0;
    res.json({ ok: true, applications: store.applications.length });
  });

  if (options.validationRunner) app.use('/api/validation', options.validationRunner);

  // Malformed JSON and other errors.
  app.use('/api', (err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      if (res.locals.step) res.locals.step('validator', 'fail');
      return fail(res, 400, 'INVALID_JSON', 'The request body is not valid JSON.');
    }
    if (err && err.type === 'entity.too.large') return fail(res, 413, 'TOO_LARGE', 'The request body is too large.');
    console.error(err);
    return fail(res, 500, 'SERVER_ERROR', 'Something went wrong on the server.');
  });
  app.use('/api', (req, res) => fail(res, 404, 'NO_SUCH_ENDPOINT', `${req.method} ${req.originalUrl} is not an endpoint of this API.`));

  if (options.publicDir !== false) {
    app.use(express.static(options.publicDir || path.join(root, 'public')));
  }

  app.locals.store = store;
  return app;
}

module.exports = { createApp };
