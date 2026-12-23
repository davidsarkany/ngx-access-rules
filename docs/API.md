# Public API

**ngx-access-rules 0.1.0-beta.1** · Angular 22 · RxJS 7.8 · MIT

| Public import | Purpose |
|---|---|
| `ngx-access-rules` | Configuration, rules, service, types, view directives |
| `ngx-access-rules/router` | Functional guards, contexts, redirect options |
| `ngx-access-rules/testing` | Test providers and test configuration |

## 1. One policy, three consumers

Register `providePermissions()` in the root environment providers. After login, use `inject(PermissionsService)` in an injection context and call `setAccess({ permissions, roles })` with verified arrays from the session. Alternatively supply a loader (section 4).

```ts
import { allOf, anyOf, noneOf, role } from 'ngx-access-rules';

export const deleteUser = allOf(noneOf('blocked'), anyOf(role('ADMIN'), 'user.delete'));
```

Expose `readonly rule = deleteUser` and `readonly allowed = inject(PermissionsService).can(deleteUser)` as component fields. In a template use `<button *ngxCan="rule">Delete</button>` after importing `NgxCanDirective`. In a route use `canActivate: [canActivateWith(deleteUser, { redirectTo: '/forbidden' })]`. A blocked administrator is denied in all three places. The server remains responsible for authorization.

## 2. Rule language

| Rule | Helper | Meaning |
|---|---|---|
| `'user.read'` | — | Effective permission, including applicable validation |
| `{ role: 'ADMIN' }` | `role('ADMIN')` | Assigned, inherited or derived role |
| `{ any: [a, b] }` | `anyOf(a, b)` | At least one succeeds |
| `{ all: [a, b] }` | `allOf(a, b)` | Every branch succeeds |
| `{ none: [a, b] }` | `noneOf(a, b)` | No branch succeeds |
| `{ not: a }` | — | An ordinary denial of `a` |

One operator per object. Bare arrays, blank names, empty groups, cycles and unknown operators produce `invalid-rule`, including in skipped branches. Names are case-sensitive. A permission string and a role with the same spelling are independent. Omit the guard or directive for public content.

Validation of structure precedes evaluation. Evaluation proceeds left to right and stops at the first decisive result. Failed `any` reports its first denial. `all` reports the first failure; `none` identifies the first excluded match. Errors stop evaluation and are never inverted. Each requested name in each namespace is cached for one decision. Independent decisions invoke validators again.

With `wildcards: true`, permission grants can match dotted descendants: `docs.*` matches `docs.read` and `docs.item.read`, not `docs` or `docs2.read`. `*` matches ordinary names. A requested name containing `*` is an exact lookup. Role names never expand. Default: literal matching. A matching role grant succeeds directly. Otherwise try direct grants from exact to broadest, stopping at success or error. Validators receive the requested name.

## 3. Permissions, roles and inventory

```ts
import { providePermissions } from 'ngx-access-rules';

export const permissions = providePermissions({
  roles: {
    USER: { kind: 'assigned', grants: ['user.read'] },
    EDITOR: { kind: 'assigned', extends: ['USER'], grants: ['user.edit'] },
    ACTIVE: { kind: 'derived', when: { all: ['user.read', { not: 'blocked' }] } },
  },
});
```

An assigned definition grants nothing until assigned or inherited. An undefined name can be assigned for a name-only check. `extends` accepts multiple defined assigned parents. Inheritance includes membership and grants. Diamond paths count once. Missing or derived parents, deleting a referenced parent and circular definitions throw `TypeError` before changing state. A derived role runs its `when` rule or validator; it cannot be assigned or grant permissions.

| `PermissionsService` member | Effect |
|---|---|
| `setAccess({ permissions, roles })` | Atomically replace direct grants and assignments; discard direct validators. |
| `setPermissions(names, validate?)` | Replace direct permissions only. Apply the optional validator to each name. |
| `grant(names, validate?)` / `revoke(names)` | Add, replace or remove direct grants. Regranting replaces the validator. |
| `defineRoles(map)` | Add or replace the listed definitions without assigning them. |
| `assignRole(names)` / `revokeRole(names)` | Modify direct assignments only. |
| `removeRole(name)` | Remove a definition and direct assignment. |
| `clearRoles()` | Remove all role definitions and assignments. |
| `reset()` | Cancel session work, empty both direct lists, restore initial definitions and become ready. |
| `access()` | Read-only Signal of direct permission and assigned role arrays. |
| `definitions()` / `status()` | Read-only Signals of definitions and session load status. |
| `effectiveRoles()` | Read-only Signal of assigned and inherited role names, excluding derived roles. |
| `effectivePermissions()` | Read-only Signal of distinct direct and inherited grant keys, including patterns and conditional grants. |
| `sourcesOf(name)` | Matching direct sources (`grant`, `conditional`) and role sources (`grant`, defining role `name`). Reads Signals; runs no validators. |

