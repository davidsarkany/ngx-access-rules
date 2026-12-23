# ngx-access-rules

Use the same access rule in Angular 22 components, templates and routes. Combine direct permissions, inherited roles and resource-aware validators. Inspect a decision tree without running skipped validators.

**0.1.0-beta.1 · MIT · Angular 22 · Signals · RxJS 7.8**

**Zoneless by design · Zero Zone.js dependency**

Angular Signals keep permission-controlled views in sync when access changes. The test suite also verifies server-side rendering and hydration in a zoneless Angular 22 application.

[Live playground](https://davidsarkany.github.io/ngx-access-rules/) · [Searchable guides](https://davidsarkany.github.io/ngx-access-rules/docs/API/) · [AI documentation](https://davidsarkany.github.io/ngx-access-rules/llms.txt)

[Getting started](docs/GETTING_STARTED.md) · [API](docs/API.md) · [Migration from AlexKhymenko/ngx-permissions](docs/MIGRATION.md) · [Examples](docs/RECIPES.md) · [AI guide](docs/AI_GUIDE.md)

```ts
import { allOf, anyOf, noneOf, role } from 'ngx-access-rules';

export const deleteFile = allOf(noneOf('blocked'), anyOf(role('ADMIN'), 'file.delete'));
```

Add `providePermissions()` to application providers, import `NgxCanDirective` in the component, expose the rule as a field and set the signed-in user's snapshot using `PermissionsService.setAccess()`.

```html
<button *ngxCan="deleteFile">Delete file</button>
```

Use `canActivateWith(deleteFile)` from `ngx-access-rules/router` on the matching route. Enforce access separately on the server.

## Try it locally

```sh
npm ci
npm start
```

Open `http://localhost:4200` after starting the development server. Select **Delete**, enable the direct Delete switch, then **Block user**. Compare the rendered result, decision tree and protected URL. Edit a JSON rule or share the playground state. Documentation, search and StackBlitz examples are available under [Start](https://davidsarkany.github.io/ngx-access-rules/docs/GETTING_STARTED/).

## Compatibility

| Component | Package requirements | Development and verification |
|---|---|---|
| Angular core | `^22.0.0` | 22.3.3, zoneless |
| Angular router | `^22.0.0`, optional | 22.3.3 |
| RxJS | `^7.8.0` | 7.8.x |
| TypeScript, Angular compiler | `>=6.0.0` and `^22.0.0`, optional, for the migration tools. Angular's own compiler matrix still applies. | 6.0.x, 22.3.3 |
| Node.js / npm | Build and migration tools only | 24.22.0 / 12.2.3 |
| Browser | Angular 22 baseline, `AbortSignal.any` | Chromium via Playwright |

## Develop and verify

| Command | Result |
|---|---|
| `npm run docs` | Generate `api-manifest.json`, `llms-full.txt`, guide index and StackBlitz files. |
| `npm run check:links` | Check tracked documentation links. Add `-- --live` to verify external URLs and the deployed site. |
| `npm test` | Vitest, Angular integration and migration tests. |
| `npm run build` | Package in `dist/ngx-access-rules` and demo in `dist/demo/browser`. |
| `npm pack ./dist/ngx-access-rules` | Create the installable tarball. |
| `npm run test:consumer` | Install the built tarball in a temporary project, check types, migration, production build, SSR and hydration. Requires npm registry access. |
| `npm run test:e2e` | Run the playground in Chromium after generating docs. |
| `npm run verify` | Run the complete build and test workflow. Run `npx playwright install chromium --only-shell` first. |
| `npm run benchmark` | Measure the built library and update [benchmark results](docs/BENCHMARKS.md). |

The demo serves [llms.txt](https://davidsarkany.github.io/ngx-access-rules/llms.txt), [full text](https://davidsarkany.github.io/ngx-access-rules/llms-full.txt) and [the manifest](https://davidsarkany.github.io/ngx-access-rules/api-manifest.json). These files also ship in the package.

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changes](CHANGELOG.md) · [License](LICENSE)
