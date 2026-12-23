import {
  computed, DestroyRef, effect, EffectRef, inject, Injectable, Injector, isSignal, PendingTasks,
  runInInjectionContext, signal, Signal, untracked,
} from '@angular/core';
import { evaluate, type Trace, type Validation } from './evaluate';
import { failure, isPromise, resolveOnce, waitForLoad } from './async-value';
import { candidates, copyRule, mergeDefinitions, nameOf, namesOf } from './rules';
import { assignments, CONFIG, Grants, Roles, Session } from './store';
import type {
  AccessError, AccessSnapshot, Decision, DecisionState, PermissionName, RoleDefinitions, RoleName, Rule, Validator,
  CheckOptions, Explanation, GrantSource, ReactiveOptions, Resource,
} from './types';

function list(names: string | readonly string[]): string[] {
  return typeof names === 'string' ? [nameOf(names)] : namesOf(names);
}

type Outcome<T> = T | Promise<T>;
type Watch = (validate: () => Outcome<boolean>) => Promise<boolean>;
type Run<T extends DecisionState = DecisionState> = (abort?: AbortSignal, watch?: Watch) => Outcome<T>;
const cancelled = { status: 'error', reason: 'cancelled' } as const;
const loading = { status: 'loading' } as const;

/** Equal decisions leave dependent views and custom strategies untouched. */
function sameDecision(a: DecisionState, b: DecisionState): boolean {
  if (a.status === 'denied') return b.status === 'denied' && a.reason === b.reason && a.rule === b.rule;
  if (a.status === 'error') return b.status === 'error' && a.reason === b.reason && a.cause === b.cause;
  return a.status === b.status;
}

@Injectable()
export class PermissionsService {
  private readonly injector = inject(Injector);
  private readonly grants = inject(Grants);
  private readonly roles = inject(Roles);
  private readonly session = inject(Session);
  private readonly wildcards = inject(CONFIG).wildcards === true;
  private readonly lifetime = new AbortController();

  readonly status = this.session.status.asReadonly();
  /** Source inventory, not authorization: validators and derived roles require a decision. */
  readonly effectiveRoles = computed(() => Object.freeze([...this.roles.effective()]));
  readonly effectivePermissions = computed(() => Object.freeze([...new Set([
    ...this.grants.value().keys(), ...this.roles.inherited().keys(),
  ])]));

  sourcesOf(name: PermissionName): readonly GrantSource[] {
    const sources: GrantSource[] = [];
    for (const grant of candidates(nameOf(name), this.wildcards)) {
      if (this.grants.value().has(grant)) {
        sources.push({ type: 'direct', grant, conditional: !!this.grants.value().get(grant) });
      }
      for (const role of this.roles.inherited().get(grant) ?? []) {
        sources.push({ type: 'role', name: role, grant });
      }
    }
    return sources;
  }
  readonly definitions: Signal<RoleDefinitions> = computed(() => this.roles.value().definitions);
  readonly access = computed<AccessSnapshot>(() => Object.freeze({
    permissions: Object.freeze([...this.grants.value().keys()]),
    roles: Object.freeze([...this.roles.value().assigned]),
  }));

  constructor() {
    inject(DestroyRef).onDestroy(() => this.lifetime.abort());
  }

  setAccess(access: AccessSnapshot): void {
    this.session.commit(this.grants, this.roles, access, 'set');
  }

  setPermissions(names: readonly PermissionName[], validate?: Validator<PermissionName>): void {
    this.grants.replace(new Map(namesOf(names).map(name => [name, validate])));
  }

  grant(names: PermissionName | readonly PermissionName[], validate?: Validator<PermissionName>): void {
    const next = new Map(this.grants.value());
    for (const name of list(names)) next.set(name, validate);
    this.grants.replace(next);
  }

  revoke(names: PermissionName | readonly PermissionName[]): void {
    const next = new Map(this.grants.value());
    for (const name of list(names)) next.delete(name);
    this.grants.replace(next);
  }

