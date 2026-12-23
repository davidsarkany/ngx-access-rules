import { computed, DestroyRef, inject, Injectable, InjectionToken, Injector, runInInjectionContext, signal } from '@angular/core';
import { failure, resolveOnce } from './async-value';
import { mergeDefinitions, namesOf } from './rules';
import type {
  AccessError, AccessSnapshot, LoadStatus, PermissionsConfig, RoleDefinitions, Validator,
} from './types';

export const CONFIG = new InjectionToken<PermissionsConfig>('PermissionsConfig');

/** Replacing either shared slice immediately invalidates pending checks in all its consumers. */
class Slice<T> {
  private revision = new AbortController();
  readonly value;

  constructor(initial: T) {
    this.value = signal(initial);
    inject(DestroyRef).onDestroy(() => this.revision.abort());
  }

  get lifetime() { return this.revision.signal; }

  replace(next: T): void {
    this.stage(next).abort();
  }

  // Abort listeners can synchronously read or change the store. Notify only after commit.
  stage(next: T): AbortController {
    const previous = this.revision;
    this.revision = new AbortController();
    this.value.set(next);
    return previous;
  }
}

@Injectable()
export class Grants extends Slice<ReadonlyMap<string, Validator<string> | undefined>> {
  constructor() { super(new Map()); }
}

interface RoleState {
  assigned: ReadonlySet<string>;
  definitions: RoleDefinitions;
}

@Injectable()
export class Roles extends Slice<RoleState> {
  readonly initial: RoleDefinitions;

  constructor() {
    const definitions = mergeDefinitions({}, inject(CONFIG).roles ?? {});
    super({ assigned: new Set(), definitions });
    this.initial = definitions;
  }

  readonly effective = computed(() => {
    const { definitions, assigned } = this.value();
    const result = new Set(assigned);
    for (const name of result) {
      const def = definitions[name];
      if (def?.kind === 'assigned') for (const parent of def.extends ?? []) result.add(parent);
    }
    return result;
  });

  readonly inherited = computed(() => {
    const { definitions } = this.value();
    const result = new Map<string, string[]>();
    for (const name of this.effective()) {
      const definition = definitions[name];
      if (definition?.kind === 'assigned') {
        for (const grant of new Set(definition.grants)) {
          const sources = result.get(grant) ?? [];
          sources.push(name);
          result.set(grant, sources);
        }
      }
    }
    return result;
  });
}

export function assignments(names: readonly string[], definitions: RoleDefinitions): Set<string> {
  const assigned = new Set(namesOf(names));
  for (const name of assigned) {
    if (definitions[name]?.kind === 'derived') throw new TypeError(`Cannot assign derived role: ${name}`);
  }
  return assigned;
}

@Injectable()
export class Session {
  private readonly config = inject(CONFIG);
  private readonly injector = inject(Injector);
  private readonly grants = inject(Grants);
  private readonly roles = inject(Roles);
  private readonly localGrants = new Set<Grants>();
  private readonly localRoles = new Set<Roles>();
  private generation = new AbortController();
  private pending?: Promise<AccessError | undefined>;
  private error?: AccessError;
  readonly status = signal<LoadStatus>(this.config.loader ? 'idle' : 'ready');
  readonly timeoutMs = this.config.timeoutMs ?? 10_000;

  constructor() {
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0) {
      throw new RangeError('timeoutMs must be positive and finite');
    }
    inject(DestroyRef).onDestroy(() => this.generation.abort());
  }

  get lifetime() { return this.generation.signal; }

  /** The current load failure, available synchronously while `status()` is `error`. */
  get failure(): AccessError | undefined { return this.error; }

  register(slice: Grants | Roles, destroy: DestroyRef): void {
    if (slice instanceof Grants) {
      this.localGrants.add(slice);
      destroy.onDestroy(() => this.localGrants.delete(slice));
    } else {
      this.localRoles.add(slice);
      destroy.onDestroy(() => this.localRoles.delete(slice));
    }
  }

  private invalidate(): AbortController {
    const previous = this.generation;
    this.generation = new AbortController();
    this.pending = undefined;
    this.error = undefined;
    return previous;
  }

  commit(grants: Grants, roles: Roles, next: AccessSnapshot, mode: 'set' | 'reset' | 'load'): void {
    const map = new Map(namesOf(next.permissions).map(name => [name, undefined]));
    const definitions = mode === 'reset' ? roles.initial : roles.value().definitions;
    const assigned = assignments(next.roles, definitions);
    const previous = [grants.stage(map), roles.stage({ definitions, assigned })];
    if (grants === this.grants && roles === this.roles) {
      if (mode !== 'load') previous.push(this.invalidate());
      for (const local of this.localGrants) previous.push(local.stage(new Map()));
      for (const local of this.localRoles) {
        previous.push(local.stage({
          definitions: mode === 'reset' ? local.initial : local.value().definitions,
          assigned: new Set(),
        }));
      }
      this.status.set('ready');
    }
    for (const revision of previous) revision.abort();
  }

  ensure(): Promise<AccessError | undefined> | undefined {
    switch (this.status()) {
      case 'idle': return this.load();
      case 'loading': return this.pending;
      case 'error': return Promise.resolve(this.error);
      case 'ready': return undefined;
    }
  }

  load(): Promise<AccessError | undefined> {
    const loader = this.config.loader;
    if (!loader) throw new Error('No permissions loader configured');
    const previous = this.invalidate();
    const signal = this.lifetime;
    this.status.set('loading');
    // Publish the shared request before invoking user code.
    const pending = Promise.resolve().then(async () => {
      try {
        const next = await resolveOnce(
          s => runInInjectionContext(this.injector, () => loader(s)), signal, this.timeoutMs,
        );
        signal.throwIfAborted();
        this.commit(this.grants, this.roles, next, 'load');
        return undefined;
      } catch (cause) {
        const error = failure('load', cause, signal);
        if (!signal.aborted) {
          this.error = error;
          this.status.set('error');
        }
        return error;
      }
    });
    this.pending = pending;
    previous.abort();
    return pending;
  }
}
