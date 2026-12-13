# Getting started

Use an Angular 22 application with RxJS 7.8. For the beta, run `npm ci`, `npm run build:lib` and `npm pack ./dist/ngx-access-rules` in the library checkout. In the application run `npm install /path/to/ngx-access-rules-0.1.0-beta.1.tgz`. If the beta is available in your registry, use `npm install ngx-access-rules@0.1.0-beta.1`.

## Run a first check

1. Keep `<app-root></app-root>` in `index.html`. Try the [standalone example](./examples/basic/main.ts) as `src/main.ts` in a scratch app.
2. Run `ng serve`. Initially the page says **Read only**. Select **Assign editor** to get `file.edit` through a role. Select **Sign out** to reset the session.
3. In an existing app, keep your bootstrap code. Add the example's `providePermissions` call to root providers and `NgxCanDirective` to the component's imports.
4. Replace the demo assignment with `access.setAccess({ roles, permissions })` after authentication. Use a [loader](./CONFIGURATION.md) for deep links that must wait for session data.
5. Protect a route using the [same rule](./ROUTER.md). Test both denied and allowed states, then test logout.

For applications using the older package, start with the [migration inventory](./MIGRATION.md).
