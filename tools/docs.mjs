import { readFileSync, writeFileSync, globSync, mkdirSync } from 'node:fs';
import ts from 'typescript';

const root = 'projects/ngx-access-rules';
const pkg = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
const entries = Object.entries(pkg.exports);
const paths = Object.fromEntries(entries.map(([key, path]) => [pkg.name + key.slice(1), [`./${root}/${path}`]]));
const program = ts.createProgram(Object.values(paths).flat(), {
  paths, moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.Preserve, strict: true,
});
const checker = program.getTypeChecker();
const entryPoints = {};
for (const [name, [path]] of Object.entries(paths)) {
  const file = program.getSourceFile(path);
  const symbols = checker.getExportsOfModule(checker.getSymbolAtLocation(file));
  entryPoints[name] = symbols.filter(s => !s.name.startsWith('ɵ')).map(symbol => {
    const decl = (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).declarations[0];
    const members = ts.isClassDeclaration(decl) ? decl.members
      .filter(m => m.name && !m.name.getText().startsWith('ɵ') && !(ts.getCombinedModifierFlags(m) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)))
      .map(m => ({ name: m.name.getText(), type: checker.typeToString(checker.getTypeAtLocation(m), decl, ts.TypeFormatFlags.NoTruncation) })) : undefined;
    return { name: symbol.name, kind: ts.SyntaxKind[decl.kind], members };
  });
}
const operators = program.getSourceFiles().flatMap(file => file.fileName.endsWith('/lib/types.ts')
  ? file.statements.filter(s => ts.isInterfaceDeclaration(s) && s.name.text === 'Operators').flatMap(s => s.members.map(m => m.name.getText())) : []);
if (!operators.length || !Object.values(entryPoints).every(list => list.length)) throw Error('Empty API manifest');
const files = globSync('**/*.md', { cwd: 'docs' }).map(path => path.replaceAll('\\', '/')).sort();
const guides = files.map(path => {
  const body = readFileSync(`docs/${path}`, 'utf8');
  return { path, title: body.split('\n')[0].replace(/^# /, '').trim(), body };
});
const manifest = { package: pkg.name, version: pkg.version, peers: pkg.peerDependencies, entryPoints, rules: operators, documentation: files };
writeFileSync('docs/api-manifest.json', JSON.stringify(manifest, null, 2) + '\n');
writeFileSync('docs/guide-index.json', JSON.stringify(guides));
writeFileSync('docs/llms-full.txt', guides.map(g => `Source: ${g.path}\n\n${g.body}`).join('\n\n---\n\n'));

// Use the checked-in source so the sandbox works even before publication.
const workspace = JSON.parse(readFileSync('package.json', 'utf8'));
const angular = JSON.parse(readFileSync('tools/consumer/angular.json', 'utf8'));
angular.projects.consumer.architect.serve = { builder: '@angular/build:dev-server', options: { buildTarget: 'consumer:build' } };
const sandbox = {
  'angular.json': JSON.stringify(angular),
  'tsconfig.json': readFileSync('tsconfig.json', 'utf8'),
  'src/index.html': readFileSync('tools/consumer/src/index.html', 'utf8'),
  'src/main.ts': readFileSync('docs/examples/basic/main.ts', 'utf8'),
  'package.json': JSON.stringify({
    private: true, scripts: { start: 'ng serve --host 0.0.0.0' }, dependencies: workspace.dependencies,
    devDependencies: Object.fromEntries(['@angular/build', '@angular/cli', '@angular/compiler-cli', 'typescript']
      .map(name => [name, workspace.devDependencies[name]])),
  }),
};
for (const path of globSync(`${root}/src/**/*.ts`).filter(p => !p.endsWith('.spec.ts'))) {
  sandbox[path.replaceAll('\\', '/')] = readFileSync(path, 'utf8');
}
mkdirSync('out-tsc/demo-assets', { recursive: true });
writeFileSync('out-tsc/demo-assets/stackblitz.json', JSON.stringify(sandbox));
