import '@angular/compiler';
import { Component, enableProdMode, provideZonelessChangeDetection, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { JSDOM } from 'jsdom';
import { NgxCanDirective, PermissionsService, providePermissions } from '../dist/ngx-access-rules/fesm2022/ngx-access-rules.mjs';
import { writeFileSync } from 'node:fs';

enableProdMode();
const dom = new JSDOM('<bench-root></bench-root>');
globalThis.document = dom.window.document;
globalThis.window = dom.window;
class Bench { rows = signal([]); }
Component({
  selector: 'bench-root', imports: [NgxCanDirective],
  template: '@for (row of rows(); track row) { <span *ngxCan="row">ok</span> }',
})(Bench);
const app = await bootstrapApplication(Bench, { providers: [provideZonelessChangeDetection(), providePermissions()] });
const service = app.injector.get(PermissionsService);
const results = [];
async function time(name, task) {
  const samples = [];
  for (let i = 0; i < 6; i++) {
    const start = performance.now();
    await task();
    if (i) samples.push(performance.now() - start);
  }
  results.push([name, samples.sort((a, b) => a - b)[2].toFixed(2)]);
}
for (const size of [100, 1000, 10000]) {
  const permissions = Array.from({ length: size }, (_, i) => `p.${i}`);
  await time(`Replace ${size} direct grants`, () => service.setAccess({ roles: [], permissions }));
  await time(`1000 checks against ${size} grants`, async () => {
    for (let i = 0; i < 1000; i++) await service.check(permissions[i % size]);
  });
}
let nested = 'p.0';
for (let i = 0; i < 50; i++) nested = { not: nested };
await time('100 checks, 50 nested operators', async () => {
  for (let i = 0; i < 100; i++) await service.check(nested);
});
service.grant('async', async () => true);
await time('100 parallel async checks', () => Promise.all(Array.from({ length: 100 }, () => service.check('async'))));
for (const size of [100, 1000]) {
  const rows = Array.from({ length: size }, (_, i) => `p.${i}`);
  app.components[0].instance.rows.set(rows);
  await app.whenStable();
  await time(`${size} directives: logout, restore and render`, async () => {
    service.reset();
    await app.whenStable();
    service.setAccess({ roles: [], permissions: rows });
    await app.whenStable();
    const count = document.querySelectorAll('span').length;
    if (count !== size) throw Error(`Expected ${size} views, got ${count}: ${document.body.innerHTML.slice(0, 300)}`);
  });
}
app.destroy();
dom.window.close();
const report = `# Benchmark results

Run \`npm run build:lib\` then \`npm run benchmark\`. Median elapsed milliseconds over five samples after one warm-up, Node ${process.version} on ${process.platform} ${process.arch}, Angular production mode, JIT with jsdom. Async callbacks return resolved promises. These are local measurements, not browser latency guarantees.

| Operation | Median (ms) |
|---|---:|
${results.map(([label, ms]) => `| ${label} | ${ms} |`).join('\n')}
`;
console.log(report);
writeFileSync('docs/BENCHMARKS.md', report);
