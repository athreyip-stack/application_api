'use strict';
// Express server: turns HTTP requests into calls to the shared handler.
const path = require('path');
const express = require('express');
const { Store } = require('./store');
const { loadProfile, filePersist } = require('./file-store');
const { createHandler } = require('./handlers');

function createApp(options = {}) {
  const root = path.join(__dirname, '..');
  const dataDir = options.dataDir || path.join(root, 'data', 'original');
  const workingFile = options.workingFile === undefined ? path.join(root, 'output', 'applications.working.json') : options.workingFile;
  const store = new Store({ profile: loadProfile(dataDir), persist: workingFile ? filePersist(workingFile) : null });
  const { handle } = createHandler({ store, workingCopy: workingFile ? path.relative(root, workingFile) : '(in memory)' });
  const app = express();

  app.disable('x-powered-by');
  app.set('etag', false);
  app.use('/api', express.json({ limit: '20kb' }));
  // Bad JSON is passed to the handler so it answers like any other validation error.
  app.use('/api', (err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') { req.bodyError = 'invalid_json'; return next(); }
    if (err && err.type === 'entity.too.large') { req.bodyError = 'too_large'; return next(); }
    return next(err);
  });
  if (options.validationRunner) app.use('/api/validation', options.validationRunner);

  app.use('/api', (req, res, next) => {
    try {
      const out = handle({
        method: req.method,
        path: req.baseUrl + req.path,
        url: req.originalUrl,
        query: req.query,
        body: req.bodyError ? undefined : req.body,
        bodyError: req.bodyError,
      });
      res.status(out.status).set(out.headers).json(out.body);
    } catch (err) { next(err); }
  });
  app.use('/api', (err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'SERVER_ERROR', message: 'Something went wrong on the server.' });
  });

  if (options.publicDir !== false) {
    app.use(express.static(options.publicDir || path.join(root, 'public')));
  }

  app.locals.store = store;
  return app;
}

module.exports = { createApp };
