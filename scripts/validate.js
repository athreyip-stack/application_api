'use strict';
// Runs every validation case and writes output/validation-results.csv
// (same columns as data/original/validation-template.csv) plus one evidence
// file per case in output/evidence/.
const path = require('path');
const { createApp } = require('../src/app');
const { runCases, writeOutputs } = require('../src/validation');

(async () => {
  const root = path.join(__dirname, '..');
  const results = await runCases(createApp);
  writeOutputs(results, path.join(root, 'output'), path.join(root, 'data', 'original'));
  for (const r of results) {
    console.log(`${r.pass_fail === 'PASS' ? 'PASS' : 'FAIL'}  ${r.test_id}  ${r.test_case}`);
    console.log(`      expected: ${r.expected}`);
    console.log(`      observed: ${r.observed}`);
  }
  const failed = results.filter((r) => r.pass_fail !== 'PASS').length;
  console.log(`\n${results.length - failed} of ${results.length} passed. Results: output/validation-results.csv · evidence: output/evidence/`);
  process.exit(failed ? 1 : 0);
})();
