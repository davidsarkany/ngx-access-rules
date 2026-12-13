import type { PermissionsService } from 'ngx-access-rules';

export function syncClient(access: PermissionsService, client: string,
  token: { resource_access?: Record<string, { roles: string[] }> } | undefined) {
  if (!token) return access.reset();
  const roles = token.resource_access?.[client]?.roles ?? [];
  access.setAccess({ permissions: [], roles: roles.filter(r => ['ADMIN', 'READER'].includes(r)) });
}
