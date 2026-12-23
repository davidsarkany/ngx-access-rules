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

`reload()` hides protected content until it completes. For a background refresh, fetch the snapshot yourself and commit it. Views whose decisions stay the same remain mounted:

```ts
import type { AccessSnapshot, PermissionsService } from 'ngx-access-rules';

export async function refresh(
  access: PermissionsService, load: (signal: AbortSignal) => Promise<AccessSnapshot>, session: AbortSignal,
) {
  const next = await load(session);
  // Abort the session signal on logout so that a late response cannot restore access.
  session.throwIfAborted();
  access.setAccess(next);
}
```

`setAccess()` discards direct validators. Express resource checks as derived roles to keep them across refreshes. See [scopes](./API.md) before introducing feature-specific stores.
