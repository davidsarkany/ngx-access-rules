# Integration examples

The source files below are compiled in the isolated consumer check. They accept application-owned session inputs so you can use your existing identity provider.

| Scenario | Example | Where to use it |
|---|---|---|
| Standalone setup | [Basic app](./examples/basic/main.ts) | Scratch `src/main.ts` or StackBlitz |
| JWT | [Map verified claims](./examples/jwt/claims.ts) | After your authentication client has validated the token |
| Keycloak | [Client roles](./examples/keycloak/roles.ts) | After login or token refresh |
| Lazy loading | [Feature scope](./examples/lazy-loading/routes.ts) | Route configuration |
| Async loader | [Fetch a snapshot](./examples/async-loader/provider.ts) | Root providers |
| Background refresh | [Latest snapshot wins](./examples/background-refresh/refresh.ts) | Token refresh or polling without hiding views |
| Multi-tenant ownership | [Resource policy](./examples/multi-tenant/policy.ts) | Session and resource checks |
| Server rendering | [Per-request providers](./examples/ssr/providers.ts) | Application bootstrap on each request |
| Testing | [Evaluate real grants](./examples/testing/providers.ts) | TestBed providers |

For a detailed example with UI, route and test code, follow the [migration walkthrough](./MIGRATION.md).
