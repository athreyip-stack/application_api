'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');
const { runCases, CASES } = require('../src/validation');
const rules = require('../src/rules');
const { parseCsv, toCsv } = require('../src/csv');

async function withServer(options, fn) {
  const app = createApp({ workingFile: null, publicDir: false, ...options });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
    });
    return { status: res.status, body: await res.json(), headers: res.headers };
  };
  try { await fn(call, app); } finally { server.close(); }
}

test('input: all 24 rows load and match mock-input.json', () => {
  const app = createApp({ workingFile: null, publicDir: false });
  const p = app.locals.store.profile;
  assert.equal(p.rows, 24);
  assert.deepEqual(p.counts.status, { pending: 10, open: 9, closed: 5 });
  assert.equal(p.cross_check.matches_csv, true);
  assert.equal(p.non_iso_submitted_dates, 24);
});

test('list returns every application and filters by status, role and reviewer_role', async () => {
  await withServer({}, async (call) => {
    const all = await call('GET', '/api/applications');
    assert.equal(all.status, 200);
    assert.equal(all.body.total, 24);
    const f = await call('GET', '/api/applications?status=OPEN&role=owner&reviewer_role=recruiter');
    assert.equal(f.status, 200);
    assert.ok(f.body.items.every((a) => a.status === 'open' && a.role === 'owner' && a.reviewer_role === 'recruiter'));
    assert.equal((await call('GET', '/api/applications?role=pilot')).status, 400);
  });
});

test('create assigns the next id, starts as pending and keeps placeholders in old rows untouched', async () => {
  await withServer({}, async (call) => {
    const r = await call('POST', '/api/applications', { role: 'Agent', reviewer_role: 'viewer', submitted_date: '2026-12-18T10:30:00Z' });
    assert.equal(r.status, 201);
    assert.equal(r.body.application.application_id, 'APPLICATION-0025');
    assert.equal(r.body.application.role, 'agent');
    assert.equal(r.body.application.status, 'pending');
    assert.equal(r.headers.get('location'), '/api/applications/APPLICATION-0025');
    const first = await call('GET', '/api/applications/APPLICATION-0001');
    assert.equal(first.body.application.submitted_date, 'Submitted Date 1');
    assert.equal(first.body.application.submitted_date_is_iso, false);
  });
});

test('create rejects unknown fields, wrong types and impossible dates', async () => {
  await withServer({}, async (call) => {
    const r = await call('POST', '/api/applications', { role: 7, reviewer_role: 'viewer', submitted_date: '2026-02-30', colour: 'red' });
    assert.equal(r.status, 400);
    const fields = r.body.details.map((d) => d.field).sort();
    assert.deepEqual(fields, ['colour', 'role', 'submitted_date']);
  });
});

test('status: every allowed move works and every other move is refused with 409', async () => {
  for (const from of rules.STATUSES) {
    for (const to of rules.STATUSES) {
      await withServer({}, async (call, app) => {
        const target = app.locals.store.list({ status: from })[0];
        const r = await call('PATCH', `/api/applications/${target.application_id}/status`, { status: to });
        if (rules.findTransition(from, to)) {
          assert.equal(r.status, 200, `${from} → ${to}`);
          assert.equal(r.body.previous_status, from);
          assert.equal(r.body.application.status, to);
        } else {
          assert.equal(r.status, 409, `${from} → ${to}`);
          assert.equal(app.locals.store.get(target.application_id).status, from, 'record unchanged');
        }
      });
    }
  }
});

test('requests carry a trace of the path they took', async () => {
  await withServer({}, async (call) => {
    const ok = await call('POST', '/api/applications', { role: 'owner', reviewer_role: 'recruiter', submitted_date: '2026-12-18' });
    assert.equal(ok.headers.get('x-request-trace'), 'router:ok,validator:ok,data:ok');
    const bad = await call('PATCH', '/api/applications/APPLICATION-0004/status', { status: 'pending' });
    assert.equal(bad.headers.get('x-request-trace'), 'router:ok,validator:ok,workflow:fail');
  });
});

test('working copy is written separately and the original input is never changed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'appapi-'));
  const workingFile = path.join(dir, 'working.json');
  const original = path.join(__dirname, '..', 'data', 'original', 'practice-data.csv');
  const before = fs.readFileSync(original, 'utf8');
  await withServer({ workingFile }, async (call) => {
    await call('PATCH', '/api/applications/APPLICATION-0001/status', { status: 'open' });
  });
  const saved = JSON.parse(fs.readFileSync(workingFile, 'utf8'));
  assert.equal(saved.applications.find((a) => a.application_id === 'APPLICATION-0001').status, 'open');
  assert.equal(saved.history.length, 1);
  assert.equal(fs.readFileSync(original, 'utf8'), before);
  // A restart picks up the working copy.
  const again = createApp({ workingFile, publicDir: false });
  assert.equal(again.locals.store.get('APPLICATION-0001').status, 'open');
});

test('csv writer round-trips commas, quotes and newlines', () => {
  const rows = [{ a: 'x,y', b: 'say "hi"', c: 'line1\nline2' }];
  assert.deepEqual(parseCsv(toCsv(['a', 'b', 'c'], rows)).records, rows);
});

test('every validation case passes', async () => {
  const results = await runCases(createApp);
  assert.equal(results.length, CASES.length);
  for (const r of results) assert.equal(r.pass_fail, 'PASS', `${r.test_id}: ${r.observed}`);
});
