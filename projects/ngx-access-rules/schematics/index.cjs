const { posix: { join } } = require('node:path');
const ts = require('typescript');
const { HtmlParser } = require('@angular/compiler');

const source = text => ts.createSourceFile('input.ts', text, ts.ScriptTarget.Latest, true);
const names = list => new Set((list || '').split(',').map(s => s.trim()).filter(Boolean));
const literal = node => node && ts.isStringLiteralLike(node) ? node.text : undefined;
const property = (node, name) => node.properties.find(p => p.name?.getText() === name)?.initializer;
const methods = {
  loadPermissions: 'setPermissions', addPermission: 'grant', removePermission: 'revoke',
  flushPermissions: 'setPermissions', removeRole: 'removeRole', flushRoles: 'clearRoles',
};

function convert(file, text, options) {
  const permissions = names(options.permissions);
  const roles = names(options.roles);
  const edits = [];
  const issues = [];
  const issue = (at, message) => issues.push(`${file}:${text.slice(0, at).split('\n').length}: ${message}`);
  const edit = (start, end, value) => edits.push({ start, end, value });
  const replace = (node, value) => edit(node.getStart(), node.end, value);

  function rule(node, except = false) {
    if (!node) return;
    const values = ts.isArrayLiteralExpression(node) ? node.elements.map(literal) : [literal(node)];
    if (!values.length || values.some(v => !v || !/^[\w.:-]+$/.test(v) || permissions.has(v) === roles.has(v))) return;
    const parts = values.map(v => roles.has(v) ? `{ role: '${v}' }` : `'${v}'`);
    if (!except && parts.length === 1) return parts[0];
    return `{ ${except ? 'none' : 'any'}: [${parts.join(', ')}] }`;
  }

  function template(html, offset) {
    const parsed = new HtmlParser().parse(html, file);
    if (parsed.errors.length) return issue(offset, 'Review template syntax');
    function walk(node) {
      for (const attr of node.attrs || []) {
        if (!/ngxPermissions|permissionsAuthorized|permissionsUnauthorized/.test(attr.name)) continue;
        const start = offset + attr.sourceSpan.start.offset;
        const expr = source(`const rule = ${attr.value}`);
        const value = expr.statements[0]?.declarationList?.declarations[0]?.initializer;
        const simple = /^\*ngxPermissions(Only|Except)$/.test(attr.name) &&
          !expr.parseDiagnostics.length && value?.getText() === attr.value.trim();
        const result = simple && rule(value, attr.name.endsWith('Except'));
        if (!result) issue(start, `Review ${attr.name}: ambiguous name or unsupported expression`);
        else edit(start, offset + attr.sourceSpan.end.offset, `*ngxCan="${result}"`);
      }
      node.children?.forEach(walk);
      node.branches?.forEach(walk);
    }
    parsed.rootNodes.forEach(walk);
  }

  if (file.endsWith('.html')) template(text, 0);
  else {
    const ast = source(text);
    const imports = ast.statements.filter(s => ts.isImportDeclaration(s) && literal(s.moduleSpecifier) === 'ngx-permissions');
    const targets = new Set();
    const receivers = new Map();
    const symbols = new Set();
    const handled = new Set();
    let guard = false;
    for (const item of imports) {
      const bindings = item.importClause?.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings) || item.importClause.name) {
        issue(item.getStart(), 'Review namespace or default import');
        continue;
      }
      for (const spec of bindings.elements) {
        const name = spec.name.text;
        if (spec.propertyName || !['NgxPermissionsService', 'NgxRolesService', 'NgxPermissionsModule',
          'NgxPermissionsGuard', 'NgxPermissionsAllowStubModule', 'NgxPermissionsRestrictStubModule'].includes(name)) {
          issue(spec.getStart(), `Review import ${name}`);
        }
        symbols.add(name);
      }
    }
    function visit(node) {
      if (imports.includes(node)) return;
      const raw = ts.isIdentifier(node) || ts.isCallExpression(node) ? node.getText() : '';
      if (ts.isObjectLiteralExpression(node) && ts.isCallExpression(node.parent) &&
          ['NgModule', 'TestBed.configureTestingModule'].includes(node.parent.expression.getText())) {
        const array = property(node, 'imports');
        const providers = property(node, 'providers');
        if (array && ts.isArrayLiteralExpression(array) && (!providers || ts.isArrayLiteralExpression(providers))) {
          const additions = [];
          for (const item of array.elements) {
            const name = item.getText();
            if (symbols.has('NgxPermissionsModule') && name === 'NgxPermissionsModule.forRoot()') {
              targets.add('providePermissions');
              additions.push('providePermissions()');
            } else if (symbols.has(name) && name.endsWith('StubModule')) {
              targets.add('providePermissionsTesting');
              additions.push(`providePermissionsTesting({ mode: '${name.includes('Allow') ? 'allow-all' : 'deny-all'}' })`);
            } else continue;
            targets.add('NgxCanDirective');
            replace(item, 'NgxCanDirective');
            handled.add(item);
          }
          if (additions.length > 1) issue(array.getStart(), 'Review multiple permission providers');
          else if (additions.length) {
            const at = providers ? providers.getStart() + 1 : node.getStart() + 1;
            edit(at, at, providers ? `${additions[0]}, ` : `providers: [${additions[0]}], `);
          }
        }
      }
      if (handled.has(node)) return;
      if (ts.isPropertyAssignment(node) && node.name.getText() === 'template' && literal(node.initializer)?.includes('ngxPermissions')) {
        const html = node.initializer;
        if (html.getText().slice(1, -1) === html.text) template(html.text, html.getStart() + 1);
        else issue(html.getStart(), 'Review escaped inline template');
      }
      if (ts.isPropertyDeclaration(node) || ts.isParameter(node)) {
        const type = node.type?.getText() || node.initializer?.getText().match(/^inject\((\w+)\)$/)?.[1];
        if (symbols.has(type) && /Service$/.test(type)) {
          const owner = ts.findAncestor(node, ts.isClassDeclaration);
          if (owner) {
            if (!receivers.has(owner)) receivers.set(owner, new Set());
            receivers.get(owner).add(`this.${node.name.getText()}`);
          }
        }
      }
      if (ts.isCallExpression(node)) {
        if (symbols.has('NgxPermissionsModule') && raw === 'importProvidersFrom(NgxPermissionsModule.forRoot())') {
          targets.add('providePermissions');
          return replace(node, 'providePermissions()');
        }
        const access = node.expression;
        if (ts.isPropertyAccessExpression(access) &&
            receivers.get(ts.findAncestor(node, ts.isClassDeclaration))?.has(access.expression.getText())) {
          const method = access.name.text;
          if (!Object.hasOwn(methods, method) || node.arguments.length !== (method.startsWith('flush') ? 0 : 1)) {
            issue(node.getStart(), `Review ${method} and its result or validator`);
          } else if (method === 'flushPermissions') replace(node, `${access.expression.getText()}.setPermissions([])`);
          else replace(access.name, methods[method]);
        }
      }
      if (ts.isObjectLiteralExpression(node) && symbols.has('NgxPermissionsGuard')) {
        const guards = property(node, 'canActivate');
        const data = property(node, 'data');
        if (guards?.getText() === '[NgxPermissionsGuard]' && data && ts.isObjectLiteralExpression(data)) {
          const policy = property(data, 'permissions');
          if (policy && ts.isObjectLiteralExpression(policy) &&
              policy.properties.every(p => ts.isPropertyAssignment(p) && ['only', 'except', 'redirectTo'].includes(p.name.getText()))) {
            const only = rule(property(policy, 'only'));
            const except = rule(property(policy, 'except'), true);
            const redirect = property(policy, 'redirectTo');
            if ((only || except) && (!property(policy, 'only') || only) && (!property(policy, 'except') || except) &&
                (!redirect || literal(redirect))) {
              const condition = only && except ? `{ all: [${except}, ${only}] }` : only || except;
              replace(guards, `[canActivateWith(${condition}${redirect ? `, { redirectTo: ${redirect.getText()} }` : ''})]`);
              replace(data, `{ ${data.properties.filter(p => p.initializer !== policy).map(p => p.getText()).join(', ')} }`);
              handled.add(guards.elements[0]);
              guard = true;
            }
          }
        }
      }
      if (ts.isIdentifier(node) && symbols.has(raw) && !handled.has(node)) {
        if (raw.endsWith('Service')) {
          targets.add('PermissionsService');
          replace(node, 'PermissionsService');
        } else if (raw === 'NgxPermissionsModule' && ts.isArrayLiteralExpression(node.parent)) {
          targets.add('NgxCanDirective');
          replace(node, 'NgxCanDirective');
        } else if (raw.endsWith('StubModule') && node.parent.getText() === `importProvidersFrom(${raw})`) {
          targets.add('providePermissionsTesting');
          replace(node.parent, `providePermissionsTesting({ mode: '${raw.includes('Allow') ? 'allow-all' : 'deny-all'}' })`);
        } else issue(node.getStart(), `Review ${raw} configuration`);
      }
      ts.forEachChild(node, visit);
    }
    visit(ast);
    if (imports.length) {
      const lines = [];
      if (targets.delete('providePermissionsTesting')) lines.push("import { providePermissionsTesting } from 'ngx-access-rules/testing';");
      if (targets.size) lines.push(`import { ${[...targets].join(', ')} } from 'ngx-access-rules';`);
      if (guard) lines.push("import { canActivateWith } from 'ngx-access-rules/router';");
      imports.forEach((item, index) => replace(item, index ? '' : lines.join('\n')));
    }
  }
  let output = text;
  let boundary = text.length;
  for (const { start, end, value } of edits.sort((a, b) => b.start - a.start)) {
    if (end > boundary) issue(start, 'Overlapping changes require manual review');
    output = output.slice(0, start) + value + output.slice(end);
    boundary = start;
  }
  const remaining = output.search(/ngxPermissions|NgxPermissions|NgxRolesService|permissionsAuthorized|permissionsUnauthorized/);
  if (remaining >= 0 && !issues.length) issue(remaining, 'Legacy reference remains');
  return { output: issues.length ? text : output, issues };
}

