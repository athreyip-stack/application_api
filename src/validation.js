'use strict';
// Server-side validation runner: each case sends a real HTTP request to a fresh,
// in-memory copy of the original data, so results are repeatable and the working
// copy used by the app is never touched.

const fs = require('fs');
const path = require('path');
const express = require('express');
const { toCsv, parseCsv } = require('./csv');
const { CASES, runCase, caseList } = require('./cases');

async function runOne(c, createApp) {
  const app = createApp({ workingFile: null, publicDir: false });
  const profile = app.locals.store.profile;
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const { port } = server.address();
  const send = async (req) => {
    const init = { method: req.method, headers: {} };
    if (req.raw !== undefined || req.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = req.raw !== undefined ? req.raw : JSON.stringify(req.body);
    }
    const res = await fetch(`http://127.0.0.1:${port}${req.path}`, init);
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); } catch { body = { raw: text }; }
    return { status: res.status, body, trace: res.headers.get('x-request-trace') || '' };
  };
  try {
    return await runCase(c, send, profile);
  } finally {
    server.close();
  }
}

async function runCases(createApp, ids) {
  const chosen = ids && ids.length ? CASES.filter((c) => ids.includes(c.id)) : CASES;
  const results = [];
  for (const c of chosen) results.push(await runOne(c, createApp));
  return results;
}

function writeOutputs(results, outputDir, dataDir) {
  const evidenceDir = path.join(outputDir, 'evidence');
  fs.mkdirSync(evidenceDir, { recursive: true });
  for (const r of results) fs.writeFileSync(path.join(evidenceDir, `${r.test_id}.json`), JSON.stringify(r, null, 2) + '\n');
  // Same columns as data/original/validation-template.csv.
  const header = parseCsv(fs.readFileSync(path.join(dataDir, 'validation-template.csv'), 'utf8')).header;
  fs.writeFileSync(path.join(outputDir, 'validation-results.csv'), toCsv(header, results));
  fs.writeFileSync(path.join(outputDir, 'validation-results.json'), JSON.stringify({ ran_at: new Date().toISOString(), results }, null, 2) + '\n');
}

function validationRouter(createApp, { outputDir, dataDir }) {
  const router = express.Router();
  router.get('/cases', (req, res) => res.json({ items: caseList() }));
  router.post('/run', async (req, res, next) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids : null;
      const results = await runCases(createApp, ids);
      const wroteFiles = !ids || ids.length === CASES.length;
      if (wroteFiles) writeOutputs(results, outputDir, dataDir);
      res.json({ wrote_files: wroteFiles, results });
    } catch (err) { next(err); }
  });
  return router;
}

module.exports = { CASES, runCases, writeOutputs, validationRouter };
