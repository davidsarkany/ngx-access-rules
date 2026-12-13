import {
  computed, DestroyRef, effect, EffectRef, inject, Injectable, Injector, isSignal, PendingTasks,
  runInInjectionContext, signal, Signal, untracked,
} from '@angular/core';
import { evaluate, type Trace } from './evaluate';
import { failure, resolveOnce, waitForLoad } from './async-value';
import { candidates, copyRule, mergeDefinitions, nameOf, namesOf } from './rules';
import { assignments, CONFIG, Grants, Roles, Session } from './store';
import type {
  AccessSnapshot, Decision, DecisionState, PermissionName, RoleDefinitions, RoleName, Rule, Validator,
  CheckOptions, Explanation, GrantSource, ReactiveOptions, Resource,
} from './types';

function list(names: string | readonly string[]): string[] {
  return typeof names === 'string' ? [nameOf(names)] : namesOf(names);
}

type Watch = (validate: () => Promise<boolean>) => Promise<boolean>;
type Run<T extends DecisionState = DecisionState> = (abort?: AbortSignal, watch?: Watch) => Promise<T>;
const cancelled = { status: 'error', reason: 'cancelled' } as const;
const loading = { status: 'loading' } as const;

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

  async reload(): Promise<void> {
    const error = await this.session.load();
    if (error) throw error;
  }

  check(rule: Rule, options?: CheckOptions): Promise<Decision> {
    return this.runCheck(rule, options);
  }

  async explain(rule: Rule, options?: CheckOptions): Promise<Explanation> {
    const trace: Trace = { children: [] };
    const result = await this.runCheck(rule, options, trace);
    return { ...result, children: trace.children };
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
    const pending = this.session.ensure();
    const generation = this.session.lifetime;
    if (pending) {
      const signal = abort ? AbortSignal.any([abort, this.lifetime.signal]) : this.lifetime.signal;
      const error = await waitForLoad(pending, signal);
      if (error) return error;
    }
    if (generation.aborted || this.lifetime.signal.aborted || abort?.aborted) return cancelled;
    const plan = this.prepare(validated, resource, trace);
    return typeof plan === 'function' ? plan(abort) : plan;
  }

  private prepare(rule: Rule, resource?: Resource, trace?: Trace): Decision | Run<Decision> {
    const steps = evaluate(rule, {
      grants: this.grants.value(), inherited: this.roles.inherited(),
      roles: this.roles.effective(), definitions: this.definitions(), wildcards: this.wildcards,
    }, trace);
    const first = steps.next();
    if (first.done) return first.value;

    const access = this.access();
    const lifetimes = [
      this.lifetime.signal, this.session.lifetime, this.grants.lifetime, this.roles.lifetime,
    ];
    return async (abort, watch) => {
      const signal = AbortSignal.any(abort ? [...lifetimes, abort] : lifetimes);
      try {
        let step: ReturnType<typeof steps.next> = first;
        while (!step.done) {
          const { name, validator } = step.value;
          const validate = () => resolveOnce(
            s => runInInjectionContext(this.injector, () => validator({ name, access, signal: s, resource })),
            signal, this.session.timeoutMs,
          );
          const value = await (watch ? watch(validate) : validate());
          signal.throwIfAborted();
          if (typeof value !== 'boolean') throw new TypeError('Expected a boolean validator result');
          step = steps.next(value);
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
    const plan = computed<Decision | Run>(() => {
      revision();
      try {
        const input = isSignal(rule) ? rule() : rule;
        const validated = copyRule(input);
        const resource = options?.resource;
        if (this.status() === 'ready') return this.prepare(validated, isSignal(resource) ? resource() : resource);
        return async () => (await this.session.ensure()) ?? loading;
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
      const done = tasks.add();
      // Each step may start after an await. Keep its synchronous Signal reads tracked
      // until the whole plan is replaced, including after a successful decision.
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
          resolve(validate());
        }, { injector, manualCleanup: true }));
      });
      onCleanup(() => {
        controller.abort();
        for (const watcher of watchers) watcher.destroy();
        done();
      });
      untracked(() => run(controller.signal, watch)).then(
        decision => {
          if (!controller.signal.aborted) result.set({ run, decision });
        },
        cause => {
          if (!controller.signal.aborted) result.set({ run, decision: { status: 'error', reason: 'validation', cause } });
        },
      ).finally(done);
    }, { injector });
    return computed(() => {
      const current = plan();
      if (typeof current !== 'function') return current;
      const last = result();
      return last?.run === current ? last.decision : loading;
    });
  }

  can(rule: Rule | Signal<Rule>, options?: ReactiveOptions): Signal<boolean> {
    const state = this.decision(rule, options);
    return computed(() => state().status === 'allowed');
  }
}