  defineRoles(definitions: RoleDefinitions): void {
    const current = this.roles.value();
    const merged = mergeDefinitions(current.definitions, definitions);
    const assigned = assignments([...current.assigned], merged);
    this.roles.replace({ assigned, definitions: merged });
  }

  removeRole(name: RoleName): void {
    const current = this.roles.value();
    const definitions = Object.assign(Object.create(null), current.definitions);
    delete definitions[nameOf(name)];
    const assigned = new Set(current.assigned);
    assigned.delete(name);
    this.roles.replace({ definitions: mergeDefinitions(definitions, {}), assigned });
  }

  assignRole(names: RoleName | readonly RoleName[]): void {
    const { assigned, definitions } = this.roles.value();
    this.roles.replace({ definitions, assigned: assignments([...assigned, ...list(names)], definitions) });
  }

  revokeRole(names: RoleName | readonly RoleName[]): void {
    const current = this.roles.value();
    const assigned = new Set(current.assigned);
    for (const name of list(names)) assigned.delete(name);
    this.roles.replace({ ...current, assigned });
  }

  clearRoles(): void {
    this.roles.replace({ assigned: new Set(), definitions: mergeDefinitions({}, {}) });
  }

  reset(): void {
    this.session.commit(this.grants, this.roles, { permissions: [], roles: [] }, 'reset');
  }

  /** Rejects with an `Error` that carries the `AccessError` fields. */
  async reload(): Promise<void> {
    const error = await this.session.load();
    if (error) throw Object.assign(new Error(`Permissions reload failed: ${error.reason}`), error);
  }

  check(rule: Rule, options?: CheckOptions): Promise<Decision> {
    return this.runCheck(rule, options);
  }

  async explain(rule: Rule, options?: CheckOptions): Promise<Explanation> {
    const trace: Trace = { children: [] };
    const result = await this.runCheck(rule, options, trace);
    return { ...result, children: trace.children };
  }

  // The ɵ members are internal and serve the router entry point.
  get ɵdestroyed(): boolean { return this.lifetime.signal.aborted; }

  /** Captures the session and its access. Every change of grants, roles or definitions replaces the snapshot. */
  ɵcapture(): () => boolean {
    const generation = this.session.lifetime;
    const access = this.access();
    return () => !generation.aborted && this.access() === access;
  }

  /** Starts or joins the load a check has to wait for. */
  ɵload(abort?: AbortSignal): Promise<AccessError | undefined> | undefined {
    const pending = this.session.ensure();
    return pending && waitForLoad(pending, abort ? AbortSignal.any([abort, this.lifetime.signal]) : this.lifetime.signal);
  }

  private async runCheck(rule: Rule, options?: CheckOptions, trace?: Trace): Promise<Decision> {
    const abort = options?.signal;
    const resource = options?.resource;
    if (abort?.aborted) return cancelled;
    let validated: Rule;
    try {
      validated = copyRule(rule);
    } catch (cause) {
      return { status: 'error', reason: 'invalid-rule', cause };
    }
    const pending = this.ɵload(abort);
    const generation = this.session.lifetime;
    const error = pending && await pending;
    if (error) return error;
    if (generation.aborted || this.lifetime.signal.aborted || abort?.aborted) return cancelled;
    const plan = this.prepare(validated, resource, trace);
    return typeof plan === 'function' ? plan(abort) : plan;
  }

