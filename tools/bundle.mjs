import { readdirSync, readFileSync, chmodSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const root = 'dist/ngx-access-rules';
chmodSync(`${root}/schematics/cli.cjs`, 0o755);
let total = 0;
for (const file of readdirSync(`${root}/fesm2022`).filter(f => f.endsWith('.mjs'))) {
  const bytes = gzipSync(readFileSync(`${root}/fesm2022/${file}`)).length;
  console.log(`${file}: ${bytes} bytes gzip`);
  total += bytes;
}
if (!total || total > 20 * 1024) throw Error(`Unexpected compressed size: ${total} bytes`);