`grant`, `revoke`, `assignRole` and `revokeRole` accept a name or list. Bulk updates validate before committing. `revoke` is not a deny list: another grant can still succeed. Use an explicit `none` or `all` condition for mandatory restrictions. Inventories are diagnostic; they can contain conditional or previous data while loading. Only an allowed decision authorizes UI access.

## 4. Decisions, resources and loading

| Call | Return |
|---|---|
| `check(rule, { signal?, resource? }?)` | `Promise<Decision>` for a single evaluation |
| `explain(rule, { signal?, resource? }?)` | `Promise<Explanation>`: same decision plus immediate `children` with nested `DecisionNode` entries |
| `decision(rule, { injector?, resource? }?)` | `Signal<DecisionState>` including `loading` |
| `can(rule, { injector?, resource? }?)` | `Signal<boolean>` true only for `allowed` |

Check `result.status`, never object truthiness. `denied` carries `reason: 'missing'` or `'excluded'` and the decisive `rule`. `error` carries `invalid-rule`, `load`, `validation`, `timeout` or `cancelled` and an optional cause. `explain` records the same pass, including the evaluated nested rule of a derived role. Skipped nodes have status `skipped` and are not traversed. A leaf or an error before evaluation has no children. Calling `check` and `explain` separately makes two decisions.

Create reactive Signals once, in an injection context or with `{ injector }`. Both `rule` and `resource` can be Signals for reactive calls. A throwing rule Signal produces `invalid-rule`. Already loaded static decisions are synchronous. Validators that answer immediately, with a boolean or a synchronous first emission, settle in the next effect flush, before views update: a new resource or an unrelated grant neither renders the `loading` template nor recreates the view. Reading the Signal between the change and that flush returns `loading`. Promises and later emissions pass through `loading`. Changes invalidate previous decisions, and an equal decision keeps the same object. Validators track synchronous Signal reads before the first `await`. A change to such an external Signal reaches `can()` and `decision()` with the next effect flush; until then they return the previous decision. Call `check()` before a sensitive action instead of reading a Signal in the same task. Validators must not change access or write Signals they read: a reactive decision would restart itself without end. A resource is caller-owned context, not persistent session data. Use immutable values and validate its shape.

```ts
// Inside a component or service with an injected PermissionsService:
this.access.grant('article.edit', ({ resource }) =>
  typeof resource === 'object' && resource !== null &&
  'authorId' in resource && resource.authorId === this.currentUserId()
);
const result = await this.access.check('article.edit', { resource: article });
```

The loader receives an `AbortSignal` and returns `AccessSnapshot`. Validators receive `{ name, access, signal, resource }` and must return a boolean. Both accept synchronous values, Promises or Observables. The first emission wins; empty completion is an error. Callbacks start in Angular injection context; inject dependencies before awaiting.

- No loader: start empty and `ready`. With a loader: `idle`, then one shared request on first check. `loading` hides previously allowed content. A successful load replaces both direct lists and validators.
- `reload()` starts a fresh load, requires a loader and rejects on failure or cancellation with an `Error` that carries `status`, `reason` and `cause`. On failure `status()` is `error`; recover with `reload()` or `setAccess()`. `reset()` does not automatically reload the previous identity.
- `timeoutMs` defaults to 10,000 per load and per asynchronous validation. It must be finite and positive; platform timers cap it at 2,147,483,647 ms. Emissions triggered by a timeout's abort event cannot override the timeout.
- `check(rule, { signal: controller.signal })` can be cancelled by `controller.abort()` without cancelling other callers' shared load. Superseded checks return `cancelled`; stale responses cannot overwrite a new session. Observables unsubscribe; callbacks should propagate abort signals to their own requests.

## 5. Directives and view strategies

```html
<button *ngxCan="rule; resource: article; else denied; loading pending; error failed">Edit</button>
<ng-template #denied>Access denied</ng-template>
<ng-template #pending>Checking…</ng-template>
<ng-template #failed>Check failed</ng-template>
```

`NgxCanDirective` supports `then`, `else`, `resource`, `loading`, `error`, `onAllow` and `onDeny`. Use `<ng-template [ngxCan]="rule" (ngxAllowed)="allowed($event)" (ngxDenied)="denied($event)">…</ng-template>` for outputs. They fire on the first allowed/denied outcome and transitions between those outcomes. Loading and errors emit neither and render only their own template, empty by default.

The `else` and `error` templates receive the current `Denial` or `AccessError` as their implicit context. It updates in place while the same template stays visible:

```html
<ng-template #denied let-failure>{{ failure.reason === 'excluded' ? 'Account blocked' : 'Access denied' }}</ng-template>
```

