import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { marked } from 'marked';

const tracked = new Set(execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean));
const pkg = JSON.parse(readFileSync('projects/ngx-access-rules/package.json', 'utf8'));
const site = pkg.homepage;
const urls = new Set([site, pkg.bugs.url, pkg.repository.url.replace(/^git\+|\.git$/g, '')]);
let count = 0;
const problems = [];
function links(body, visit) {
  marked.walkTokens(marked.lexer(body), token => {
    if (token.type === 'link' || token.type === 'image') visit(token.href);
  });
}
for (const file of tracked) {
  if (!/\.(md|txt)$/i.test(file)) continue;
  links(readFileSync(file, 'utf8'), href => {
    count++;
    if (/^https?:/.test(href)) return urls.add(href);
    const path = decodeURIComponent(href.split(/[?#]/)[0]);
    if (!path) return;
    const target = posix.join(posix.dirname(file), path);
    if (!tracked.has(target) && ![...tracked].some(item => item.startsWith(`${target}/`))) {
      problems.push(`${file}: ${href} is not tracked`);
    }
  });
}
console.log(`Checked ${count} documentation links against the Git index and collected public URLs.`);

if (process.argv.includes('--live')) {
  const index = new URL('guide-index.json', site);
  const response = await fetch(index, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw Error(`${index}: ${response.status}`);
  for (const { path, body } of await response.json()) {
    const raw = new URL(path, site);
    urls.add(raw.href);
    urls.add(new URL(`docs/${path.slice(0, -3)}/`, site).href);
    links(body, href => urls.add(new URL(href, raw).href));
  }
  for (const name of ['stackblitz.json', 'protected/file.read', 'protected/file.edit', 'protected/file.delete',
    'denied?key=file.delete']) urls.add(new URL(name, site).href);
  for (const url of urls) {
    try {
      const result = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!result.ok) problems.push(`${url}: HTTP ${result.status}`);
      if (result.headers.get('content-type')?.startsWith('video/')) problems.push(`${url}: unexpected video response`);
      if (result.redirected) console.log(`${url} → ${result.url}`);
      await result.body?.cancel();
    } catch (error) {
      problems.push(`${url}: ${error.message}`);
    }
  }
  console.log(`Checked ${urls.size + 1} unique public URLs.`);
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else console.log('No broken links found.');
