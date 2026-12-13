#!/usr/bin/env node
const fs = require('node:fs');
const { parseArgs } = require('node:util');
const { run } = require('./index.cjs');
const { values } = parseArgs({ options: {
  'dry-run': { type: 'boolean' }, write: { type: 'boolean' },
  permissions: { type: 'string' }, roles: { type: 'string' },
} });
const write = values.write && !values['dry-run'];
if (!write) console.log('Dry run. Pass --write to apply changes.');
const files = fs.globSync('**/*.{ts,html}', { exclude: ['**/node_modules/**', '**/dist/**', '**/coverage/**', '**/out-tsc/**'] })
  .filter(path => fs.lstatSync(path).isFile());
const reviews = run(files, path => fs.readFileSync(path, 'utf8'), (path, text) => {
  if (write) fs.writeFileSync(path, text);
}, values, console.log);
if (reviews) process.exitCode = 2;
