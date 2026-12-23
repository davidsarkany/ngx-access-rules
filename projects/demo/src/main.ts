import { Component, computed, effect, inject, signal } from '@angular/core';
import { Guides } from './guides';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { bootstrapApplication } from '@angular/platform-browser';
import { NavigationEnd, provideRouter, Router, RouterLink, RouterOutlet } from '@angular/router';
import {
  NgxCanDirective, PermissionsService, providePermissions, type DecisionNode, type Rule,
} from 'ngx-access-rules';
import { canActivateWith } from 'ngx-access-rules/router';

const roles = [
  { name: 'READER', label: 'Reader', grants: ['file.read'] },
  { name: 'EDITOR', label: 'Editor', grants: ['file.read', 'file.edit'] },
  { name: 'ADMIN', label: 'Admin', grants: ['file.read', 'file.edit', 'file.delete'] },
];

const actions = [
  { label: 'Read', key: 'file.read', icon: 'eye' },
  { label: 'Edit', key: 'file.edit', icon: 'pen' },
  { label: 'Delete', key: 'file.delete', icon: 'bin' },
];

/** `rails` lists the ancestor depths whose connector continues past this row. */
interface TraceRow { label: string; depth: number; status: string; last: boolean; rails: number[] }

function ruleFor(key: string): Rule {
  return { all: [{ none: ['blocked'] }, { any: [{ role: 'ADMIN' }, key] }] };
}

@Component({
  selector: 'app-protected-page',
  template: '<strong>Allowed.</strong> The protected route opened.',
})
class ProtectedPage {}

@Component({
  selector: 'app-denied-page',
  template: '<strong>Denied.</strong> Redirected to {{ router.url }}',
})
class DeniedPage {
  readonly router = inject(Router);
}

