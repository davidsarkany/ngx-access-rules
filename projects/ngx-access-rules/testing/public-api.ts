import {
  computed, inject, isSignal, makeEnvironmentProviders, provideEnvironmentInitializer,
  type EnvironmentProviders, type Signal,
} from '@angular/core';
import {
  PermissionsService, providePermissions, ɵPERMISSIONS_FACTORY, type AccessSnapshot, type Decision, type PermissionsConfig, type Rule,
} from 'ngx-access-rules';

export type TestAccess =
  | { readonly mode: 'allow-all' | 'deny-all' }
  | { readonly mode: 'evaluate'; readonly access: AccessSnapshot; readonly config?: Omit<PermissionsConfig, 'loader'> };

export function providePermissionsTesting(options: TestAccess): EnvironmentProviders {
  if (options.mode === 'evaluate') {
    return makeEnvironmentProviders([
      providePermissions(options.config),
      provideEnvironmentInitializer(() => inject(PermissionsService).setAccess(options.access)),
    ]);
  }
  class FixedPermissions extends PermissionsService {
    private fixed(rule: Rule): Decision {
      return options.mode === 'allow-all'
        ? { status: 'allowed' } : { status: 'denied', rule, reason: 'missing' };
    }
    override async check(rule: Rule): Promise<Decision> {
      return this.fixed(rule);
    }
    override async explain(rule: Rule) {
      return { ...this.fixed(rule), children: [] };
    }
    override decision(rule: Rule | Signal<Rule>): Signal<Decision> {
      return computed<Decision>(() => {
        try {
          return this.fixed(isSignal(rule) ? rule() : rule);
        } catch (cause) {
          return { status: 'error', reason: 'invalid-rule', cause };
        }
      });
    }
  }
  return makeEnvironmentProviders([
    providePermissions(),
    { provide: ɵPERMISSIONS_FACTORY, useValue: () => new FixedPermissions() },
  ]);
}
