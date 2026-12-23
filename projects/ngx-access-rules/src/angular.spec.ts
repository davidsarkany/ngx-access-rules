import {
  Component, createEnvironmentInjector, EnvironmentInjector, inject, runInInjectionContext, signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, RedirectCommand, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { firstValueFrom, Subject, type Observable } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  NgxCanDirective, NgxDisableUnlessDirective, NgxReadonlyUnlessDirective,
  PermissionsService, PermissionViewService, providePermissions, providePermissionScope,
  type AccessSnapshot, type PermissionsConfig, type Rule,
} from 'ngx-access-rules';
import { canActivateChildWith, canActivateWith, canMatchWith, type ActivationContext, type GuardRule } from 'ngx-access-rules/router';
import { providePermissionsTesting } from 'ngx-access-rules/testing';
import { backgroundRefresh } from '../../../docs/examples/background-refresh/refresh';

const rule: Rule = { all: [{ none: ['blocked'] }, { any: [{ role: 'ADMIN' }, 'delete'] }] };

@Component({
  imports: [NgxCanDirective, NgxDisableUnlessDirective, NgxReadonlyUnlessDirective],
  template: `
    <span *ngxCan="condition(); else denied; loading loading; error error">allowed</span>
    <ng-template #denied>denied</ng-template>
    <ng-template #loading>loading</ng-template>
    <ng-template #error>error</ng-template>
    <button [ngxDisableUnless]="condition()" [disabled]="locked()"></button>
    <input [ngxReadonlyUnless]="condition()" readonly>
  `,
})
class View {
  readonly condition = signal<Rule>(rule);
  readonly locked = signal(false);
}

@Component({ template: 'fallback' })
class Fallback {}