const skipped = /^(\..+|node_modules|dist|coverage|out-tsc)$/;

function run(files, read, write, options, log) {
  let scanned = 0, changed = 0, reviews = 0;
  for (const path of files) {
    if (!/\.(ts|html)$/.test(path) || path.split(/[/\\]/).slice(0, -1).some(name => skipped.test(name))) continue;
    const text = read(path);
    scanned++;
    if (!/ngx-permissions['"]|ngxPermissions|NgxPermissions|NgxRolesService/.test(text)) continue;
    const { output, issues } = convert(path, text, options);
    issues.forEach(log);
    if (issues.length) reviews++;
    if (output !== text) {
      changed++;
      log(`Migrate ${path}`);
      write(path, output);
    }
  }
  log(`Scanned: ${scanned}; changed: ${changed}; manual review: ${reviews}`);
  return reviews;
}

exports.run = run;
exports.migrate = options => (tree, context) => {
  const files = [];
  // Prune before descending. tree.visit() would walk node_modules and follow its cyclic pnpm links.
  function walk(dir) {
    for (const name of dir.subfiles) files.push(join(dir.path, name));
    for (const name of dir.subdirs) if (!skipped.test(name)) walk(dir.dir(name));
  }
  walk(tree.root);
  run(files, path => tree.readText(path), (path, text) => tree.overwrite(path, text), options, msg => context.logger.info(msg));
  return tree;
};
