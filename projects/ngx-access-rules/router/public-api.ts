import { inject, Injector, runInInjectionContext } from '@angular/core';
import { Router } from '@angular/router';
import { defer, finalize, from, map, Observable, of, switchMap, tap } from 'rxjs';
import { PermissionsService, ɵreportError } from 'ngx-access-rules';
import type {
  ActivatedRouteSnapshot, CanActivateChildFn, CanActivateFn, CanMatchFn,
  RedirectCommand, Route, RouterStateSnapshot, UrlSegment, UrlTree,
} from '@angular/router';
import type { AccessError, Decision, Denial, Resource, Rule } from 'ngx-access-rules';

export interface ActivationContext {
  readonly route: ActivatedRouteSnapshot;
  readonly state: RouterStateSnapshot;
}
export interface MatchContext {
  readonly route: Route;
  readonly segments: readonly UrlSegment[];
}
export type GuardRule<C> = Rule | ((context: C) => Rule);
export type RedirectTarget = string | UrlTree | RedirectCommand;
export interface GuardOptions<C> {
  readonly resource?: (context: C) => Resource;
  readonly redirectTo?: RedirectTarget | ((failure: Denial | AccessError, context: C) => RedirectTarget | false);
}

/** Bounds validators that change access themselves, and checks against a destroyed scope. */
const MAX_RECHECKS = 10;

function guard<C>(rule: GuardRule<C>, options: GuardOptions<C> | undefined, context: C) {
  const injector = inject(Injector);
  const service = inject(PermissionsService);
  const router = inject(Router);
  const decide = (rechecks: number): Observable<Decision> => defer((): Observable<Decision> => {
    let resolved: Rule;
    let resource: Resource | undefined;
    try {
      resolved = typeof rule === 'function' ? runInInjectionContext(injector, () => rule(context)) : rule;
      resource = runInInjectionContext(injector, () => options?.resource?.(context));
    } catch (cause) {
      return of({ status: 'error', reason: 'invalid-rule', cause } as const);
    }
    const controller = new AbortController();
    let settled = false;
    return from(service.check(resolved, { signal: controller.signal, resource })).pipe(
      tap(() => { settled = true; }),
      finalize(() => { if (!settled) controller.abort(); }),
    );
  }).pipe(
    // Login, logout, a reload or another grant supersedes the check, not the navigation.
    // Unsubscribing for a newer navigation never gets here.
    switchMap(decision => rechecks && decision.status === 'error' && decision.reason === 'cancelled'
      ? decide(rechecks - 1) : of(decision)),
  );
  return decide(MAX_RECHECKS).pipe(map(decision => {
    if (decision.status === 'allowed') return true;
    ɵreportError(decision, 'A route guard');
    const redirect = options?.redirectTo;
    if (redirect === undefined) return false;
    const target = typeof redirect === 'function'
      ? runInInjectionContext(injector, () => redirect(decision, context)) : redirect;
    return typeof target === 'string' ? router.parseUrl(target) : target;
  }));
}

export function canActivateWith(
  rule: GuardRule<ActivationContext>, options?: GuardOptions<ActivationContext>,
): CanActivateFn {
  return (route, state) => guard(rule, options, { route, state });
}

export function canActivateChildWith(
  rule: GuardRule<ActivationContext>, options?: GuardOptions<ActivationContext>,
): CanActivateChildFn {
  return canActivateWith(rule, options);
}

export function canMatchWith(
  rule: GuardRule<MatchContext>, options?: GuardOptions<MatchContext>,
): CanMatchFn {
  return (route, segments) => guard(rule, options, { route, segments });
}
