# Testing policies

Use `providePermissionsTesting({ mode: 'evaluate', access: { permissions: [], roles: [] } })` with Angular TestBed and inject `PermissionsService`. Supply `config.roles` if production definitions matter. Assert the decision status, not the truthiness of its object. See the [complete parameterized spec](./MIGRATION.md) and [fixture](./examples/testing/providers.ts).

1. Exercise direct grants, inherited roles, denial and exclusion. Include two sources for one permission.
2. Render the template and navigate to the protected URL with the same snapshot. Use `fixture.whenStable()` for completed async work.
3. With the production loader provider, pause the loader, navigate away or reset the session and resolve it late. Protected content must stay hidden.
4. Switch resources while validation is pending and destroy the fixture. Verify cancellation and unsubscription.

Reserve forced `allow-all` and `deny-all` outcomes for layout tests. They override guards and services too.
