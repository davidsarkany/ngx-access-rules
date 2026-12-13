import { allOf, role, type PermissionsService } from 'ngx-access-rules';

export function tenantPolicy(access: PermissionsService, currentTenant: () => string) {
  access.defineRoles({ SAME_TENANT: { kind: 'derived', when: ({ resource }) =>
    typeof resource === 'object' && resource !== null &&
    'tenantId' in resource && resource.tenantId === currentTenant(),
  } });
  return allOf('document.edit', role('SAME_TENANT'));
}