  private prepare(rule: Rule, resource?: Resource, trace?: Trace): Decision | Run<Decision> {
    const context = {
      grants: this.grants.value(), inherited: this.roles.inherited(),
      roles: this.roles.effective(), definitions: this.definitions(), wildcards: this.wildcards,
    };
    const probe = evaluate(rule, context, trace).next();
    if (probe.done) return probe.value;

    const access = this.access();
    const lifetimes = [
      this.lifetime.signal, this.session.lifetime, this.grants.lifetime, this.roles.lifetime,
    ];
    return (abort, watch) => {
      const signal = AbortSignal.any(abort ? [...lifetimes, abort] : lifetimes);
      const steps = evaluate(rule, context, trace);
      const validate = ({ name, validator }: Validation) => resolveOnce(
        s => runInInjectionContext(this.injector, () => validator({ name, access, signal: s, resource })),
        signal, this.session.timeoutMs,
      );
      const advance = (value: boolean) => {
        signal.throwIfAborted();
        if (typeof value !== 'boolean') throw new TypeError('Expected a boolean validator result');
        return steps.next(value);
      };
      const finish = async (pending: Promise<boolean>): Promise<Decision> => {
        try {
          let step = advance(await pending);
          while (!step.done) {
            const request = step.value;
            step = advance(await (watch ? watch(() => validate(request)) : validate(request)));
          }
          return step.value;
        } catch (error) {
          return failure('validation', error, signal);
        }
      };
      try {
        let step = steps.next();
        while (!step.done) {
          const value = validate(step.value);
          if (isPromise(value)) return finish(value);
          step = advance(value);
        }
        return step.value;
      } catch (error) {
        return failure('validation', error, signal);
      }
    };
  }

  decision(rule: Rule | Signal<Rule>, options?: ReactiveOptions): Signal<DecisionState> {
    const injector = options?.injector ?? inject(Injector);
    const tasks = injector.get(PendingTasks);
    const revision = signal(0);
    // Copy once per rule. Later grant changes reuse it, so equal denials share its nodes.
    const validated = computed(() => copyRule(isSignal(rule) ? rule() : rule));
    const plan = computed<Decision | Run>(() => {
      revision();
      try {
        const input = validated();
        const resource = options?.resource;
        const status = this.status();
        if (status === 'ready') return this.prepare(input, isSignal(resource) ? resource() : resource);
        if (status === 'error' && this.session.failure) return this.session.failure;
        return () => untracked(async () => (await this.session.ensure()) ?? loading);
      } catch (cause) {
        return { status: 'error', reason: 'invalid-rule', cause } as const;
      }
    });
    const result = signal<{ run: Run; decision: DecisionState } | undefined>(undefined);
    effect(onCleanup => {
      const run = plan();
      if (typeof run !== 'function') {
        result.set(undefined);
        return;
      }
      const controller = new AbortController();
      const watchers: EffectRef[] = [];
      let done: (() => void) | undefined;
      onCleanup(() => {
        controller.abort();
        for (const watcher of watchers) watcher.destroy();
        done?.();
      });
      // Validators that start after an await run outside this effect. Keep their synchronous
      // Signal reads tracked until the whole plan is replaced, even after a decision.
      const watch: Watch = validate => new Promise((resolve, reject) => {
        const cancel = () => reject(controller.signal.reason);
        if (controller.signal.aborted) return cancel();
        controller.signal.addEventListener('abort', cancel, { once: true });
        let started = false;
        watchers.push(effect(() => {
          if (started) {
            revision.update(value => value + 1);
            return;
          }
          started = true;
          controller.signal.removeEventListener('abort', cancel);
          try { resolve(validate()); } catch (cause) { reject(cause); }
        }, { injector, manualCleanup: true }));
      });
      // This effect tracks every validator up to the first asynchronous one. If all of them
      // answer at once, the decision settles in this flush and views skip the loading state.
      const outcome = run(controller.signal, watch);
      if (!isPromise(outcome)) {
        result.set({ run, decision: outcome });
        return;
      }
      result.set(undefined);
      done = tasks.add();
      void outcome.then(decision => {
        if (!controller.signal.aborted) result.set({ run, decision });
      }).finally(done);
    }, { injector });
    return computed(() => {
      const current = plan();
      if (typeof current !== 'function') return current;
      const last = result();
      return last?.run === current ? last.decision : loading;
    }, { equal: sameDecision });
  }

  can(rule: Rule | Signal<Rule>, options?: ReactiveOptions): Signal<boolean> {
    const state = this.decision(rule, options);
    return computed(() => state().status === 'allowed');
  }
}
