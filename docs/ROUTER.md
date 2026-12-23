# Router integration

Use a shared rule for the route and action. Register `provideRouter(routes)` with routes for both destinations.

```ts
import { allOf, noneOf } from 'ngx-access-rules';
import { canActivateWith, canActivateChildWith, canMatchWith } from 'ngx-access-rules/router';

export const reportRule = allOf(noneOf('blocked'), 'report.read');
export const openReport = canActivateWith(reportRule, { redirectTo: '/forbidden' });
export const openChild = canActivateChildWith(({ route }) =>
  route.data['editable'] ? allOf(reportRule, 'report.edit') : reportRule);
export const matchReport = canMatchWith(reportRule, { redirectTo: '/forbidden' });
```

Place `openReport` in `canActivate`, `openChild` in the parent's `canActivateChild` or `matchReport` in `canMatch`. Use a redirect when a failed match must not fall through. Check direct URLs as well as in-app navigation. A guard repeats its check if access changes while it is pending. After a logout that check sees an empty session, so do not protect private routes with exclusions alone. Guard decisions occur at navigation time; keep displayed actions reactive after access changes.
