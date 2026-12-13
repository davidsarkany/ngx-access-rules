import { Component, signal, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  allOf, anyOf, noneOf, role, NgxCanDirective, PermissionsService, providePermissions,
  type PermissionsConfig, type Rule,
} from 'ngx-access-rules';

function setup(config: PermissionsConfig = {}) {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), providePermissions(config)] });
  return TestBed.inject(PermissionsService);
}

describe('policy diagnostics', () => {
  it('explains a single pass with cached, skipped and interrupted branches', async () => {
    const service = setup();
    const validate = vi.fn(async () => true);
    service.grant('read', validate);
    service.grant('fail', () => { throw Error('offline'); });
    const trace = await service.explain(allOf('read', anyOf('read', 'fail'), noneOf('fail'), 'read'));
    expect(validate).toHaveBeenCalledOnce();
    expect(trace).toMatchObject({ status: 'error', reason: 'validation' });
    expect(trace.children.map(node => node.status)).toEqual(['allowed', 'allowed', 'error', 'skipped']);
    expect(trace.children[1].children[1].status).toBe('skipped');
    expect(trace.children[2].children[0].status).toBe('error');
  });

  it('expands a diamond once, rejects missing parents and cycles atomically', async () => {
    const service = setup({ roles: {
      base: { kind: 'assigned', grants: ['read'] },
      a: { kind: 'assigned', extends: ['base'] },
      b: { kind: 'assigned', extends: ['base'] },
      top: { kind: 'assigned', extends: ['a', 'b'] },
    } });
    service.assignRole('top');
    expect(() => service.removeRole('base')).toThrow();
    expect(() => service.defineRoles({ base: { kind: 'assigned', extends: ['top'] } })).toThrow();
    expect(service.effectiveRoles()).toEqual(['top', 'a', 'b', 'base']);
    expect(service.sourcesOf('read')).toEqual([{ type: 'role', name: 'base', grant: 'read' }]);
    expect((await service.check(allOf(role('base'), 'read'))).status).toBe('allowed');
    service.revokeRole('top');
    expect(service.effectivePermissions()).toEqual([]);
  });

  it('requires explicit wildcard activation', async () => {
    const service = setup();
    service.grant(['*', 'docs.*']);
    expect((await service.check('docs.read')).status).toBe('denied');
  });

  it('matches on segment boundaries with the requested name and resource', async () => {
    const service = setup({ wildcards: true });
    service.grant('docs.*', ({ name, resource }) => name === 'docs.folder.read' && resource === 1);
    const rule = allOf('docs.folder.read', noneOf('docs', 'docs2.read'));
    expect((await service.check(rule, { resource: 1 })).status).toBe('allowed');
    expect((await service.check(rule, { resource: 2 })).status).toBe('denied');
    expect(service.sourcesOf('docs.folder.read')[0]).toMatchObject({ conditional: true });
  });

  it('updates zoneless templates on resource change and disposes pending checks', async () => {
    @Component({ imports: [NgxCanDirective], template: `<p *ngxCan="'edit'; resource: id()">Edit</p>` })
    class Editor { id = signal(1); }
    const service = setup();
    const abort = vi.fn();
    service.grant('edit', ({ resource, signal }) => {
      if (resource === 1) return true;
      signal.addEventListener('abort', abort);
      return new Promise<boolean>(() => {});
    });
    const fixture = TestBed.createComponent(Editor);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Edit');
    fixture.componentInstance.id.set(2);
    TestBed.tick();
    expect(fixture.nativeElement.textContent).not.toContain('Edit');
    fixture.destroy();
    expect(abort).toHaveBeenCalledOnce();
  });

  it('matches a boolean oracle for generated nested policies (seed 421)', async () => {
    const service = setup();
    service.grant('yes');
    let seed = 421;
    const next = () => seed = (seed * 16807) % 2147483647;
    function generate(depth: number): [Rule, boolean] {
      if (!depth) return next() % 2 ? ['yes', true] : ['no', false];
      const [a, x] = generate(depth - 1);
      const [b, y] = generate(depth - 1);
      switch (next() % 4) {
        case 0: return [anyOf(a, b), x || y];
        case 1: return [allOf(a, b), x && y];
        case 2: return [noneOf(a, b), !x && !y];
        default: return [{ not: a }, !x];
      }
    }
    for (let i = 0; i < 128; i++) {
      const [rule, expected] = generate(4);
      expect((await service.explain(rule)).status).toBe(expected ? 'allowed' : 'denied');
    }
  });
});
