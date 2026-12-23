import { DestroyRef, inject, Injector, runInInjectionContext } from '@angular/core';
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

/** Bounds validators and factories that change access themselves. */
const MAX_RECHECKS = 10;
const cancelled = { status: 'error', reason: 'cancelled' } as const;

function guard<C>(rule: GuardRule<C>, options: GuardOptions<C> | undefined, context: C) {
  const injector = inject(Injector);
  const service = inject(PermissionsService);
  const router = inject(Router);
  const scope = inject(DestroyRef);
  const destroyed = () => scope.destroyed || service.ɵdestroyed;
  const decide = (rechecks: number): Observable<Decision> => defer(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let settled = false;
    let current: () => boolean;
    const attempt = async (): Promise<Decision> => {
      // Factories may read the session, so they wait for its data like the check does.
      const pending = service.ɵload(signal);
      current = service.ɵcapture();
      if (pending) {
        const error = await pending;
        if (error) return error;
        // Another reload can start, or the scope can end, before this continuation runs.
        if (signal.aborted || destroyed() || service.status() !== 'ready') return cancelled;
        current = service.ɵcapture();
      }
      let resolved: Rule;
      let resource: Resource | undefined;
      try {
        resolved = typeof rule === 'function' ? runInInjectionContext(injector, () => rule(context)) : rule;
        resource = runInInjectionContext(injector, () => options?.resource?.(context));
      } catch (cause) {
        return { status: 'error', reason: 'invalid-rule', cause };
      }
      return service.check(resolved, { signal, resource });
    };
    const superseded = (decision: Decision) =>
      decision.status === 'error' && decision.reason === 'cancelled' || !current();
    return from(attempt()).pipe(
      tap(() => { settled = true; }),
      finalize(() => { if (!settled) controller.abort(); }),
      // Compare on delivery: access may change after the check, before the router sees its result.
      // Only a newer navigation ends the guard, by unsubscribing. Never accept an outdated result.
      switchMap(decision => !superseded(decision) ? of(decision)
        : rechecks && !destroyed() ? decide(rechecks - 1) : of(cancelled)),
    );
  });
  return decide(MAX_RECHECKS).pipe(map(decision => {
    // A redirect callback could no longer inject anything.
    if (destroyed()) return false;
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
