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

In the loader, reject malformed data and pass the supplied signal to network requests. The first check triggers the shared load. An independent `reload()` supersedes it and rejects on error. Use `status()` to offer a retry. Logout calls `reset()` on the owner. See [scopes](./API.md) before introducing feature-specific stores.
