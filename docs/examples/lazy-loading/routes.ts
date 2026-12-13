import type { Route, Routes } from '@angular/router';
import { providePermissionScope } from 'ngx-access-rules';
import { canMatchWith } from 'ngx-access-rules/router';

export function reports(load: () => Promise<Routes>): Route {
  return {
    path: 'reports',
    providers: [providePermissionScope({ permissions: 'isolated', roles: 'shared' })],
    canMatch: [canMatchWith({ role: 'READER' }, { redirectTo: '/forbidden' })],
    loadChildren: load,
  };
}
