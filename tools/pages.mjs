import { copyFileSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

process.chdir('dist/demo/browser');
copyFileSync('index.html', '404.html');
const guides = globSync('*.md');
const routes = [...guides.map(file => `docs/${file.slice(0, -3)}`), 'denied',
  'protected/file.read', 'protected/file.edit', 'protected/file.delete'];
for (const route of routes) {
  mkdirSync(route, { recursive: true });
  copyFileSync('index.html', `${route}/index.html`);
}

// GitHub Pages serves .ts as MPEG transport streams. Preserve the actual files
// in the repository and npm tarball, and link to plain text copies on Pages.
for (const example of globSync('examples/**/*.ts')) copyFileSync(example, `${example}.txt`);
for (const file of [...guides, 'guide-index.json', 'llms-full.txt']) {
  const body = readFileSync(file, 'utf8');
  writeFileSync(file, body.replace(/\]\((\.\/examples\/[\w/-]+\.ts)\)/g, ']($1.txt)'));
}
