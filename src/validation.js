'use strict';
// Validation cases for the three endpoints. Each case runs against a fresh,
// in-memory copy of the original data, so results are repeatable and the
// working copy used by the app is never touched.

const fs = require('fs');
const path = require('path');
const express = require('express');
const { toCsv, parseCsv } = require('./csv');

const CASES = [
  {
    id: 'T01', category: 'normal', endpoint: 'POST /api/applications',
    title: 'Normal input: create an application with valid fields',
    request: { method: 'POST', path: '/api/applications', body: { role: 'agent', reviewer_role: 'recruiter', submitted_date: '2026-12-18' } },
    expected: (p) => `201; new id APPLICATION-${String(p.rows + 1).padStart(4, '0')}; status pending`,
    check: (r, p) => r.status === 201 && r.body.application?.application_id === `APPLICATION-${String(p.rows + 1).padStart(4, '0')}` && r.body.application?.status === 'pending',
    observed: (r) => r.status === 201 ? `201; id ${r.body.application.application_id}; status ${r.body.application.status}` : `${r.status}; ${r.body.message}`,
  },
  {
    id: 'T02', category: 'missing', endpoint: 'POST /api/applications',
    title: 'Missing or empty input: create with an empty body',
    request: { method: 'POST', path: '/api/applications', body: {} },
    expected: () => '400 VALIDATION_FAILED; role, reviewer_role and submitted_date are required',
    check: (r) => r.status === 400 && r.body.error === 'VALIDATION_FAILED' && ['role', 'reviewer_role', 'submitted_date'].every((f) => r.body.details?.some((d) => d.field === f && /required/.test(d.message))),
    observed: (r) => `${r.status} ${r.body.error}; ${(r.body.details || []).map((d) => `${d.field} ${d.message}`).join('; ')}`,
  },
  {
    id: 'T03', category: 'constraint', endpoint: 'PATCH /api/applications/:id/status',
    title: 'Constraint violation: move a closed application back to pending',
    request: { method: 'PATCH', path: '/api/applications/APPLICATION-0004/status', body: { status: 'pending' } },
    expected: () => '409 INVALID_TRANSITION; closed → pending is not allowed; record unchanged',
    check: (r) => r.status === 409 && r.body.error === 'INVALID_TRANSITION' && r.body.current_status === 'closed',
    observed: (r) => `${r.status} ${r.body.error}; current ${r.body.current_status}; allowed next: ${(r.body.allowed_next || []).join(', ')}`,
  },
  {
    id: 'T04', category: 'normal', endpoint: 'GET /api/applications',
    title: 'List every application',
    request: { method: 'GET', path: '/api/applications' },
    expected: (p) => `200; total ${p.rows} (rows in practice-data.csv)`,
    check: (r, p) => r.status === 200 && r.body.total === p.rows && r.body.items.length === p.rows,
    observed: (r) => `${r.status}; total ${r.body.total}; items ${r.body.items?.length}`,
  },
  {
    id: 'T05', category: 'normal', endpoint: 'GET /api/applications',
    title: 'List with filter status=pending',
    request: { method: 'GET', path: '/api/applications?status=pending' },
    expected: (p) => `200; ${p.counts.status.pending} items, all pending`,
    check: (r, p) => r.status === 200 && r.body.total === p.counts.status.pending && r.body.items.every((a) => a.status === 'pending'),
    observed: (r) => `${r.status}; total ${r.body.total}; statuses ${[...new Set((r.body.items || []).map((a) => a.status))].join(', ')}`,
  },
  {
    id: 'T06', category: 'constraint', endpoint: 'GET /api/applications',
    title: 'List with an unknown status filter (banana)',
    request: { method: 'GET', path: '/api/applications?status=banana' },
    expected: () => '400 INVALID_FILTER',
    check: (r) => r.status === 400 && r.body.error === 'INVALID_FILTER',
    observed: (r) => `${r.status} ${r.body.error}; ${(r.body.details || []).map((d) => `${d.field} ${d.message}`).join('; ')}`,
  },
  {
    id: 'T07', category: 'normal', endpoint: 'PATCH /api/applications/:id/status',
    title: 'Move APPLICATION-0001 from pending to open',
    request: { method: 'PATCH', path: '/api/applications/APPLICATION-0001/status', body: { status: 'open' } },
    expected: () => '200; previous pending; now open',
    check: (r) => r.status === 200 && r.body.previous_status === 'pending' && r.body.application?.status === 'open',
    observed: (r) => r.status === 200 ? `200; previous ${r.body.previous_status}; now ${r.body.application.status}` : `${r.status} ${r.body.error}`,
  },
  {
    id: 'T08', category: 'missing', endpoint: 'PATCH /api/applications/:id/status',
    title: 'Change status with an empty body',
    request: { method: 'PATCH', path: '/api/applications/APPLICATION-0001/status', body: {} },
    expected: () => '400 VALIDATION_FAILED; status is required',
    check: (r) => r.status === 400 && r.body.details?.some((d) => d.field === 'status' && /required/.test(d.message)),
    observed: (r) => `${r.status} ${r.body.error}; ${(r.body.details || []).map((d) => `${d.field} ${d.message}`).join('; ')}`,
  },
  {
    id: 'T09', category: 'constraint', endpoint: 'PATCH /api/applications/:id/status',
    title: 'Change status to an unknown value (banana)',
    request: { method: 'PATCH', path: '/api/applications/APPLICATION-0001/status', body: { status: 'banana' } },
    expected: () => '400 VALIDATION_FAILED; status must be pending, open or closed',
    check: (r) => r.status === 400 && r.body.details?.some((d) => d.field === 'status' && /one of/.test(d.message)),
    observed: (r) => `${r.status} ${r.body.error}; ${(r.body.details || []).map((d) => `${d.field} ${d.message}`).join('; ')}`,
  },
  {
    id: 'T10', category: 'constraint', endpoint: 'PATCH /api/applications/:id/status',
    title: 'Change status of an id that does not exist',
    request: { method: 'PATCH', path: '/api/applications/APPLICATION-9999/status', body: { status: 'open' } },
    expected: () => '404 NOT_FOUND',
    check: (r) => r.status === 404 && r.body.error === 'NOT_FOUND',
    observed: (r) => `${r.status} ${r.body.error}; ${r.body.message}`,
  },
  {
    id: 'T11', category: 'constraint', endpoint: 'POST /api/applications',
    title: 'Create with a placeholder date ("Submitted Date 9")',
    request: { method: 'POST', path: '/api/applications', body: { role: 'owner', reviewer_role: 'viewer', submitted_date: 'Submitted Date 9' } },
    expected: () => '400 VALIDATION_FAILED; submitted_date must be ISO 8601',
    check: (r) => r.status === 400 && r.body.details?.some((d) => d.field === 'submitted_date' && /ISO/.test(d.message)),
    observed: (r) => `${r.status} ${r.body.error}; ${(r.body.details || []).map((d) => `${d.field} ${d.message}`).join('; ')}`,
  },
  {
    id: 'T12', category: 'constraint', endpoint: 'POST /api/applications',
    title: 'Create with a status already set (closed)',
    request: { method: 'POST', path: '/api/applications', body: { role: 'requester', reviewer_role: 'recruiter', submitted_date: '2026-12-18', status: 'closed' } },
    expected: () => '400 VALIDATION_FAILED; status must not be sent',
    check: (r) => r.status === 400 && r.body.details?.some((d) => d.field === 'status'),
    observed: (r) => `${r.status} ${r.body.error}; ${(r.body.details || []).map((d) => `${d.field} ${d.message}`).join('; ')}`,
  },
  {
    id: 'T13', category: 'missing', endpoint: 'POST /api/applications',
    title: 'Create with a body that is not valid JSON',
    request: { method: 'POST', path: '/api/applications', raw: '{"role": "agent",' },
    expected: () => '400 INVALID_JSON',
    check: (r) => r.status === 400 && r.body.error === 'INVALID_JSON',
    observed: (r) => `${r.status} ${r.body.error}; ${r.body.message}`,
  },
];

