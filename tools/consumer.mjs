import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, basename } from 'node:path';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const base = join(tmpdir(), 'opencode');
const cwd = mkdtempSync(join(existsSync(base) ? base : tmpdir(), 'permissions-consumer-'));
const run = (...args) => execFileSync(process.execPath, args, { cwd, stdio: 'inherit' });
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lib = resolve('dist/ngx-access-rules');
const version = JSON.parse(readFileSync(join(lib, 'package.json'))).version;
try {
  cpSync('tools/consumer', cwd, { recursive: true });
  run(process.env.npm_execpath, 'pack', lib, '--silent');
  const dependencies = { ...pkg.dependencies, 'ngx-access-rules': `file:ngx-access-rules-${version}.tgz` };
  const devDependencies = {};
  for (const name of ['@angular/build', '@angular/cli', '@angular/compiler-cli', '@angular/platform-server', 'typescript']) {
    devDependencies[name] = JSON.parse(readFileSync(`node_modules/${name}/package.json`)).version;
  }
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, type: 'module', dependencies, devDependencies }));
  run(process.env.npm_execpath, 'install', '--no-audit', '--no-fund', '--prefer-offline');
  const installed = join(cwd, 'node_modules/ngx-access-rules');
  for (const path of ['LICENSE', 'API.md', 'MIGRATION.md', 'api-manifest.json', 'llms-full.txt']) {
    assert.ok(existsSync(join(installed, path)), path);
  }
  const legacy = join(cwd, 'src/legacy.html');
  writeFileSync(legacy, `<div *ngxPermissionsOnly="'read'"></div>`);
  run(join(installed, 'schematics/cli.cjs'), '--permissions=read', '--dry-run');
  assert.match(readFileSync(legacy, 'utf8'), /ngxPermissionsOnly/);
  run('node_modules/@angular/cli/bin/ng.js', 'generate', 'ngx-access-rules:migrate', '--permissions=read');
  assert.match(readFileSync(legacy, 'utf8'), /\*ngxCan=/);
  cpSync(join(installed, 'examples'), join(cwd, 'src/examples'), { recursive: true });
  const snippets = name => [...readFileSync(join(installed, name), 'utf8').matchAll(/```ts\r?\n([\s\S]*?)```/g)].map(m => m[1]);
  const migration = snippets('MIGRATION.md');
  for (const [file, fragment] of [['access.rules', 'export const deleteUser'], ['delete-button', 'export class DeleteButton'],
    ['session-access', 'export class SessionAccess'], ['profile-guard', 'export const profileGuard']]) {
    writeFileSync(join(cwd, `src/${file}.ts`), migration.find(code => code.includes(fragment)));
  }
  writeFileSync(join(cwd, 'src/readme.ts'), snippets('README.md')[0]);
  // Exported guide snippets are complete modules. Fragments and the migration steps above are not.
  const guides = JSON.parse(readFileSync(join(installed, 'api-manifest.json'), 'utf8')).documentation;
  for (const guide of guides.filter(name => name !== 'MIGRATION.md')) {
    snippets(guide).filter(code => /^export /m.test(code)).forEach((code, index) =>
      writeFileSync(join(cwd, `src/guide-${guide.slice(0, -3)}-${index}.ts`), code));
  }
  run('node_modules/typescript/bin/tsc', '--ignoreConfig', '--noEmit', '--strict', '--module', 'preserve', '--target', 'es2022', 'schema.ts');
  run('node_modules/@angular/compiler-cli/bundles/src/bin/ngc.js', '-p', 'tsconfig.json');
  run('node_modules/@angular/cli/bin/ng.js', 'build');
  run('server.mjs');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' || /NG05\d+/.test(m.text())) errors.push(m.text()); });
    await page.route('http://localhost/**', route => {
      const file = basename(new URL(route.request().url()).pathname) || 'index.html';
      const path = join(cwd, 'dist/browser', file);
      return existsSync(path) ? route.fulfill({ path }) : route.abort();
    });
    await page.goto('http://localhost/');
    await page.waitForSelector('body[data-ready]', { timeout: 5000 }).catch(() => { throw Error(errors.join('\n') || 'Hydration timed out'); });
    assert.ok(await page.evaluate(() => window.originalButton === document.querySelector('button')), 'Expected SSR button reuse');
    await page.getByRole('button').click();
    await page.waitForSelector('button', { state: 'detached' });
    assert.deepEqual(errors, []);
    console.log('Installed package, strict types, schematic, production build, SSR and hydration passed.');
  } finally { await browser.close(); }
} finally { rmSync(cwd, { force: true, recursive: true, maxRetries: 3 }); }
