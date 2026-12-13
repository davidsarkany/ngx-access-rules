import { role, type PermissionsService, type Rule } from 'ngx-access-rules';
declare module 'ngx-access-rules' {
  interface PermissionSchema { permission: 'read'; role: 'ADMIN'; resource: { owner: string } }
}
declare const access: PermissionsService;
access.check('read', { resource: { owner: 'me' } });
access.assignRole('ADMIN');
// @ts-expect-error a role name is not a permission
access.check('ADMIN');
// @ts-expect-error wrong namespace
role('read');
// @ts-expect-error resource schema is checked
access.check('read', { resource: 1 });
// @ts-expect-error empty lists are invalid
const bad: Rule = { any: [] };
