import type { AccessSnapshot, PermissionsService } from 'ngx-access-rules';

// Replaces access without a loading state. Only the latest request may commit its response.
export function backgroundRefresh(
  access: PermissionsService, load: (signal: AbortSignal) => Promise<AccessSnapshot>,
) {
  let current: AbortController | undefined;
  return {
    async refresh(): Promise<void> {
      current?.abort();
      const { signal } = current = new AbortController();
      const next = await load(signal);
      if (!signal.aborted) access.setAccess(next);
    },
    // Call before reset() on logout and before switching accounts.
    cancel(): void {
      current?.abort();
    },
  };
}
