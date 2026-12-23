# Migrate from AlexKhymenko/ngx-permissions to ngx-access-rules

**Source:** [AlexKhymenko/ngx-permissions](https://github.com/AlexKhymenko/ngx-permissions) (`ngx-permissions`, check your lockfile for the version).

**Target:** `ngx-access-rules` 0.1.0-beta.1, Angular 22, RxJS 7.8. Angular Router 22 is optional.

**Reference:** [Public API](./API.md), especially section 9. This guide also ships as `node_modules/ngx-access-rules/MIGRATION.md`.

The package name changes. The main design change is that you write one explicit rule and reuse it in a component, its template and the router. This guide migrates **Delete user**: an administrator or a user with `user.delete` may delete a user, unless `blocked` is present.

## How to use this guide with an AI coding assistant

Give the assistant the installed guide and the following task. The same sequence works for a manual migration.

```text
Read MIGRATION.md and API.md from the target package. Inventory the application
and its tests before editing. For each protected action record:
file | legacy expression | permission/role sources | expected allow/deny cases |
redirect | scope | replacement rule | test
Use the installed legacy version and application tests to resolve behavior.
Flag ambiguous names, empty lists, conflicting checks and unknown dynamic rules.
Do not guess or silently widen access. Keep unresolved paths protected.
Migrate one complete action at a time, including session data, UI and routes.
Use only public package imports. Run the application tests and production build.
Report changed files, behavior changes, unresolved cases and actual check results.
```

Steps 1–3 prepare the application. Steps 4–9 convert each feature. Steps 10–11 verify the result and remove the old dependency. Code marked **Before** is legacy code. Examples use `src/app/` for the application directory; adapt filenames and existing application services to your project.

## Step 1. Inventory the old application and capture behavior

In the **consumer application**, save a clean baseline of the source and lockfile. Run its tests and build before upgrading. With npm and ripgrep:

```sh
npm ls ngx-permissions @angular/core @angular/router rxjs
rg -n 'ngx-permissions|NgxPermissions|NgxRoles|ngxPermissions|permissionsAuthorized|permissionsUnauthorized' -g '*.ts' -g '*.html'
rg -n 'loadPermissions|addPermission|flushPermissions|hasPermission|addRole|hasRole|flushRoles|permissions\$|roles\$|permissionsIsolate|rolesIsolate|canLoad|permissions\s*:' -g '*.ts'
```

Follow aliases, wrappers and re-exports. Inspect inline templates, lazy routes, initializers, login, account switching, logout, test modules and custom view strategies. Trace each name back to its writer: `loadPermissions(['ADMIN'])` creates a **permission** even though the name looks like a role. Check the [legacy wiki](https://github.com/AlexKhymenko/ngx-permissions/wiki) against the installed version.

For each action, test no match, one match, every match and an excluded user. Check the button, service result, direct URL and final redirect separately. Record discrepancies before deciding which behavior to preserve. For the running example, `ADMIN` is an assigned role; `blocked` and `user.delete` are permissions.

| Direct permissions | Assigned roles | Expected decision | Button | Direct URL |
|---|---|---|---|---|
| `[]` | `[]` | denied: missing | hidden | `/forbidden` |
| `[]` | `['ADMIN']` | allowed | visible | opens |
| `['user.delete']` | `[]` | allowed | visible | opens |
| `['blocked']` | `['ADMIN']` | denied: excluded | hidden | `/forbidden` |
| `['blocked', 'user.delete']` | `[]` | denied: excluded | hidden | `/forbidden` |
| `['ADMIN']` | `[]` | denied: missing | hidden | `/forbidden` |

## Step 2. Install the target package

Upgrade older Angular applications to Angular 22 first, following the [Angular update guide](https://angular.dev/update-guide). Check the target peers: `@angular/core` `^22.0.0`, `rxjs` `^7.8.0`, and `@angular/router` `^22.0.0` if routing is used.

To install from this repository, run these commands in the **ngx-access-rules workspace** (Node.js 24.22 and npm 12):

```sh
npm ci
npm run build:lib
npm pack ./dist/ngx-access-rules
```

Copy the resulting archive into the **consumer application's** `vendor/` directory. From the consumer root:

```sh
npm install ./vendor/ngx-access-rules-0.1.0-beta.1.tgz
```

Keep the archive available to CI if the lockfile references it. If your registry hosts this version, `npm install ngx-access-rules@0.1.0-beta.1` is an alternative. The `/router` and `/testing` imports are part of the same package.

### Optional automated first pass

Run in an Angular 22 development workspace. The converter uses its TypeScript and `@angular/compiler`, which are optional peers of the package. Supply only names whose meaning and list semantics you verified in step 1. The converter interprets multi-name `only` as **any**, and `except` as **none**. Exclude features with different semantics from automatic conversion.

```sh
npx ngx-access-rules-migrate --dry-run --roles=ADMIN --permissions=user.delete,blocked
ng generate ngx-access-rules:migrate --roles=ADMIN --permissions=user.delete,blocked --dry-run
```

Choose **one**: repeat the schematic without `--dry-run`, or use the CLI with `--write`. The CLI defaults to preview and returns exit code 2 when manual reviews remain. Inspect the diff before removing old dependencies. The converter works file by file, not across the whole dependency graph. A component and its external template can have different review outcomes.

The supported subset covers named service imports, simple class injections and writes, `importProvidersFrom` root/stub registrations, inline NgModule and TestBed import arrays, standalone directive imports, literal structural directives and single static `canActivate` guards. Keep steps 3–10 for custom providers, child scopes, RxJS consumers, complex route metadata, validators, mocks, ambiguous names and dynamic expressions. The converter cannot infer business policy or turn a direct grant into a role assignment.

If both packages can coexist, keep the old one until all consumers move. They have independent stores. During a staged rollout, update both from the same authenticated session and clear both on logout. If peer requirements conflict, replace the dependency and all callers together on a migration branch.

## Step 3. Replace root registration

**Before:** `NgxPermissionsModule.forRoot()` in `AppModule.imports` or `importProvidersFrom(NgxPermissionsModule.forRoot())` in the application providers.

**After — `app.config.ts`:** merge the provider into your existing configuration. Keep router, HTTP and other application providers.

```ts
import type { ApplicationConfig } from '@angular/core';
import { providePermissions } from 'ngx-access-rules';

export const appConfig: ApplicationConfig = {
  providers: [
    providePermissions({
      roles: {
        ADMIN: { kind: 'assigned' },
        EDITOR: { kind: 'assigned', grants: ['user.read', 'user.edit'] },
        REVIEWER: { kind: 'derived', when: { all: ['user.read', 'user.review'] } },
      },
    }),
  ],
};
```

For an NgModule app, use the same `providePermissions(...)` in `AppModule.providers`. Import the standalone directives in each declaring module, or import and re-export them from a shared module. Standalone components import the directives directly. Register the root provider once per application. See step 9 for deliberately separate stores.

## Step 4. Move session data and role definitions

Replace injections of `NgxPermissionsService` and `NgxRolesService` with `PermissionsService`. Choose one owner for session updates.

### Option A. The application already loads the session

**Before:** `permissions.loadPermissions(user.permissions)` plus separate role setup and `flushPermissions()` / `flushRoles()` at logout.

**After — `session-access.ts`:**

```ts
import { inject, Injectable } from '@angular/core';
import { PermissionsService, type AccessSnapshot } from 'ngx-access-rules';

@Injectable({ providedIn: 'root' })
export class SessionAccess {
  private readonly access = inject(PermissionsService);

  signedIn(snapshot: AccessSnapshot): void {
    this.access.setAccess(snapshot);
  }

  signedOut(): void {
    this.access.reset();
  }
}
```

Call `signedIn({ permissions: ['user.read'], roles: ['ADMIN'] })` with the actual authenticated user's data before protected navigation. Send both arrays, including empty ones. Validate network data before passing it in. Only send assigned roles. On account switch, clear the old session before waiting for a new one and cancel stale application requests so they cannot call `signedIn` after logout.

Without a loader, the initial state is empty and `ready`. An exclusion-only rule can therefore pass before authentication. If the first navigation needs to wait for data, use option B or complete your existing startup initializer first.

### Option B. Load on the first check

Add `loader` and `timeoutMs` to the **same configuration** as the roles in step 3. Here `SessionApi` is your injectable service; `loadAccess(signal)` must return a validated `AccessSnapshot`, `Promise<AccessSnapshot>` or `Observable<AccessSnapshot>`.

```ts
// Import inject from '@angular/core' and SessionApi from your application.
loader: signal => inject(SessionApi).loadAccess(signal),
timeoutMs: 10_000,
```

The first check starts a shared load. Guards wait for it; reactive views can display `loading`. For an eager startup, add `provideAppInitializer(() => inject(PermissionsService).reload())` from Angular core alongside the configured provider. Decide whether a rejected load should stop bootstrap or show a recovery screen.

`status()` reports `idle`, `loading`, `ready` or `error`. Handle rejected `reload()` calls; retry with `reload()` or recover with `setAccess(snapshot)`. `reset()` cancels pending library loads, restores startup definitions and leaves the session empty and `ready`. On the next login explicitly reload or set the new snapshot.

### Translate writes by their effect

| Legacy operation | Target operation on `PermissionsService` |
|---|---|
| `loadPermissions(names, fn)` | `setPermissions(names, validator)` replaces direct permissions only. Adapt `fn` in step 6. |
| `addPermission(nameOrList, fn)` | `grant(nameOrList, validator)`; omit the validator for unconditional access. |
| `removePermission(name)` | `revoke(name)` removes the direct source only. |
| `flushPermissions()` | `setPermissions([])` for direct permissions only; `reset()` for logout. |
| `addRole('REVIEWER', ['user.read', 'user.review'])` | Define `REVIEWER` as `derived` with `when: { all: [...] }` as in step 3. |
| `addRole(name, fn)` / `addRoles(map)` | `defineRoles({ [name]: { kind: 'derived', when: validator } })`; convert every entry in a batch. |
| `addRoleWithPermissions('EDITOR', rights)` | Define `EDITOR` as `assigned` with `grants: rights`, then `assignRole('EDITOR')` or include it in `setAccess`. |
| Remove a user's role | `revokeRole(name)` retains the definition. |
| `removeRole(name)` / `flushRoles()` | `removeRole(name)` / `clearRoles()` remove definitions and assignments. |

An assigned role with no definition can still be checked by name. A derived role cannot be assigned and never grants permissions. Do not copy role grants into the direct list unless they must survive role removal. Revoking one of two sources leaves the other active. A role grant also satisfies a permission independently of its direct validator. Put mandatory restrictions in the shared rule.

## Step 5. Convert names and lists into explicit rules

**Before:** `only: ['ADMIN', 'user.delete'], except: ['blocked']`.

**After — `access.rules.ts`:**

```ts
import type { Rule } from 'ngx-access-rules';

export const deleteUser = {
  all: [
    { none: ['blocked'] },
    { any: [{ role: 'ADMIN' }, 'user.delete'] },
  ],
} as const satisfies Rule;
```

| Intended behavior | Target `Rule` |
|---|---|
| Permission A | `'A'` |
| Role A | `{ role: 'A' }` |
| Either namespace explicitly counts | `{ any: ['A', { role: 'A' }] }` |
| `only` requires at least one match | `{ any: ['A', 'B'] }` |
| Both required | `{ all: ['A', 'B'] }` |
| `except` excludes either match | `{ none: ['A', 'B'] }` |
| Invert a rule | `{ not: { role: 'GUEST' } }` |
| Public by design | Omit the directive or guard. |

Names are case-sensitive. Use exactly one operator per object. Bare arrays, blank names, empty lists and cyclic rules are invalid. For dynamic lists, handle the empty case explicitly according to policy; do not make an unresolved route public. `as const satisfies Rule` preserves non-empty tuples and checks the shape.

Evaluation runs left to right and stops once decided. Put exclusions first. A failed `any` reports its first denial. An evaluated technical error stops the check, even under `not` or `none`. `*` is literal by default. Review existing names before opting into `wildcards: true` or introducing assigned role inheritance via `extends` (see [Roles](./ROLES.md)).

## Step 6. Replace service checks, subscriptions and validators

**Before:** `await permissions.hasPermission('user.delete')` or `await roles.hasRole('ADMIN')`. For individual checks pass `'user.delete'` or `{ role: 'ADMIN' }` respectively. For the complete action use `deleteUser`.

**After — component fields and method:**

```ts
// Import inject from '@angular/core', PermissionsService from 'ngx-access-rules',
// and deleteUser from './access.rules'.
private readonly access = inject(PermissionsService);
readonly canDelete = this.access.can(deleteUser);
readonly deleteState = this.access.decision(deleteUser);

async requestDelete(): Promise<void> {
  const result = await this.access.check(deleteUser);
  if (result.status !== 'allowed') return;
  // Call the application's delete API. The server must authorize the request.
}
```

`check()` returns a decision object, so `if (await access.check(rule))` would also accept denials. Inspect `status`. A denial has `reason` (`missing` or `excluded`) and `rule`. An error has `reason` (`invalid-rule`, `load`, `validation`, `timeout` or `cancelled`). Pass `{ signal: controller.signal }` as the second argument to cancel a pending check.

Create `can()` or `decision()` once in an injection context, or pass `{ injector }`. Read the Signal with `canDelete()` or `deleteState()`. Choose `decision()` when the UI distinguishes loading and errors. Each independent check may rerun validators.

| Legacy read | Target read |
|---|---|
| `getPermissions()` / `getPermission(name)` | `access.access().permissions` / `.includes(name)` for direct membership only |
| `getRoles()` / `getRole(name)` | `access.definitions()` / `access.definitions()[name]` for definitions |
| Assigned role names | `access.access().roles` |
| Effective permission or role | `access.check(name)` or `access.check({ role: name })` |
| `permissions$` / `roles$` | Observe the snapshot or definitions; adapt consumers expecting keyed objects. |

```ts
// Component fields; import toObservable from '@angular/core/rxjs-interop'
// and map from 'rxjs'.
readonly snapshot$ = toObservable(this.access.access);
readonly permissions$ = this.snapshot$.pipe(map(snapshot => snapshot.permissions));
readonly assignedRoles$ = this.snapshot$.pipe(map(snapshot => snapshot.roles));
readonly definitions$ = toObservable(this.access.definitions);
```

**Validator before:** `permissions.addPermission('user.edit', (name, store) => this.policy.canEdit(name, store))`.

**After:** adapt your policy service to the new context. Here `PolicyApi.canEdit` accepts a name, direct role names and an abort signal.

```ts
this.access.grant('user.edit', ({ name, access, signal }) =>
  inject(PolicyApi).canEdit(name, access.roles, signal)
);
```

Return a strict boolean, a Promise of a boolean or an Observable of a boolean. Return `false` for an ordinary rejection. Throwing, rejecting, completing without a value or returning `undefined` means error. Only the first emission counts. Pass `signal` to cancellable work. Call `inject()` and read reactive dependencies before the first `await`. The default timeout is 10 seconds per load or asynchronous validation.

`setAccess()` and a successful loader replace direct validators. Reapply session-specific validators after replacement. If every source must pass a condition, model it as a separate derived role in an `all` rule so another grant cannot bypass it.

## Step 7. Convert templates and view strategies

**Before:**

```html
<ng-template [ngxPermissionsOnly]="['ADMIN', 'user.delete']"
             [ngxPermissionsExcept]="['blocked']">
  <button>Delete user</button>
</ng-template>
```

**After — `delete-button.ts`:**

```ts
import { Component } from '@angular/core';
import { NgxCanDirective } from 'ngx-access-rules';
import { deleteUser } from './access.rules';

@Component({
  selector: 'app-delete-button',
  imports: [NgxCanDirective],
  template: `
    <button *ngxCan="rule; else denied; loading pending; error failed">
      Delete user
    </button>
    <ng-template #denied>Deletion is not permitted.</ng-template>
    <ng-template #pending>Checking access…</ng-template>
    <ng-template #failed>Could not check access.</ng-template>
  `,
})
export class DeleteButton {
  readonly rule = deleteUser;
}
```

Keep your existing click binding. For a single literal use `*ngxCan="'user.read'"`. Replace `*ngxPermissionsExcept="['blocked']"` with `*ngxCan="{ not: 'blocked' }"`. Replace old `Then` and `Else` inputs with `ngxCanThen` and `ngxCanElse`, or `then` and `else` in the shorthand.

For `permissionsAuthorized` and `permissionsUnauthorized`, use the long form and update your handlers to receive `Allowed` and `Denial`:

```html
<ng-template [ngxCan]="rule" (ngxAllowed)="onAllowed($event)"
             (ngxDenied)="onDenied($event)">
  <button>Delete user</button>
</ng-template>
```

To explain a denial, add `let-failure` to the `else` template and read `failure.reason`. Events fire on the first allow/deny result and transitions between them. Loading and errors use their own templates, hidden by default. They do not emit denial events.

For controls that should remain visible, import `NgxDisableUnlessDirective` or `NgxReadonlyUnlessDirective` and use `<button [ngxDisableUnless]="rule">Delete user</button>` or `<input [ngxReadonlyUnless]="'user.edit'">`. Existing disabled and readonly bindings still apply. For Angular Forms, drive form state from `can()`.

Move custom strategies into the root provider's `view` option. For example:

```ts
view: {
  strategies: {
    render: ({ container, template }) => {
      container.createEmbeddedView(template);
      return () => container.clear();
    },
  },
  onAllow: 'render',
  onDeny: 'remove',
},
```

Use `ngxCanOnAllow` / `ngxCanOnDeny` for local overrides. Precedence is local strategy, explicit `then`/`else`, configured strategy, then `show`/`remove`. Unknown strategies hide the view. `PermissionViewService.configure()` replaces the whole view configuration.

## Step 8. Replace route metadata and guards

**Before — route entry:**

```ts
{
  path: 'users/:id/delete',
  component: DeleteUserPage,
  canActivate: [NgxPermissionsGuard],
  data: { permissions: {
    only: ['ADMIN', 'user.delete'], except: ['blocked'], redirectTo: '/forbidden',
  } },
}
```

**After — `app.routes.ts`:**

```ts
import type { Routes } from '@angular/router';
import { canActivateWith } from 'ngx-access-rules/router';
import { deleteUser } from './access.rules';
import { DeleteUserPage } from './delete-user.page';
import { ForbiddenPage } from './forbidden.page';

export const routes: Routes = [
  {
    path: 'users/:id/delete',
    component: DeleteUserPage,
    canActivate: [canActivateWith(deleteUser, { redirectTo: '/forbidden' })],
  },
  { path: 'forbidden', component: ForbiddenPage },
];
```

Keep unrelated guards and route data. Remove `data.permissions` once no other consumer reads it. The new guards take their rules directly. Keep redirect destinations accessible to prevent loops.

| Old behavior | Replacement from `ngx-access-rules/router` |
|---|---|
| `canActivate` | `canActivateWith(rule, options)` |
| `canActivateChild` | `canActivateChildWith(rule, options)` on the parent. For distinct policies, use a factory receiving the child snapshot or separate activation guards on each child. |
| `canLoad` | `canMatch: [canMatchWith(rule, { redirectTo: '/forbidden' })]` on the lazy route. Without a redirect, `false` lets Angular try another match. Test same-path and wildcard routes. |
| Dynamic `only` / `except` | A synchronous rule factory receiving `{ route, state }` for activation or `{ route, segments }` for matching. Use validators for async work. |

For example, replace a per-permission redirect map and `navigationCommands` / `navigationExtras` with a callback. This separate example protects a profile page:

```ts
import { inject } from '@angular/core';
import { RedirectCommand, Router } from '@angular/router';
import { canActivateWith } from 'ngx-access-rules/router';

export const profileGuard = canActivateWith(
  ({ route }) => route.params['id'] === 'self' ? 'profile.read' : 'user.read',
  {
    redirectTo: (failure, { state }) => {
      if (failure.status === 'error') return '/unavailable';
      if (failure.rule === 'profile.read') return '/login';
      const target = inject(Router).createUrlTree(['/forbidden'], {
        queryParams: { from: state.url },
      });
      return new RedirectCommand(target, { replaceUrl: true });
    },
  },
);
```

Register all destination routes. For role rules, narrow `failure.rule` to an object before reading `.role`. Use `failure.reason === 'excluded'` for exclusions. Return a URL string, `UrlTree`, `RedirectCommand` or `false` from the callback. Avoid starting a second navigation. If a newer navigation supersedes a pending check, the router cancels that check. If access changes instead, the guard checks again.

## Step 9. Recreate lazy-feature isolation

With shared state, omit `forChild()` and inherit the root service. For legacy `forChild({ permissionsIsolate: true, rolesIsolate: false })`, import `providePermissionScope` from `ngx-access-rules` and add this to the feature route:

```ts
providers: [
  providePermissionScope({
    permissions: 'isolated',
    roles: 'shared',
    view: { onDeny: 'remove' },
  }),
],
```

Omitted areas are shared. Use `roles: 'isolated'` for `rolesIsolate: true`. An isolated role store starts without parent definitions. A local `view` replaces inherited view settings. Inject the service inside the feature; a root singleton still uses the root service.

With partial isolation, the parent owns loading. Shared writes affect the parent, and a shared role can grant a permission even when direct permissions are isolated. Parent session replacement clears local assignments and direct grants tied to that session. Test logout and route reuse.

Isolate both stores for an empty, independent `ready` session. Initialize and clear it explicitly. For a feature with its own loader, use a new `providePermissions({ loader })` on the route instead.

## Step 10. Verify the migration

Replace legacy test modules and stub directives with `providePermissionsTesting` from `ngx-access-rules/testing`. Use `evaluate` for policy tests. `allow-all` and `deny-all` force outcomes for the service, directives and guards, so they cannot establish policy correctness.

**`access.rules.spec.ts` — Angular TestBed and Vitest:**

```ts
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { PermissionsService, type AccessSnapshot } from 'ngx-access-rules';
import { providePermissionsTesting } from 'ngx-access-rules/testing';
import { deleteUser } from './access.rules';

describe('delete user migration', () => {
  const cases: [AccessSnapshot, 'allowed' | 'missing' | 'excluded'][] = [
    [{ permissions: [], roles: [] }, 'missing'],
    [{ permissions: [], roles: ['ADMIN'] }, 'allowed'],
    [{ permissions: ['user.delete'], roles: [] }, 'allowed'],
    [{ permissions: ['blocked'], roles: ['ADMIN'] }, 'excluded'],
    [{ permissions: ['blocked', 'user.delete'], roles: [] }, 'excluded'],
    [{ permissions: ['ADMIN'], roles: [] }, 'missing'],
  ];

  it.each(cases)('checks %j → %s', async (access, expected) => {
    TestBed.configureTestingModule({
      providers: [providePermissionsTesting({ mode: 'evaluate', access })],
    });
    const result = await TestBed.inject(PermissionsService).check(deleteUser);
    expect(result.status === 'denied' ? result.reason : result.status).toBe(expected);
  });
});
```

For roles with grants or derived conditions, pass the production definitions via `config: { roles }` in `evaluate` mode. For loader tests use the real `providePermissions({ loader })`.

Repeat the step 1 matrix through the rendered component and router. Use a component fixture and Angular's `RouterTestingHarness` or the application's end-to-end suite. Verify these additional cases where applicable:

- [ ] One matching name distinguishes `any` from `all`. A matching exclusion wins.
- [ ] Changing only the redirect target never changes the access decision.
- [ ] Removing one source preserves a grant until the last source is revoked.
- [ ] Concurrent views and guards share one initial load. No protected content appears while pending.
- [ ] A timeout, malformed rule or rejected validator never authorizes through negation.
- [ ] Logout during loading and switching users during validation cannot restore old access.
- [ ] Lazy features preserve the intended isolation, including after revisiting a cached route.

## Step 11. Remove the legacy package and release

1. Repeat the inventory search. Remove old modules, aliases, providers, test doubles, temporary dual writes and unused route metadata. Check workspace libraries and peer dependencies too.
2. In the consumer root, run the following commands, substituting your project's test and build scripts if different:

   ```sh
   npm uninstall ngx-permissions
   npm ls ngx-access-rules
   npm ci
   npm test
   npm run build
   ```

3. Verify direct navigation after a hard refresh, logout, login as a different user, and the denied destination. Confirm server authorization still applies independently.
4. Record the tested version, matrix results and any intentional policy changes. Commit the updated lockfile with the application changes. If a regression appears, restore the previous application and matching lockfile together, reinstall with `npm ci`, and rerun the failing case.

## Troubleshooting

| Symptom | First check |
|---|---|
| Angular cannot bind `ngxCan` | Import `NgxCanDirective` where the template is compiled. Use `*ngxCan` on an element or `[ngxCan]` on `ng-template`. |
| `PermissionsService` has no provider | Register `providePermissions()` in the root environment providers. |
| A role exists but access is denied | Check assignment versus definition, exact spelling and `{ role: name }` versus a permission string. |
| A revoked permission still works | Inspect assigned roles and their `grants`, including shared scopes. |
| The first deep link fails but a second attempt works | Move asynchronous setup into the loader or await session initialization before routing. |
| A validator disappeared after refresh | Check whether `setAccess()` or a loader replaced the direct permission list. |
| A denied lazy URL opens another page | Inspect `canMatch` fallthrough and configure an explicit redirect if required. |
