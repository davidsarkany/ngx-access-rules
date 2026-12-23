# Configuration

Use one `providePermissions` per session owner. Omit a loader if login already supplies both arrays. Register any role definitions, view strategies and timeout alongside the loader.

```ts
import { providePermissions, type AccessSnapshot } from 'ngx-access-rules';

export function sessionProviders(load: (signal: AbortSignal) => Promise<AccessSnapshot>) {
  return providePermissions({
    loader: load,
    timeoutMs: 5000,
    wildcards: false,
    roles: { READER: { kind: 'assigned', grants: ['report.read'] } },
    view: { onDeny: 'remove' },
  });
}
```

In the loader, reject malformed data and pass the supplied signal to network requests. The first check triggers the shared load. An independent `reload()` supersedes it and rejects on error. Use `status()` to offer a retry. Logout calls `reset()` on the owner.

`reload()` hides protected content until it completes. For a refresh in the background, fetch the snapshot yourself and commit it with `setAccess()`. Views whose decisions stay the same remain mounted, unless their rule waits for an asynchronous validator. Commit only the latest response: a slow earlier one could restore a revoked permission. The [background refresh example](./examples/background-refresh/refresh.ts) cancels superseded requests. Call its `cancel()` before `reset()` and before switching accounts.

`setAccess()` discards direct validators. Express resource checks as derived roles to keep them across refreshes. See [scopes](./API.md) before introducing feature-specific stores.
