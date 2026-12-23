import type { Injector, Signal, TemplateRef, ViewContainerRef } from '@angular/core';
import type { Observable } from 'rxjs';

/** Applications can narrow permission, role and resource via module augmentation. */
export interface PermissionSchema {}
type Name<K extends string> =
  K extends keyof PermissionSchema ? Extract<PermissionSchema[K], string> : string;
export type PermissionName = Name<'permission'>;
export type RoleName = Name<'role'>;
export type Resource = PermissionSchema extends { resource: infer R } ? R : unknown;
export interface CheckOptions {
  readonly signal?: AbortSignal;
  readonly resource?: Resource;
}
export interface ReactiveOptions {
  readonly injector?: Injector;
  readonly resource?: Resource | Signal<Resource | undefined>;
}

export type Rules = readonly [Rule, ...Rule[]];
interface Operators {
  role: RoleName;
  any: Rules;
  all: Rules;
  none: Rules;
  not: Rule;
}
type Operation<K extends keyof Operators> =
  { readonly [P in K]: Operators[P] } &
  { readonly [P in Exclude<keyof Operators, K>]?: never };
export type Rule = PermissionName | {
  [K in keyof Operators]: Operation<K>
}[keyof Operators];

export interface AccessSnapshot {
  readonly permissions: readonly PermissionName[];
  readonly roles: readonly RoleName[];
}
export type AsyncValue<T> = T | Promise<T> | Observable<T>;
export type Validator<N extends string> = (context: {
  readonly name: N;
  readonly access: AccessSnapshot;
  readonly signal: AbortSignal;
  readonly resource: Resource | undefined;
}) => AsyncValue<boolean>;

export type RoleDefinition =
  | { readonly kind: 'assigned'; readonly grants?: readonly PermissionName[]; readonly extends?: readonly RoleName[] }
  | { readonly kind: 'derived'; readonly when: Rule | Validator<RoleName> };
export type RoleDefinitions = Readonly<Partial<Record<RoleName, RoleDefinition>>>;

export type Denial = {
  readonly status: 'denied';
  readonly reason: 'missing' | 'excluded';
  readonly rule: Rule;
};
export type AccessError = {
  readonly status: 'error';
  readonly reason: 'invalid-rule' | 'load' | 'validation' | 'timeout' | 'cancelled';
  readonly cause?: unknown;
};
export type Allowed = { readonly status: 'allowed' };
export type Decision = Allowed | Denial | AccessError;
export interface DecisionNode {
  readonly rule: Rule;
  readonly status: Decision['status'] | 'skipped';
  readonly reason?: Denial['reason'];
  readonly children: readonly DecisionNode[];
}
export type Explanation = Decision & { readonly children: readonly DecisionNode[] };
export type GrantSource =
  | { readonly type: 'direct'; readonly grant: PermissionName; readonly conditional: boolean }
  | { readonly type: 'role'; readonly grant: PermissionName; readonly name: RoleName };
export type DecisionState = { readonly status: 'loading' } | Decision;
/** Context of `else` and `error` templates, read with `<ng-template #denied let-failure>`. */
export interface FailureContext<D extends Denial | AccessError> {
  readonly $implicit: D;
}
export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export type ViewHandler = (context: {
  readonly decision: Allowed | Denial;
  readonly template: TemplateRef<unknown>;
  readonly container: ViewContainerRef;
}) => void | (() => void);
export type ViewStrategy = string | ViewHandler;
export interface ViewConfig {
  readonly strategies?: Readonly<Record<string, ViewHandler>>;
  readonly onAllow?: ViewStrategy;
  readonly onDeny?: ViewStrategy;
}
export interface PermissionsConfig {
  readonly wildcards?: boolean;
  readonly roles?: RoleDefinitions;
  readonly loader?: (signal: AbortSignal) => AsyncValue<AccessSnapshot>;
  readonly timeoutMs?: number;
  readonly view?: ViewConfig;
}
export interface PermissionScope {
  readonly permissions?: 'shared' | 'isolated';
  readonly roles?: 'shared' | 'isolated';
  readonly view?: 'shared' | ViewConfig;
}