describe('Angular integration', () => {
  it('clears local grants on logout even when the router reuses a route injector', async () => {
    @Component({ template: 'local' })
    class Local {
      readonly service = inject(PermissionsService);
    }
    TestBed.configureTestingModule({ providers: [
      providePermissions(),
      provideRouter([
        { path: 'local', component: Local, providers: [providePermissionScope({ permissions: 'isolated' })] },
        { path: 'home', component: Fallback },
      ]),
    ] });
    const root = TestBed.inject(PermissionsService);
    const harness = await RouterTestingHarness.create();
    root.setAccess({ roles: ['A'], permissions: [] });
    const first = await harness.navigateByUrl('/local', Local);
    first.service.grant('local-edit');
    await harness.navigateByUrl('/home', Fallback);
    root.reset();
    expect(first.service.access().permissions).toEqual([]);
    root.setAccess({ roles: ['B'], permissions: [] });
    const second = await harness.navigateByUrl('/local', Local);
    expect((await second.service.check('local-edit')).status).toBe('denied');
    expect(second.service.access().roles).toEqual(['B']);
  });

  it('keeps unsaved input in the same else template across unrelated state changes', async () => {
    @Component({
      imports: [NgxCanDirective],
      template: `<span *ngxCan="'edit'; else alternative"></span><ng-template #alternative><input></ng-template>`,
    })
    class Alternative {}
    const service = TestBed.configureTestingModule({ providers: [providePermissions()] }).inject(PermissionsService);
    const fixture = TestBed.createComponent(Alternative);
    await fixture.whenStable();
    const input = fixture.nativeElement.querySelector('input');
    input.value = 'draft';
    service.grant('print');
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('input')).toBe(input);
    expect(input.value).toBe('draft');
  });

  it('keeps drafts and enabled controls while a synchronous validator checks a new resource', async () => {
    @Component({
      imports: [NgxCanDirective, NgxDisableUnlessDirective],
      template: `
        <input class="view" *ngxCan="'edit'; resource: article()">
        @if (allowed()) { <input class="signal"> }
        <button [ngxDisableUnless]="'edit'" [ngxDisableUnlessResource]="article()"></button>
      `,
    })
    class Editor {
      readonly article = signal({ author: 1, title: 'a' });
      readonly allowed = inject(PermissionsService).can('edit', { resource: this.article });
    }
    const service = TestBed.configureTestingModule({ providers: [providePermissions()] }).inject(PermissionsService);
    service.grant('edit', ({ resource }) => (resource as { author: number }).author === 1);
    const fixture = TestBed.createComponent(Editor);
    await fixture.whenStable();
    const query = () => [...fixture.nativeElement.querySelectorAll('input')];
    const before = query();
    expect(before).toHaveLength(2);
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver(records => changes.push(...records));
    observer.observe(fixture.nativeElement, { subtree: true, childList: true, attributes: true });
    fixture.componentInstance.article.set({ author: 1, title: 'ab' });
    await fixture.whenStable();
    service.grant('unrelated');
    await fixture.whenStable();
    expect(query()).toEqual(before);
    expect(changes).toHaveLength(0);
    observer.disconnect();
    fixture.componentInstance.article.set({ author: 2, title: 'ab' });
    await fixture.whenStable();
    expect(query()).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('button').disabled).toBe(true);
  });

  it('exposes the current failure to a reused else template and the cause to the error template', async () => {
    @Component({
      imports: [NgxCanDirective],
      template: `
        <i *ngxCan="rule(); else denied; error failed"></i>
        <ng-template #denied let-failure><input>{{ failure.reason }}: {{ failure.rule }}</ng-template>
        <ng-template #failed let-failure>{{ failure.reason }}: {{ failure.cause.message }}</ng-template>
      `,
    })
    class Reasons { readonly rule = signal<Rule>({ all: [{ none: ['blocked'] }, 'edit'] }); }
    const service = TestBed.configureTestingModule({ providers: [providePermissions()] }).inject(PermissionsService);
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fixture = TestBed.createComponent(Reasons);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent.trim()).toBe('missing: edit');
    const input = fixture.nativeElement.querySelector('input');
    service.grant('blocked');
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent.trim()).toBe('excluded: blocked');
    expect(fixture.nativeElement.querySelector('input')).toBe(input);
    expect(report).not.toHaveBeenCalled();
    service.setPermissions(['edit'], () => { throw new Error('offline'); });
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent.trim()).toBe('validation: offline');
    // Views hide failures, so development builds report the cause.
    expect(report).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledWith(expect.stringContaining('ngxCan'), new Error('offline'));
    report.mockRestore();
  });

  it('rechecks a guard when a grant, reload or logout supersedes it', async () => {
    const answers: Subject<boolean>[] = [];
    const loads: Subject<AccessSnapshot>[] = [];
    const next = <T>(list: Subject<T>[]) => { list.push(new Subject<T>()); return list.at(-1)!; };
    const targets = { redirectTo: (failure: { status: string }) => failure.status === 'error' ? '/unavailable' : '/denied' };
    TestBed.configureTestingModule({ providers: [
      providePermissions({
        loader: () => next(loads),
        roles: { OWNER: { kind: 'derived', when: () => next(answers) } },
      }),
      provideRouter([
        { path: 'edit', component: View, canActivate: [canActivateWith({ all: ['edit', { role: 'OWNER' }] }, targets)] },
        { path: 'denied', component: Fallback },
        { path: 'unavailable', component: Fallback },
        { path: '', component: Fallback },
      ]),
    ] });
    const service = TestBed.inject(PermissionsService);
    const router = TestBed.inject(Router);
    const navigation = router.navigateByUrl('/edit');
    await vi.waitFor(() => expect(loads).toHaveLength(1));
    const reload = service.reload();
    await vi.waitFor(() => expect(loads).toHaveLength(2));
    loads[1].next({ permissions: ['edit'], roles: [] });
    await reload;
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    service.grant('unrelated');
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[0].next(false);
    answers[1].next(true);
    expect(await navigation).toBe(true);
    expect(router.url).toBe('/edit');

    await router.navigateByUrl('/');
    const interrupted = router.navigateByUrl('/edit');
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    service.reset();
    await interrupted;
    expect(router.url).toBe('/denied');
  });

  describe('guard freshness', () => {
    function navigate(rule: GuardRule<ActivationContext>, config?: PermissionsConfig) {
      TestBed.configureTestingModule({ providers: [
        providePermissions(config),
        provideRouter([
          { path: 'edit', component: View, canActivate: [canActivateWith(rule, {
            redirectTo: failure => failure.status === 'error' ? '/unavailable' : '/denied',
          })] },
          { path: 'denied', component: Fallback },
          { path: 'unavailable', component: Fallback },
        ]),
      ] });
      const router = TestBed.inject(Router);
      return { service: TestBed.inject(PermissionsService), open: async () => (await router.navigateByUrl('/edit'), router.url) };
    }
    // Administrators need one permission, everybody else needs two.
    const byRole = (): Rule => inject(PermissionsService).access().roles.includes('ADMIN')
      ? 'edit' : { all: ['edit', 'reviewed'] };

    it('rejects an allowed result when logout precedes its delivery', async () => {
      for (const validate of [() => true, undefined]) {
        TestBed.resetTestingModule();
        let logout = true;
        const { service, open } = navigate(() => {
          if (logout) queueMicrotask(() => service.reset());
          logout = false;
          return 'edit';
        });
        service.grant('edit', validate);
        expect(await open()).toBe('/denied');
      }
    });

    it('never accepts a stale result after the last recheck', async () => {
      const { service, open } = navigate(() => {
        queueMicrotask(() => service.grant('unrelated'));
        return 'edit';
      });
      service.grant('edit');
      expect(await open()).toBe('/unavailable');
    });

    it('chooses the rule for the new account when a reload interrupts or precedes the check', async () => {
      for (const interrupt of [true, false]) {
        TestBed.resetTestingModule();
        const response = new Subject<AccessSnapshot>();
        const validation = new Subject<boolean>();
        const { service, open } = navigate(byRole, { loader: () => response });
        service.setAccess({ permissions: ['edit'], roles: ['ADMIN'] });
        if (interrupt) service.grant('edit', () => validation);
        const reload = interrupt ? undefined : service.reload();
        const navigation = open();
        if (interrupt) await vi.waitFor(() => expect(validation.observed).toBe(true));
        const pending = reload ?? service.reload();
        await vi.waitFor(() => expect(response.observed).toBe(true));
        response.next({ permissions: ['edit'], roles: [] });
        await pending;
        expect(await navigation).toBe('/denied');
      }
    });

    it('checks again when a login replaces a failed load, but reports a current failure at once', async () => {
      const loader = vi.fn(async (): Promise<AccessSnapshot> => { throw new Error('offline'); });
      const { service, open } = navigate('edit', { loader });
      expect(await open()).toBe('/unavailable');
      expect(service.status()).toBe('error');
      expect(loader).toHaveBeenCalledOnce();
      await TestBed.inject(Router).navigateByUrl('/denied');
      const guard = runInInjectionContext(TestBed.inject(EnvironmentInjector),
        () => canActivateWith('edit')(null!, null!)) as Observable<unknown>;
      const answer = firstValueFrom(guard);
      service.setAccess({ permissions: ['edit'], roles: [] });
      expect(await answer).toBe(true);
    });

    it('does not run factories while another reload is pending', async () => {
      const responses: Subject<AccessSnapshot>[] = [];
      const seen: string[] = [];
      const { service, open } = navigate(() => {
        seen.push(inject(PermissionsService).status());
        return byRole();
      }, { loader: () => (responses.push(new Subject()), responses.at(-1)!) });
      const second = service.reload().then(() => service.reload());
      const navigation = open();
      await vi.waitFor(() => expect(responses).toHaveLength(1));
      responses[0].next({ permissions: ['edit'], roles: ['ADMIN'] });
      await vi.waitFor(() => expect(responses).toHaveLength(2));
      responses[1].next({ permissions: ['edit'], roles: [] });
      await second;
      expect(await navigation).toBe('/denied');
      expect(new Set(seen)).toEqual(new Set(['ready']));
    });

    it('treats a destroyed scope as a final cancellation without calling user code', async () => {
      TestBed.configureTestingModule({ providers: [providePermissions(), provideRouter([])] });
      for (const pending of [false, true]) {
        const scope = createEnvironmentInjector(
          [providePermissionScope({ permissions: 'isolated' })], TestBed.inject(EnvironmentInjector));
        const validation = new Subject<boolean>();
        const factory = vi.fn((): Rule => 'edit');
        const redirectTo = vi.fn(() => '/denied');
        scope.get(PermissionsService).grant('edit', pending ? () => validation : undefined);
        const guard = runInInjectionContext(scope,
          () => canActivateWith(factory, { redirectTo })(null!, null!)) as Observable<unknown>;
        const answer = firstValueFrom(guard);
        if (pending) await vi.waitFor(() => expect(validation.observed).toBe(true));
        scope.destroy();
        expect(await answer).toBe(false);
        expect(factory).toHaveBeenCalledOnce();
        expect(redirectTo).not.toHaveBeenCalled();
      }
    });

    it('runs factories and validators once, after the first load', async () => {
      const loader = vi.fn(async () => ({ permissions: ['edit'], roles: ['ADMIN'] }));
      const validate = vi.fn(async () => true);
      const factory = vi.fn((): Rule => ({ all: [byRole(), { role: 'ACTIVE' }] }));
      const { open } = navigate(factory, { loader, roles: { ACTIVE: { kind: 'derived', when: validate } } });
      expect(await open()).toBe('/edit');
      for (const callback of [loader, factory, validate]) expect(callback).toHaveBeenCalledOnce();
    });

    it('checks an exclusion-only rule against the empty session after logout', async () => {
      const validation = new Subject<boolean>();
      const { service, open } = navigate({ none: ['blocked'] });
      service.grant('blocked', () => validation);
      const navigation = open();
      await vi.waitFor(() => expect(validation.observed).toBe(true));
      service.reset();
      expect(await navigation).toBe('/edit');
    });
  });

  it('reports a failed shared load once for all affected views', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    TestBed.configureTestingModule({ providers: [providePermissions({ loader: () => { throw new Error('offline'); } })] });
    const fixture = TestBed.createComponent(View);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent.trim()).toBe('error');
    expect(report).toHaveBeenCalledOnce();
    report.mockRestore();
  });

  it('commits only the latest background refresh from the documented example', async () => {
    const service = TestBed.configureTestingModule({ providers: [providePermissions()] }).inject(PermissionsService);
    const responses: ((snapshot: AccessSnapshot) => void)[] = [];
    const session = backgroundRefresh(service, () => new Promise(resolve => responses.push(resolve)));
    const first = session.refresh();
    const second = session.refresh();
    responses[1]({ permissions: [], roles: ['CURRENT'] });
    await second;
    responses[0]({ permissions: ['revoked'], roles: [] });
    await first;
    expect(service.access()).toEqual({ permissions: [], roles: ['CURRENT'] });
    const late = session.refresh();
    session.cancel();
    service.reset();
    responses[2]({ permissions: ['revoked'], roles: [] });
    await late;
    expect(service.access()).toEqual({ permissions: [], roles: [] });
  });

  it('stops rechecking a guard whose validator always changes access', async () => {
    const service = TestBed.configureTestingModule({ providers: [
      providePermissions(),
      provideRouter([
        { path: 'edit', component: View, canActivate: [canActivateWith('edit', { redirectTo: '/unavailable' })] },
        { path: 'unavailable', component: Fallback },
      ]),
    ] }).inject(PermissionsService);
    const validate = vi.fn(async () => { service.grant('visited'); return true; });
    service.grant('edit', validate);
    await TestBed.inject(Router).navigateByUrl('/edit');
    expect(TestBed.inject(Router).url).toBe('/unavailable');
    expect(validate.mock.calls.length).toBeLessThan(20);
  });

  it('composes native readOnly and attr.disabled bindings with permission restrictions', async () => {
    @Component({
      imports: [NgxReadonlyUnlessDirective, NgxDisableUnlessDirective],
      template: `
        <input [ngxReadonlyUnless]="'edit'" [readOnly]="locked()">
        <button [ngxDisableUnless]="'edit'" [attr.disabled]="locked() ? '' : null"></button>
      `,
    })
    class Controls { readonly locked = signal(true); }
    const service = TestBed.configureTestingModule({ providers: [providePermissions()] }).inject(PermissionsService);
    const fixture = TestBed.createComponent(Controls);
    const assertLocked = async (expected: boolean) => {
      await fixture.whenStable();
      expect(fixture.nativeElement.querySelector('input').readOnly).toBe(expected);
      expect(fixture.nativeElement.querySelector('button').disabled).toBe(expected);
    };
    await assertLocked(true);
    fixture.componentInstance.locked.set(false);
    await assertLocked(true);
    fixture.componentInstance.locked.set(true);
    await assertLocked(true);
    service.grant('edit');
    await assertLocked(true);
    fixture.componentInstance.locked.set(false);
    await assertLocked(false);
    service.revoke('edit');
    await assertLocked(true);
    service.grant('edit');
    await assertLocked(false);
  });

  it('redirects a failed rule factory instead of matching the next route', async () => {
    const broken = () => { throw new Error('missing context'); };
    TestBed.configureTestingModule({ providers: [
      providePermissions(),
      provideRouter([
        { path: 'activate', component: View, canActivate: [canActivateWith(broken, { redirectTo: '/error' })] },
        { path: 'match', component: View, canMatch: [canMatchWith(broken, {
          redirectTo: failure => failure.reason === 'invalid-rule' ? '/error' : false,
        })] },
        { path: 'match', component: View },
        { path: 'error', component: Fallback },
      ]),
    ] });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/activate', Fallback);
    await harness.navigateByUrl('/match', Fallback);
    expect(TestBed.inject(Router).url).toBe('/error');
  });

  it('cancels the guard validator and suppresses redirects after superseded navigation', async () => {
    const redirectTo = vi.fn(() => '/home');
    const source = new Subject<boolean>();
    let validationSignal: AbortSignal | undefined;
    TestBed.configureTestingModule({ providers: [
      providePermissions(),
      provideRouter([
        { path: 'edit', component: View, canActivate: [canActivateWith('edit', { redirectTo })] },
        { path: 'home', component: Fallback },
      ]),
    ] });
    TestBed.inject(PermissionsService).grant('edit', ({ signal }) => {
      validationSignal = signal;
      return source;
    });
    const router = TestBed.inject(Router);
    const pending = router.navigateByUrl('/edit');
    await vi.waitFor(() => expect(source.observed).toBe(true));
    await router.navigateByUrl('/home');
    expect(await pending).toBe(false);
    expect(validationSignal?.aborted).toBe(true);
    expect(source.observed).toBe(false);
    source.next(false);
    await Promise.resolve();
    expect(redirectTo).not.toHaveBeenCalled();
  });

  it('preserves form state across unrelated grants when the rule remains allowed', async () => {
    @Component({
      imports: [NgxCanDirective],
      template: `<input *ngxCan="'edit'">`,
    })
    class Editor {}
    TestBed.configureTestingModule({ providers: [providePermissions()] });
    const service = TestBed.inject(PermissionsService);
    service.grant('edit');
    const fixture = TestBed.createComponent(Editor);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('input').value = 'unsaved draft';
    service.grant('print');
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('input').value).toBe('unsaved draft');
    service.setAccess({ permissions: ['edit'], roles: ['REFRESHED'] });
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('input').value).toBe('unsaved draft');
    service.revoke('edit');
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('input')).toBeNull();
  });

  it('shares one loader across a view and guard and updates after a role is revoked', async () => {
    const stream = new Subject<AccessSnapshot>();
    const loader = vi.fn(() => stream);
    TestBed.configureTestingModule({ providers: [
      providePermissions({ loader }),
      provideRouter([{ path: 'delete', component: View, canActivate: [canActivateWith(rule)] }]),
    ] });
    const fixture = TestBed.createComponent(View);
    fixture.detectChanges();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    expect(fixture.nativeElement.textContent.trim()).toBe('loading');
    expect(button.disabled).toBe(true);
    const navigation = TestBed.inject(Router).navigateByUrl('/delete');
    await vi.waitFor(() => expect(loader).toHaveBeenCalledOnce());
    stream.next({ permissions: [], roles: ['ADMIN'] });
    expect(await navigation).toBe(true);
    await fixture.whenStable();
    expect(loader).toHaveBeenCalledOnce();
    expect(fixture.nativeElement.textContent.trim()).toBe('allowed');
    expect(button.disabled).toBe(false);
    expect(fixture.nativeElement.querySelector('input').readOnly).toBe(true);
    fixture.componentInstance.locked.set(true);
    await fixture.whenStable();
    expect(button.disabled).toBe(true);
    TestBed.inject(PermissionsService).revokeRole('ADMIN');
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent.trim()).toBe('denied');
  });

  it('ignores a stale validator and renders the error template on validation failure', async () => {
    const service = TestBed.configureTestingModule({ providers: [providePermissions()] }).inject(PermissionsService);
    const late = new Subject<boolean>();
    service.grant('delete', () => late);
    const fixture = TestBed.createComponent(View);
    fixture.detectChanges();
    await vi.waitFor(() => expect(late.observed).toBe(true));
    fixture.componentInstance.condition.set('other');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(late.observed).toBe(false);
    late.next(true);
    expect(fixture.nativeElement.textContent.trim()).toBe('denied');
    service.grant('other', () => Promise.reject(new Error('offline')));
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent.trim()).toBe('error');
  });

  it('applies local strategies, runs cleanup and emits only changed final decisions', async () => {
    @Component({
      imports: [NgxCanDirective],
      template: `
        <ng-template [ngxCan]="'read'" [ngxCanOnDeny]="'custom'"
          (ngxAllowed)="allowed()" (ngxDenied)="denied()">content</ng-template>
      `,
    })
    class Host {
      readonly allowed = vi.fn();
      readonly denied = vi.fn();
    }
    const cleanup = vi.fn();
    TestBed.configureTestingModule({ providers: [providePermissions()] });
    TestBed.inject(PermissionViewService).configure({
      onDeny: 'show', strategies: { custom: () => cleanup },
    });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toBe('');
    expect(fixture.componentInstance.denied).toHaveBeenCalledOnce();
    const service = TestBed.inject(PermissionsService);
    service.grant('read');
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toBe('content');
    expect(cleanup).toHaveBeenCalledOnce();
    service.grant('unrelated');
    await fixture.whenStable();
    expect(fixture.componentInstance.allowed).toHaveBeenCalledOnce();
    service.revoke('read');
    await fixture.whenStable();
    service.grant('other');
    await fixture.whenStable();
    // Unrelated grants neither restart nor clean up a custom strategy.
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it('keeps any/all semantics independent from redirects and supports injection in redirect callbacks', async () => {
    TestBed.configureTestingModule({ providers: [
      providePermissionsTesting({ mode: 'evaluate', access: { permissions: ['delete'], roles: [] } }),
      provideRouter([
        { path: 'plain', component: View, canActivate: [canActivateWith(rule)] },
        { path: 'static', component: View, canActivate: [canActivateWith(rule, { redirectTo: '/fallback' })] },
        { path: 'dynamic', component: View, canActivate: [canActivateWith(rule, { redirectTo: () => '/fallback' })] },
        { path: 'group', canActivateChild: [
          canActivateChildWith(({ route }) => ({ all: ['delete', route.params['action']] }), {
            redirectTo: (failure, { state }) => new RedirectCommand(
              inject(Router).createUrlTree(['/fallback'], { queryParams: { from: state.url, reason: failure.reason } }),
            ),
          }),
        ], children: [{ path: ':action', component: View }] },
        { path: 'fallback', component: Fallback },
      ]),
    ] });
    const harness = await RouterTestingHarness.create();
    for (const url of ['/plain', '/static', '/dynamic']) await harness.navigateByUrl(url, View);
    await harness.navigateByUrl('/group/edit', Fallback);
    expect(TestBed.inject(Router).url).toBe('/fallback?from=%2Fgroup%2Fedit&reason=missing');
    TestBed.inject(PermissionsService).grant('blocked');
    await harness.navigateByUrl('/static', Fallback);
  });

  for (const mode of ['allow-all', 'deny-all'] as const) {
    it(`respects ${mode} in the service, directive and canMatch fallback`, async () => {
      TestBed.configureTestingModule({ providers: [
        providePermissionsTesting({ mode }),
        provideRouter([
          { path: 'page', canMatch: [canMatchWith(({ segments }) => segments[0].path)], component: View,
            providers: [providePermissionScope({ view: { onDeny: 'remove' } })] },
          { path: 'page', component: Fallback },
        ]),
      ] });
      const harness = await RouterTestingHarness.create();
      const allowed = mode === 'allow-all';
      if (!allowed) TestBed.inject(PermissionsService).grant(['page', 'delete']);
      expect((await TestBed.inject(PermissionsService).check(rule)).status).toBe(allowed ? 'allowed' : 'denied');
      await harness.navigateByUrl('/page');
      await harness.fixture.whenStable();
      expect(harness.routeNativeElement?.textContent?.trim()).toBe(allowed ? 'allowed' : 'fallback');
    });
  }
});
