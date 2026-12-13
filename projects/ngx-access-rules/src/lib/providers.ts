import {
  DestroyRef, EnvironmentProviders, inject, Injectable, InjectionToken, makeEnvironmentProviders, signal,
} from '@angular/core';
import { PermissionsService } from './permissions.service';
import { CONFIG, Grants, Roles, Session } from './store';
import type { PermissionScope, PermissionsConfig, ViewConfig } from './types';

@Injectable()
export class PermissionViewService {
  private readonly current = signal<ViewConfig>(inject(CONFIG).view ?? {});
  readonly config = this.current.asReadonly();

  configure(config: ViewConfig): void {
    this.current.set(config);
  }
}

// Shared by the primary and testing entry points. Child scopes inherit the factory, not the instance.
export const ɵPERMISSIONS_FACTORY = new InjectionToken<() => PermissionsService>('PermissionsFactory');
const serviceProvider = { provide: PermissionsService, useFactory: () => inject(ɵPERMISSIONS_FACTORY)() };

export function providePermissions(config: PermissionsConfig = {}): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: CONFIG, useValue: config },
    { provide: ɵPERMISSIONS_FACTORY, useValue: () => new PermissionsService() },
    Grants, Roles, Session, serviceProvider, PermissionViewService,
  ]);
}

function localSlice<T extends Grants | Roles>(Slice: new () => T) {
  return {
    provide: Slice,
    useFactory: () => {
      const slice = new Slice();
      inject(Session).register(slice, inject(DestroyRef));
      return slice;
    },
  };
}

export function providePermissionScope(options: PermissionScope): EnvironmentProviders {
  const permissions = options.permissions === 'isolated';
  const roles = options.roles === 'isolated';
  const view = options.view;
  return makeEnvironmentProviders([
    {
      provide: CONFIG,
      useFactory: (): PermissionsConfig => {
        const parent = inject(CONFIG, { skipSelf: true });
        return {
          timeoutMs: parent.timeoutMs,
          wildcards: parent.wildcards,
          roles: roles ? {} : parent.roles,
          view: view === 'shared' || !view ? parent.view : view,
        };
      },
    },
    ...(permissions && roles ? [Grants, Roles, Session]
      : permissions ? [localSlice(Grants)] : roles ? [localSlice(Roles)] : []),
    ...(view && view !== 'shared' ? [PermissionViewService] : []),
    serviceProvider,
  ]);
}
