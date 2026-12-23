const test = require('node:test');
const assert = require('node:assert/strict');
const { HostTree } = require('@angular-devkit/schematics');
const { virtualFs } = require('@angular-devkit/core');
const { migrate } = require('../projects/ngx-access-rules/schematics/index.cjs');

function transform(input, path = '/src/app.ts') {
  const tree = new HostTree();
  tree.create(path, input);
  const messages = [];
  migrate({ roles: 'ADMIN', permissions: 'read,blocked' })(tree, { logger: { info: msg => messages.push(msg) } });
  return { content: tree.readText(path), messages };
}
test('preserves exclusion order, redirect and other route data', () => {
  const { content } = transform(`import { NgxPermissionsGuard } from 'ngx-permissions';
    const route = { canActivate: [NgxPermissionsGuard], data: { title: 'Docs',
      permissions: { only: ['read', 'ADMIN'], except: 'blocked', redirectTo: '/login' } } };`);
  assert.match(content, /canActivateWith\(\{ all: \[\{ none: \['blocked'\]/);
  assert.match(content, /role: 'ADMIN'/);
  assert.match(content, /title: 'Docs'/);
  assert.match(content, /redirectTo: '\/login'/);
  assert.equal(transform(content).content, content);
});
test('leaves whole files with ambiguous or dynamic expressions untouched', () => {
  for (const expression of ["'UNKNOWN'", 'computed()', '[]', "'read'; else denied"]) {
    const html = `<i *ngxPermissionsOnly="'read'"></i><b *ngxPermissionsExcept="${expression}"></b>`;
    const { content, messages } = transform(html, '/src/app.html');
    assert.equal(content, html);
    assert.match(messages[0], /app.html:1:/);
  }
});
test('converts an inline directive, injection and permission write', () => {
  const { content } = transform(`import { NgxPermissionsModule, NgxPermissionsService } from 'ngx-permissions';
    @Component({ imports: [NgxPermissionsModule], template: \`<i *ngxPermissionsOnly="'read'"></i>\` })
    class App { access = inject(NgxPermissionsService); run() { this.access.loadPermissions(['read']); } }`);
  assert.match(content, /NgxCanDirective/);
  assert.match(content, /inject\(PermissionsService\)/);
  assert.match(content, /this.access.setPermissions/);
  assert.match(content, /\*ngxCan="'read'"/);
});
test('places root and testing environment providers outside imports', () => {
  const root = transform(`import { NgxPermissionsModule } from 'ngx-permissions';
    @NgModule({imports: [NgxPermissionsModule.forRoot()], providers: [Api]}) class Root {}`);
  assert.match(root.content, /imports: \[NgxCanDirective\], providers: \[providePermissions\(\), Api\]/);
  const test = transform(`import { NgxPermissionsRestrictStubModule } from 'ngx-permissions';
    TestBed.configureTestingModule({imports: [NgxPermissionsRestrictStubModule]});`);
  assert.match(test.content, /providers: \[providePermissionsTesting\(\{ mode: 'deny-all' \}\)\]/);
});
test('migrates nested sources without listing dependencies or build output', () => {
  const listed = [];
  class Host extends virtualFs.SimpleMemoryHost {
    _list(path) { listed.push(path); return super._list(path); }
  }
  const host = new Host();
  const legacy = `<i *ngxPermissionsOnly="'read'"></i>`;
  const files = ['/a.html', '/src/app/b.html', '/node_modules/lib/c.html', '/dist/d.html', '/.angular/e.html'];
  for (const path of files) host.write(path, virtualFs.stringToFileBuffer(legacy)).subscribe();
  const tree = new HostTree(host);
  migrate({ permissions: 'read' })(tree, { logger: { info: () => {} } });
  assert.deepEqual(files.filter(path => tree.readText(path) !== legacy), ['/a.html', '/src/app/b.html']);
  assert.deepEqual(listed.filter(path => /node_modules|dist|angular/.test(path)), []);
});
