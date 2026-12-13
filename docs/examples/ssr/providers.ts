import { provideClientHydration } from '@angular/platform-browser';
import { providePermissions, type AccessSnapshot } from 'ngx-access-rules';

// Call per bootstrap. Provide the same initial access on server and client.
export function requestProviders(snapshot: AccessSnapshot) {
  return [provideClientHydration(), providePermissions({ loader: () => snapshot })];
}
