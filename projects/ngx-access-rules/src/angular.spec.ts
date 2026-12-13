import { Component, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, RedirectCommand, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  NgxCanDirective, NgxDisableUnlessDirective, NgxReadonlyUnlessDirective,
  PermissionsService, PermissionViewService, providePermissions, providePermissionScope, type AccessSnapshot, type Rule,
} from 'ngx-access-rules';
import { canActivateChildWith, canActivateWith, canMatchWith } from 'ngx-access-rules/router';
import { providePermissionsTesting } from 'ngx-access-rules/testing';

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