Directives and guards hide protected content after an error. In development mode each affected directive or guard also logs the reason and cause with `console.error`, except for cancellation. A failed shared load is logged once. Production builds log nothing.

Precedence: local strategy, explicit `then`/`else`, configured strategy, default `show`/`remove`. Register named strategies in `view.strategies`; a `ViewHandler` receives `{ decision, container, template }` and may return cleanup. `PermissionViewService.configure()` replaces the configuration. Unknown strategies hide content. Reusing the same ordinary template preserves form state across unrelated changes.

`NgxDisableUnlessDirective` and `NgxReadonlyUnlessDirective` support native `[ngxDisableUnless]` and `[ngxReadonlyUnless]` with optional `[ngxDisableUnlessResource]` and `[ngxReadonlyUnlessResource]`. Only `allowed` releases the directive's own restriction. Existing disabled, readonly, readOnly and equivalent attribute bindings still apply. Drive Angular Forms state in the component from `can()`.

## 6. Routing

`canActivateWith`, `canActivateChildWith` and `canMatchWith` accept a rule or synchronous rule factory. Activation receives `{ route, state }`; matching receives `{ route, segments }`. Optional `resource` is a synchronous context factory. Exceptions in factories are `invalid-rule`.

```ts
import { canActivateWith } from 'ngx-access-rules/router';

export const guard = canActivateWith('article.edit', {
  resource: ({ route }) => ({ id: route.params['id'] }),
  redirectTo: failure => failure.status === 'error' ? '/unavailable' : '/forbidden',
});
```

Guards await the decision and return `true` on success or `false` by default. `canMatch` returning `false` lets Angular try another route. `redirectTo` accepts a URL string, `UrlTree`, `RedirectCommand` or a callback `(failure, context)` returning a target or `false`. Read `failure.rule` after narrowing to `denied`. Return a target rather than starting a parallel navigation. Unsubscribing cancels that guard's pending check.

Rule and resource factories run after the session has loaded, so they can read its access. They must be synchronous and repeatable, and must not start the session themselves. If a login, logout, `reload()` or other grant changes access before the guard answers, the guard runs its factories and the check again, up to ten times. It never accepts a result for replaced access; if access keeps changing, it fails with `cancelled`. This covers the access and session of the injected `PermissionsService`, not other Signals or stores that a factory or validator reads. Changes after the answer do not stop the navigation. If the scope is destroyed, the guard returns `false` without calling factories or `redirectTo` again. `check()` never retries: a superseded check that is still running returns `cancelled`.

After a logout the rule runs against an empty session. An exclusion-only rule such as `noneOf('blocked')` can still succeed there, so require a positive condition on private routes.

## 7. Scopes and testing

Use `providePermissionScope({ permissions: 'isolated', roles: 'shared', view: { onDeny: 'remove' } })` in route providers. Omitted areas are shared. An isolated store starts empty; a local view replaces inherited configuration. Shared writes affect the parent. Shared roles can grant access even with isolated direct permissions.

Partial isolation shares loading with the parent. A child `setAccess()` or `reset()` affects its visible stores but does not cancel the parent load or clear parent errors. Parent session replacement clears local assignments and direct grants tied to that session, even on reused routes. Parent logout also restores local definitions. Isolating both stores creates an independent empty `ready` session. Use a new `providePermissions({ loader })` for independent loading.

`providePermissionsTesting({ mode: 'evaluate', access, config })` uses real decisions with optional configuration excluding a loader. For loading tests use the real provider. `allow-all` and `deny-all` force service, view and guard decisions, including child scopes. Forced explanations have no children.

## 8. Optional type safety

```ts
import 'ngx-access-rules';
declare module 'ngx-access-rules' {
  interface PermissionSchema {
    permission: 'article.edit' | 'blocked';
    role: 'ADMIN' | 'EDITOR';
    resource: { authorId: string };
  }
}
```

Add this to a `.d.ts` file in the consuming TypeScript program. Omitted name fields default to `string`; resource defaults to `unknown`. A validator can still receive `undefined` if callers omit the resource. The schema applies across the program. Validate network data at runtime.

## 9. Migration and acceptance criteria

Follow the [migration guide](./MIGRATION.md) for before/after code, a dry-run converter, rollback and a test matrix. `forRoot` becomes `providePermissions`; `forChild` becomes inherited state or `providePermissionScope`. Replace `only` with explicit `any` or `all` according to intended behavior, and put `except` exclusions first with `none`. Replace legacy guard metadata with functional guards.

Check service, template and router agreement for administrators, direct grants, exclusion and missing grants. Test each redirect independently. Verify overlapping sources, invalid rules under negation, late responses after logout, shared loading and isolated store lifetimes.
