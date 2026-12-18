'use strict';
// Data store: reads the original input files (never modified), keeps a separate
// working copy on disk, and records what changed between input and output.

const fs = require('fs');
const path = require('path');
const { parseCsv } = require('./csv');
const rules = require('./rules');

function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

function profileInput(dataDir) {
  const csvPath = path.join(dataDir, 'practice-data.csv');
  const dictPath = path.join(dataDir, 'data-dictionary.csv');
  const jsonPath = path.join(dataDir, 'mock-input.json');

  const { header, records } = parseCsv(readText(csvPath));
  const dictionary = parseCsv(readText(dictPath)).records;
  const issues = [];

  const dictFields = dictionary.map((d) => d.field);
  const missingCols = rules.FIELDS.filter((f) => !header.includes(f));
  const extraCols = header.filter((f) => !rules.FIELDS.includes(f));
  if (missingCols.length) issues.push({ level: 'error', message: `practice-data.csv is missing columns: ${missingCols.join(', ')}` });
  if (extraCols.length) issues.push({ level: 'warning', message: `practice-data.csv has columns not in the API: ${extraCols.join(', ')}` });
  const undocumented = header.filter((f) => !dictFields.includes(f));
  if (undocumented.length) issues.push({ level: 'warning', message: `Columns not described in data-dictionary.csv: ${undocumented.join(', ')}` });

  const seen = new Set();
  let nonIsoDates = 0;
  records.forEach((r, i) => {
    const line = i + 2;
    if (!rules.ID_PATTERN.test(r.application_id)) issues.push({ level: 'error', message: `Line ${line}: application_id "${r.application_id}" does not match APPLICATION-0000` });
    if (seen.has(r.application_id)) issues.push({ level: 'error', message: `Line ${line}: duplicate application_id ${r.application_id}` });
    seen.add(r.application_id);
    if (!rules.STATUSES.includes(r.status)) issues.push({ level: 'error', message: `Line ${line}: unknown status "${r.status}"` });
    if (!rules.ROLES.includes(r.role)) issues.push({ level: 'error', message: `Line ${line}: unknown role "${r.role}"` });
    if (!rules.REVIEWER_ROLES.includes(r.reviewer_role)) issues.push({ level: 'error', message: `Line ${line}: unknown reviewer_role "${r.reviewer_role}"` });
    for (const f of rules.FIELDS) if ((r[f] ?? '') === '') issues.push({ level: 'warning', message: `Line ${line}: ${f} is empty (kept empty, not filled in)` });
    if (r.submitted_date && !rules.isIsoDate(r.submitted_date)) nonIsoDates++;
  });
  if (nonIsoDates) {
    issues.push({
      level: 'warning',
      message: `${nonIsoDates} of ${records.length} submitted_date values are placeholders such as "Submitted Date 1", not ISO dates as data-dictionary.csv describes. They are kept exactly as supplied and flagged; new applications must send an ISO date.`,
    });
  }

  let jsonCheck = { file: 'mock-input.json', present: false, matches_csv: false, records: 0 };
  if (fs.existsSync(jsonPath)) {
    const json = JSON.parse(readText(jsonPath));
    const same = Array.isArray(json) && json.length === records.length &&
      json.every((j, i) => rules.FIELDS.every((f) => String(j[f]) === String(records[i][f])));
    jsonCheck = { file: 'mock-input.json', present: true, matches_csv: same, records: Array.isArray(json) ? json.length : 0 };
    if (!same) issues.push({ level: 'warning', message: 'mock-input.json does not match practice-data.csv record for record' });
  }

  const counts = (field, values) => Object.fromEntries(values.map((v) => [v, records.filter((r) => r[field] === v).length]));
  return {
    source: 'data/original/practice-data.csv',
    rows: records.length,
    columns: header,
    dictionary,
    counts: {
      status: counts('status', rules.STATUSES),
      role: counts('role', rules.ROLES),
      reviewer_role: counts('reviewer_role', rules.REVIEWER_ROLES),
    },
    non_iso_submitted_dates: nonIsoDates,
    cross_check: jsonCheck,
    issues,
    records,
  };
}

class Store {
  constructor({ dataDir, workingFile }) {
    this.dataDir = dataDir;
    this.workingFile = workingFile;
    this.profile = profileInput(dataDir);
    if (this.profile.issues.some((i) => i.level === 'error')) {
      throw new Error('Input data has errors:\n' + this.profile.issues.filter((i) => i.level === 'error').map((i) => ' - ' + i.message).join('\n'));
    }
    if (workingFile && fs.existsSync(workingFile)) {
      const saved = JSON.parse(readText(workingFile));
      this.applications = saved.applications;
      this.history = saved.history || [];
    } else {
      this.reset();
    }
  }

  reset() {
    this.applications = this.profile.records.map((r) => ({
      application_id: r.application_id,
      role: r.role,
      status: r.status,
      submitted_date: r.submitted_date,
      reviewer_role: r.reviewer_role,
      source: 'practice-data.csv',
    }));
    this.history = [];
    this.save();
  }

  save() {
    if (!this.workingFile) return;
    fs.mkdirSync(path.dirname(this.workingFile), { recursive: true });
    const tmp = this.workingFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({
      note: 'Working copy. The original input in data/original is never changed.',
      saved_at: new Date().toISOString(),
      applications: this.applications,
      history: this.history,
    }, null, 2));
    fs.renameSync(tmp, this.workingFile);
  }

  list(filters = {}) {
    return this.applications.filter((a) => Object.entries(filters).every(([k, v]) => v === undefined || a[k] === v));
  }

  get(id) {
    return this.applications.find((a) => a.application_id === id) || null;
  }

  nextId() {
    const max = this.applications.reduce((m, a) => {
      const hit = rules.ID_PATTERN.exec(a.application_id);
      return hit ? Math.max(m, Number(hit[1])) : m;
    }, 0);
    return `APPLICATION-${String(max + 1).padStart(4, '0')}`;
  }

  create({ role, reviewer_role, submitted_date }) {
    const app = {
      application_id: this.nextId(),
      role,
      status: 'pending',
      submitted_date,
      reviewer_role,
      source: 'api',
    };
    this.applications.push(app);
    this.history.push({ at: new Date().toISOString(), application_id: app.application_id, change: 'created', status: 'pending' });
    this.save();
    return app;
  }

  setStatus(app, to) {
    const from = app.status;
    app.status = to;
    this.history.push({ at: new Date().toISOString(), application_id: app.application_id, change: 'status', from, to });
    this.save();
    return from;
  }
}

module.exports = { Store, profileInput };
