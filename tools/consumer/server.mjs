import '@angular/compiler';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideServerRendering, renderApplication } from '@angular/platform-server';
import { readFileSync, writeFileSync } from 'node:fs';
// Normally defined by Angular's server builder; this fixture runs ngc output directly.
globalThis.ngServerMode = true;
const { App, providers } = await import('./compiled/app.js');
const html = await renderApplication(
  context => bootstrapApplication(App, { providers: [...providers, provideServerRendering()] }, context),
  { document: readFileSync('dist/browser/index.html', 'utf8'), url: 'http://localhost/', allowedHosts: ['localhost'] },
);
if (!html.includes('>Read</button>') || html.includes('>Write</span>') || !html.includes('ngh=')) throw Error(html);
writeFileSync('dist/browser/index.html', html.replace('</app-root>', '</app-root><script>window.originalButton=document.querySelector("button")</script>'));
