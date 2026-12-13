import { providePermissions } from 'ngx-access-rules';

function names(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every(n => typeof n === 'string' && n.trim())) {
    throw new TypeError('Expected an array of non-empty names');
  }
  return value;
}

export const session = providePermissions({
  loader: async signal => {
    const response = await fetch('/api/access', { signal });
    if (!response.ok) throw new Error('Access unavailable');
    const body = await response.json();
    return { permissions: names(body.permissions), roles: names(body.roles) };
  },
});
