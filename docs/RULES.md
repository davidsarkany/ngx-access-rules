# Rules and decision traces

Use `noneOf('blocked')` first to stop blocked users before running more expensive checks.

```ts
import { allOf, anyOf, noneOf, role, type PermissionsService } from 'ngx-access-rules';

export async function inspect(access: PermissionsService) {
  const rule = allOf(noneOf('blocked'), anyOf(role('ADMIN'), 'user.delete'));
  return access.explain(rule);
}
```

For a blocked administrator the first child is denied with reason `excluded`. The second is `skipped`. For an administrator without `blocked`, the role matches and `user.delete` is skipped. `explain()` executes validators; use it instead of `check()` when a trace is needed. Avoid logging sensitive resource information or exception causes.

`not` inverts an ordinary denial. It cannot turn a timeout into permission. An exclusion-only rule can succeed for an empty session, so require a positive authentication condition for private content.
