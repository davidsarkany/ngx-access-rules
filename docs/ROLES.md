# Roles and permission sources

Use inheritance to share unconditional grants. Use a derived role when membership depends on other decisions.

```ts
import type { PermissionsService } from 'ngx-access-rules';

export function configure(access: PermissionsService) {
  access.defineRoles({
    READER: { kind: 'assigned', grants: ['file.read'] },
    EDITOR: { kind: 'assigned', extends: ['READER'], grants: ['file.edit'] },
    ACTIVE_EDITOR: { kind: 'derived', when: { all: [{ role: 'EDITOR' }, { not: 'blocked' }] } },
  });
  access.assignRole('EDITOR');
  return access.sourcesOf('file.read');
}
```

The source is `READER`, while `access().roles` contains only `EDITOR`. `effectiveRoles()` includes both. Use `check({ role: 'ACTIVE_EDITOR' })` for the derived condition. Remove child references before deleting a parent. Revoke the assigned role to remove inherited grants unless another source remains.

For prefix grants opt in through `providePermissions({ wildcards: true })`. A grant of `file.*` includes future file actions. Use explicit grants when a future action must require review.
