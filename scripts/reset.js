'use strict';
// Rebuilds the working copy from the original input (stop the server first).
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', 'output', 'applications.working.json');
if (fs.existsSync(file)) fs.unlinkSync(file);
console.log('Working copy removed. It is rebuilt from data/original/practice-data.csv on the next start.');
