'use strict';
// Reads and checks the supplied input files (as text) and reports what it found.
// No file-system access here, so the same code runs on the server and in the browser demo.

const { parseCsv } = require('./csv');
const rules = require('./rules');

function profileInput({ csvText, dictText, jsonText }) {
  const { header, records } = parseCsv(csvText);
  const dictionary = parseCsv(dictText).records;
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
  if (typeof jsonText === 'string') {
    const json = JSON.parse(jsonText);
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

module.exports = { profileInput };
