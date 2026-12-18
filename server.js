'use strict';
const path = require('path');
const { createApp } = require('./src/app');
const { validationRouter } = require('./src/validation');

const root = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const app = createApp({
  validationRunner: validationRouter(createApp, {
    outputDir: path.join(root, 'output'),
    dataDir: path.join(root, 'data', 'original'),
  }),
});

const server = app.listen(PORT, HOST, () => {
  const { store } = app.locals;
  console.log('');
  console.log(`  Application API is running with ${store.applications.length} applications.`);
  console.log('');
  console.log(`  App:       http://localhost:${PORT}`);
  console.log(`  API:       http://localhost:${PORT}/api/applications`);
  console.log('');
  console.log('  Press Ctrl+C to stop.');
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Stop the other program, or run: PORT=3001 npm start`);
    process.exit(1);
  }
  throw err;
});
