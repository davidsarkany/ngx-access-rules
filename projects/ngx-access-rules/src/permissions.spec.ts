import { ApplicationRef, computed, createEnvironmentInjector, EnvironmentInjector, inject, InjectionToken, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, EMPTY, NEVER, Observable, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  PermissionsService, providePermissions, providePermissionScope,
  type AccessSnapshot, type PermissionsConfig, type Rule,
} from 'ngx-access-rules';

function setup(config: PermissionsConfig = {}) {
  TestBed.configureTestingModule({ providers: [providePermissions(config)] });
  return TestBed.inject(PermissionsService);
}

describe('permission decisions', () => {
  it('uses a single outcome per name and namespace within one decision', async () => {
    const role = vi.fn(() => true);
    const permission = vi.fn(() => true).mockReturnValueOnce(false);
    const service = setup({ roles: {
      edit: { kind: 'derived', when: role },
      wrapper: { kind: 'derived', when: { role: 'edit' } },
    } });
    service.grant('edit', permission);
    const rule: Rule = { all: [{ role: 'wrapper' }, { role: 'edit' }, { not: 'edit' }, 'edit'] };
    expect((await service.check(rule)).status).toBe('denied');
    expect(role).toHaveBeenCalledOnce();
    expect(permission).toHaveBeenCalledOnce();
    expect((await service.check('edit')).status).toBe('allowed');
    expect(permission).toHaveBeenCalledTimes(2);
  });

  it('commits both slices before invoking synchronous abort listeners', async () => {
    const service = setup();
    service.assignRole('old');
    let observed: AccessSnapshot | undefined;
    service.grant('pending', ({ signal }) => {
      signal.onabort = () => {
        observed = service.access();
        service.reset();
      };
      return NEVER;
    });
    const pending = service.check('pending');
    const next = { permissions: ['write'], roles: ['new'] };
    service.setAccess(next);
    expect(observed).toEqual(next);
    expect(service.access()).toEqual({ permissions: [], roles: [] });
    expect(await pending).toMatchObject({ reason: 'cancelled' });
  });

  it('observes rejected promises returned after synchronous logout', async () => {
    const service = setup();
    service.grant('edit', async () => {
      service.reset();
      throw new Error('expired');
    });
    expect(await service.check('edit')).toEqual({ status: 'error', reason: 'cancelled' });
  });

  it('rejects last-minute loader and validator emissions from abort handlers', async () => {
    const service = setup({ timeoutMs: 10, loader: signal => {
      const source = new Subject<AccessSnapshot>();
      signal.onabort = () => source.next({ permissions: ['edit'], roles: [] });
      return source;
    } });
    expect(await service.check('edit')).toMatchObject({ status: 'error', reason: 'timeout' });
    expect(service.status()).toBe('error');
    service.reset();
    service.grant('edit', ({ signal }) => {
      const source = new Subject<boolean>();
      signal.onabort = () => source.next(false);
      return source;
    });
    expect(await service.check({ not: 'edit' })).toMatchObject({ status: 'error', reason: 'timeout' });
  });

  it('keeps a shared load running when one caller cancels', async () => {
    const source = new Subject<AccessSnapshot>();
    const service = setup({ loader: () => source });
    const controller = new AbortController();
    const first = service.check('read', { signal: controller.signal });
    const second = service.check('read');
    controller.abort();
    expect(await first).toMatchObject({ reason: 'cancelled' });
    expect(source.observed).toBe(true);
    source.next({ permissions: ['read'], roles: [] });
    expect((await second).status).toBe('allowed');
  });

  it('keeps the parent error until the owner recovers, and clears local assignments on reload', async () => {
    const parent = setup({ loader: vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ roles: ['new'], permissions: [] }) });
    parent.setAccess({ roles: ['old'], permissions: ['old'] });
    const child = createEnvironmentInjector(
      [providePermissionScope({ roles: 'isolated' })], TestBed.inject(EnvironmentInjector),
    );
    try {
      const local = child.get(PermissionsService);
      await expect(parent.reload()).rejects.toMatchObject({ reason: 'load' });
      local.reset();
      local.setAccess({ permissions: [], roles: ['local'] });
      expect(parent.status()).toBe('error');
      expect(await parent.check({ role: 'old' })).toMatchObject({ reason: 'load' });
      await parent.reload();
      expect(local.access().roles).toEqual([]);
    } finally {
      child.destroy();
    }
  });

  it('tracks dependencies of earlier and later validators and drops skipped branches', async () => {
    const owner = signal(true);
    const active = signal(true);
    const service = setup({ roles: { OWNER: { kind: 'derived', when: () => owner() } } });
    const validate = vi.fn(async () => active());
    service.grant('edit', validate);
    const allowed = TestBed.runInInjectionContext(() => service.can({ all: ['edit', { role: 'OWNER' }] }));
    const settle = async () => {
      TestBed.tick();
      await TestBed.inject(ApplicationRef).whenStable();
      return allowed();
    };
    expect(await settle()).toBe(true);
    owner.set(false);
    expect(await settle()).toBe(false);
    owner.set(true);
    expect(await settle()).toBe(true);
    active.set(false);
    expect(await settle()).toBe(false);
    validate.mockClear();
    owner.set(false);
    expect(await settle()).toBe(false);
    expect(validate).not.toHaveBeenCalled();
  });

  it('converts errors from rule signals to invalid-rule and can recover', () => {
    const service = setup();
    const invalid = signal(true);
    const rule = computed<Rule>(() => {
      if (invalid()) throw new Error('unavailable');
      return 'read';
    });
    const state = TestBed.runInInjectionContext(() => service.decision(rule));
    expect(state()).toMatchObject({ status: 'error', reason: 'invalid-rule' });
    invalid.set(false);
    expect(state().status).toBe('denied');
  });

  it('distinguishes permissions from roles and evaluates nested, ordered rules', async () => {
    const service = setup();
    const rule: Rule = { all: [{ none: ['blocked'] }, { any: [{ role: 'ADMIN' }, 'delete'] }] };
    service.grant('ADMIN');
    expect(await service.check(rule)).toEqual({ status: 'denied', reason: 'missing', rule: { role: 'ADMIN' } });
    service.assignRole('ADMIN');
    expect((await service.check(rule)).status).toBe('allowed');
    service.revokeRole('ADMIN');
    service.grant('delete');
    expect((await service.check(rule)).status).toBe('allowed');
    service.grant('blocked');
    expect(await service.check(rule)).toEqual({ status: 'denied', reason: 'excluded', rule: 'blocked' });
  });

  it('removes grants only when the last source disappears', async () => {
    const service = setup({ roles: {
      A: { kind: 'assigned', grants: ['read', 'edit'] },
      B: { kind: 'assigned', grants: ['read'] },
      EDITOR: { kind: 'derived', when: { all: ['read', 'edit'] } },
    } });
    service.assignRole(['A', 'B']);
    service.grant('edit');
    service.revokeRole('A');
    expect((await service.check({ role: 'EDITOR' })).status).toBe('allowed');
    service.removeRole('B');
    expect((await service.check({ role: 'EDITOR' })).status).toBe('denied');
    expect((await service.check('edit')).status).toBe('allowed');
    expect(service.access()).toEqual({ roles: [], permissions: ['edit'] });
  });

  it('rejects invalid batches and role cycles without partial writes', () => {
    const service = setup({ roles: { X: { kind: 'derived', when: { role: 'Y' } } } });
    service.grant('original');
    expect(() => service.setAccess({ roles: ['X'], permissions: ['new'] })).toThrow();
    expect(() => service.defineRoles({ Y: { kind: 'derived', when: { not: { role: 'X' } } } })).toThrow();
    expect(() => service.grant(['new', ' '])).toThrow();
    expect(service.access().permissions).toEqual(['original']);
    expect(service.definitions()['Y']).toBeUndefined();
  });

  it('validates skipped branches and treats inherited object keys as ordinary names', async () => {
    const service = setup();
    service.grant('read');
    for (const invalid of ['', { none: [] }, { not: null }, { any: ['read', { unknown: 'ok' }] }]) {
      expect(await service.check(invalid as Rule)).toMatchObject({ status: 'error', reason: 'invalid-rule' });
    }
    expect((await service.check('constructor')).status).toBe('denied');
    expect((await service.check({ role: '__proto__' })).status).toBe('denied');
  });

  it('supports injection, first emission, short-circuiting and strict validation under negation', async () => {
    const flag = new InjectionToken('flag', { factory: () => true });
    const service = setup({ roles: { X: { kind: 'derived', when: async () => inject(flag) } } });
    const error = vi.fn(() => { throw new Error('offline'); });
    service.grant('read', () => of(inject(flag), false));
    service.grant('error', error);
    service.grant('empty', () => EMPTY);
    service.grant('invalid', () => 'yes' as unknown as boolean);
    expect((await service.check({ all: [{ role: 'X' }, { any: ['read', 'error'] }] })).status).toBe('allowed');
    expect(error).not.toHaveBeenCalled();
    for (const name of ['error', 'empty', 'invalid']) {
      expect(await service.check({ not: name })).toMatchObject({ status: 'error', reason: 'validation' });
    }
  });

  it('settles synchronous validators in one flush and keeps tracking what they read', async () => {
    const owner = signal(1);
    const active = new BehaviorSubject(true);
    const service = setup({ roles: { ACTIVE: { kind: 'derived', when: () => active } } });
    service.grant('edit', ({ resource }) => resource === owner());
    const resource = signal(1);
    const state = TestBed.runInInjectionContext(
      () => service.decision({ all: ['edit', { role: 'ACTIVE' }] }, { resource }));
    expect(state().status).toBe('loading');
    TestBed.tick();
    expect(state().status).toBe('allowed');
    resource.set(2);
    expect(state().status).toBe('loading');
    TestBed.tick();
    expect(state()).toEqual({ status: 'denied', reason: 'missing', rule: 'edit' });
    owner.set(2);
    TestBed.tick();
    expect(state().status).toBe('allowed');
    active.next(false);
    service.grant('unrelated');
    TestBed.tick();
    expect(state()).toEqual({ status: 'denied', reason: 'missing', rule: { role: 'ACTIVE' } });
  });

  it('returns to loading when a tracked Signal restarts an asynchronous validator', async () => {
    const id = signal(1);
    const answers: Subject<boolean>[] = [];
    const service = setup();
    service.grant('edit', () => {
      id();
      answers.push(new Subject());
      return answers.at(-1)!;
    });
    const state = TestBed.runInInjectionContext(() => service.decision('edit'));
    TestBed.tick();
    answers[0].next(true);
    await vi.waitFor(() => expect(state().status).toBe('allowed'));
    id.set(2);
    TestBed.tick();
    expect(state().status).toBe('loading');
    expect(answers).toHaveLength(2);
    answers[1].next(false);
    await vi.waitFor(() => expect(state().status).toBe('denied'));
  });

  it('awaits native promises when the global Promise is patched', async () => {
    const service = setup();
    service.grant('edit', async () => true);
    vi.stubGlobal('Promise', class extends Promise<unknown> {});
    try {
      const state = TestBed.runInInjectionContext(() => service.decision('edit'));
      TestBed.tick();
      expect(state().status).toBe('loading');
      await vi.waitFor(() => expect(state().status).toBe('allowed'));
      expect((await service.check('edit')).status).toBe('allowed');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps the same decision object when an unrelated grant changes', () => {
    const service = setup();
    const state = TestBed.runInInjectionContext(() => service.decision({ all: [{ role: 'ADMIN' }, 'edit'] }));
    const before = state();
    service.grant('unrelated');
    expect(state()).toBe(before);
    service.assignRole('ADMIN');
    expect(state()).toEqual({ status: 'denied', reason: 'missing', rule: 'edit' });
  });

  it('accepts timeouts beyond the platform timer limit', async () => {
    const service = setup({ timeoutMs: 2 ** 31 });
    service.grant('edit', () => new Promise<boolean>(resolve => setTimeout(() => resolve(true), 10)));
    expect((await service.check('edit')).status).toBe('allowed');
  });

  it('times out a validator and unsubscribes', async () => {
    const service = setup({ timeoutMs: 10 });
    const cleanup = vi.fn();
    service.grant('pending', () => new Observable<boolean>(() => cleanup));
    expect(await service.check({ none: ['pending'] })).toMatchObject({ status: 'error', reason: 'timeout' });
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it('deduplicates initial loading and ignores a late result after logout', async () => {
    const stream = new Subject<AccessSnapshot>();
    const loader = vi.fn(() => stream);
    const service = setup({ loader });
    const first = service.check('read');
    const second = service.check('read');
    await Promise.resolve();
    expect(loader).toHaveBeenCalledOnce();
    stream.next({ permissions: ['read'], roles: [] });
    expect((await first).status).toBe('allowed');
    expect((await second).status).toBe('allowed');
    const reload = service.reload();
    await Promise.resolve();
    service.reset();
    stream.next({ permissions: ['read'], roles: [] });
    await expect(reload).rejects.toMatchObject({ reason: 'cancelled' });
    expect((await service.check('read')).status).toBe('denied');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('fails closed until a successful retry', async () => {
    let fail = true;
    const service = setup({ loader: () => {
      if (fail) throw new Error('offline');
      return { roles: [], permissions: ['read'] };
    } });
    expect(await service.check({ not: 'blocked' })).toMatchObject({ status: 'error', reason: 'load' });
    expect(service.status()).toBe('error');
    // A view created after the failure starts with the error, not a loading state.
    expect(TestBed.runInInjectionContext(() => service.decision('read'))()).toMatchObject({ reason: 'load' });
    const rejection = await service.reload().catch(error => error);
    expect(rejection).toBeInstanceOf(Error);
    expect(rejection).toMatchObject({ status: 'error', reason: 'load', cause: new Error('offline') });
    fail = false;
    await service.reload();
    expect((await service.check('read')).status).toBe('allowed');
  });

  it('cancels a running check even if its producer never resolves', async () => {
    const service = setup();
    service.grant('read', () => NEVER);
    const decision = service.check('read');
    service.reset();
    expect(await decision).toEqual({ status: 'error', reason: 'cancelled' });
  });

  it('shares role changes while keeping direct grants separate in a child injector', async () => {
    const parent = setup();
    parent.grant('root');
    const child = createEnvironmentInjector(
      [providePermissionScope({ permissions: 'isolated' })], TestBed.inject(EnvironmentInjector),
    );
    try {
      const local = child.get(PermissionsService);
      local.grant('local');
      local.assignRole('team');
      expect(parent.access()).toEqual({ roles: ['team'], permissions: ['root'] });
      expect((await local.check('root')).status).toBe('denied');
      expect((await local.check('local')).status).toBe('allowed');
    } finally {
      child.destroy();
    }
  });

  it('updates reactive decisions after rule changes and prevents stale access during reload', async () => {
    const service = setup({ loader: () => ({ permissions: ['read'], roles: [] }) });
    const rule = signal<Rule>('read');
    const allowed = TestBed.runInInjectionContext(() => service.can(rule));
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();
    expect(allowed()).toBe(true);
    const reload = service.reload();
    expect(allowed()).toBe(false);
    await reload;
    rule.set('write');
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();
    expect(allowed()).toBe(false);
  });
});
