'use strict';
// Server-side helpers: read the original input files from disk and keep the
// working copy in a JSON file.

const fs = require('fs');
const path = require('path');
const { profileInput } = require('./profile');

function loadProfile(dataDir) {
  const read = (name) => fs.readFileSync(path.join(dataDir, name), 'utf8');
  const jsonPath = path.join(dataDir, 'mock-input.json');
  return profileInput({
    csvText: read('practice-data.csv'),
    dictText: read('data-dictionary.csv'),
    jsonText: fs.existsSync(jsonPath) ? fs.readFileSync(jsonPath, 'utf8') : undefined,
  });
}

function filePersist(file) {
  return {
    read() {
      return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    },
    write(data) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
      fs.renameSync(tmp, file);
    },
  };
}

module.exports = { loadProfile, filePersist };