@Component({
  selector: 'app-root',
  imports: [NgxCanDirective, RouterOutlet, RouterLink, Guides],
  templateUrl: './app.html',
})
class Playground {
  readonly access = inject(PermissionsService);
  readonly router = inject(Router);
  readonly roles = roles;
  readonly actions = actions;
  readonly selected = signal(actions[1]);
  readonly rule = computed(() => ruleFor(this.selected().key));
  readonly role = computed(() => roles.find(item => this.access.access().roles.includes(item.name))!);
  readonly direct = computed(() => this.access.access().permissions);
  readonly copied = signal(false);
  readonly copyFailed = signal(false);
  readonly dark = signal(matchMedia('(prefers-color-scheme: dark)').matches);
  readonly shared = signal(false);
  readonly custom = signal('');
  readonly trace = signal<TraceRow[]>([]);
  readonly asyncState = signal('idle');
  private validation?: AbortController;
  readonly doc = signal('');
  readonly menuOpen = signal(false);
  readonly links = [
    { slug: 'GETTING_STARTED', label: 'Getting started' },
    { slug: 'API', label: 'API' },
    { slug: 'RECIPES', label: 'Examples' },
    { slug: 'MIGRATION', label: 'Migration' },
    { slug: 'AI_GUIDE', label: 'AI guide' },
  ];
  readonly example = computed(() => JSON.stringify(this.rule()));
  readonly labRule = computed<Rule>(() => {
    if (!this.custom()) return this.rule();
    try { return JSON.parse(this.custom()); } catch { return ''; }
  });
  readonly outcome = this.access.decision(this.labRule);
  readonly lines = computed(() => [
    'const rule = {',
    '  all: [',
    "    { none: ['blocked'] },",
    `    { any: [{ role: 'ADMIN' }, '${this.selected().key}'] }`,
    '  ]',
    '} as const satisfies Rule;',
  ]);
  readonly code = computed(() => this.lines().map(line => line.split(/('[^']*'|const|satisfies|Rule)/g)));

  constructor() {
    const params = new URLSearchParams(location.search);
    const role = roles.find(r => r.name === params.get('role')) ?? roles[1];
    this.selected.set(actions.find(a => a.key === params.get('key')) ?? actions[1]);
    this.custom.set(params.get('rule') ?? '');
    this.access.setAccess({
      roles: [role.name],
      permissions: params.getAll('grant').filter(k => k === 'blocked' || actions.some(a => a.key === k)),
    });
    effect(() => document.documentElement.classList.toggle('dark', this.dark()));
    effect(onCleanup => {
      this.access.access();
      const rule = this.labRule();
      const controller = new AbortController();
      onCleanup(() => controller.abort());
      const flatten = (nodes: readonly DecisionNode[], depth = 0, rails: number[] = []): TraceRow[] =>
        nodes.flatMap(({ rule, status, children }, index) => {
          const last = index === nodes.length - 1;
          return [{
            label: typeof rule === 'string' ? rule : rule.role ? `role: ${rule.role}` : Object.keys(rule)[0],
            depth, status, last, rails,
          }, ...flatten(children, depth + 1, last ? rails : [...rails, depth])];
        });
      void this.access.explain(rule, { signal: controller.signal }).then(result => {
        if (!controller.signal.aborted) this.trace.set(flatten(result.children));
      });
    });
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (!(event instanceof NavigationEnd)) return;
      const route = this.router.routerState.snapshot.root.firstChild;
      const previousDoc = this.doc();
      this.doc.set(route?.paramMap.get('guide') ?? '');
      this.menuOpen.set(false);
      document.title = `${this.doc().replaceAll('_', ' ') || 'Permission playground'} · ngx-access-rules`;
      if (this.doc() || previousDoc) window.scrollTo(0, 0);
      const key = route?.paramMap.get('key') ?? route?.queryParamMap.get('key');
      const action = actions.find(item => item.key === key);
      if (action) this.selected.set(action);
    });
  }

  private clearResult(): void {
    this.shared.set(false);
    this.copied.set(false);
    this.copyFailed.set(false);
    if (this.router.url !== '/') void this.router.navigateByUrl('/');
  }

  selectRole(name: string): void {
    this.clearResult();
    this.access.setAccess({ roles: [name], permissions: this.direct() });
  }

  toggle(key: string): void {
    this.clearResult();
    if (this.direct().includes(key)) this.access.revoke(key);
    else this.access.grant(key);
  }

  selectAction(action: typeof actions[number]): void {
    this.clearResult();
    this.selected.set(action);
  }

  reset(): void {
    this.validation?.abort();
    this.asyncState.set('idle');
    this.custom.set('');
    this.selectAction(actions[1]);
    this.access.setAccess({ roles: ['EDITOR'], permissions: [] });
  }

  async share(): Promise<void> {
    const tree = this.router.createUrlTree(['/'], { queryParams: {
      key: this.selected().key, role: this.role().name,
      grant: this.direct().filter(key => key !== 'demo.async'), rule: this.custom() || null,
    } });
    const url = new URL(this.router.serializeUrl(tree).slice(1), document.baseURI);
    try {
      await navigator.clipboard.writeText(url.href);
      this.shared.set(true);
    } catch { await this.router.navigateByUrl(tree); }
  }

  async simulate(fail: boolean): Promise<void> {
    const controller = this.validation = new AbortController();
    this.asyncState.set('loading');
    this.access.grant('demo.async', () => new Promise<boolean>((resolve, reject) =>
      setTimeout(() => fail ? reject(Error('Offline')) : resolve(true), 600)));
    const result = await this.access.check('demo.async', { signal: controller.signal });
    if (controller.signal.aborted) return;
    this.asyncState.set(result.status === 'error' ? `error: ${result.reason}` : result.status);
    this.access.revoke('demo.async');
  }

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.lines().join('\n'));
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1800);
    } catch {
      this.copyFailed.set(true);
    }
  }
}

bootstrapApplication(Playground, {
  providers: [
    providePermissions({
      roles: Object.fromEntries(roles.map(role => [role.name, { kind: 'assigned', grants: role.grants }])),
    }),
    provideRouter([
      { path: '', pathMatch: 'full', children: [] },
      { path: 'docs/:guide', children: [] },
      {
        path: 'protected/:key', component: ProtectedPage,
        canMatch: [(_, segments) => actions.some(item => item.key === segments[1]?.path)],
        canActivate: [canActivateWith(({ route }) => ruleFor(route.params['key']), {
          redirectTo: (_, { route }) => inject(Router).createUrlTree(['/denied'], {
            queryParams: { key: route.params['key'] },
          }),
        })],
      },
      {
        path: 'denied', component: DeniedPage,
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        // A bookmark or Back navigation may revisit a denial after the user's access changed.
        canActivate: [(route, state) => {
          const action = actions.find(item => item.key === route.queryParamMap.get('key'));
          if (!action) return inject(Router).parseUrl('/');
          return canActivateWith({ not: ruleFor(action.key) }, {
            redirectTo: `/protected/${action.key}`,
          })(route, state);
        }],
      },
      { path: '**', redirectTo: '' },
    ]),
  ],
}).catch(console.error);