async function runOne(c, createApp) {
  const app = createApp({ workingFile: null, publicDir: false });
  const profile = app.locals.store.profile;
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const { port } = server.address();
  const req = c.request;
  const init = { method: req.method, headers: {} };
  if (req.raw !== undefined || req.body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = req.raw !== undefined ? req.raw : JSON.stringify(req.body);
  }
  const ranAt = new Date().toISOString();
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${port}${req.path}`, init);
  } finally {
    server.close();
  }
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { raw: text }; }
  const r = { status: res.status, body, trace: res.headers.get('x-request-trace') || '' };
  const pass = Boolean(c.check(r, profile));
  return {
    test_id: c.id,
    test_case: c.title,
    category: c.category,
    endpoint: c.endpoint,
    request: { method: req.method, path: req.path, body: req.raw !== undefined ? req.raw : req.body },
    expected: c.expected(profile),
    observed: c.observed(r),
    pass_fail: pass ? 'PASS' : 'FAIL',
    evidence: `output/evidence/${c.id}.json`,
    response: { status: r.status, trace: r.trace, body: r.body },
    ran_at: ranAt,
  };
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
  router.get('/cases', (req, res) => {
    res.json({ items: CASES.map(({ id, category, endpoint, title, request }) => ({ id, category, endpoint, title, request })) });
  });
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
