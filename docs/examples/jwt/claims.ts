import type { AccessSnapshot } from 'ngx-access-rules';

// Call only after the application's authentication layer has verified the JWT.
export function fromVerifiedClaims(claims: { scope?: string; roles?: string[] }): AccessSnapshot {
  return {
    permissions: (claims.scope ?? '').split(/\s+/).filter(name => ['report.read', 'report.edit'].includes(name)),
    roles: (claims.roles ?? []).filter(name => ['EDITOR', 'READER'].includes(name)),
  };
}
