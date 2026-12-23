import {
  AfterViewChecked, booleanAttribute, computed, DestroyRef, Directive, effect, ElementRef, inject, input, output,
  Renderer2, Signal, signal, TemplateRef, untracked, ViewContainerRef,
} from '@angular/core';
import { ɵreportError } from './diagnostics';
import { PermissionsService } from './permissions.service';
import { PermissionViewService } from './providers';
import type { AccessError, Allowed, DecisionState, Denial, FailureContext, Resource, Rule, ViewStrategy } from './types';

/** Backed by a Signal, so a reused view shows the current failure without being recreated. */
class DecisionContext {
  readonly decision = signal<DecisionState | undefined>(undefined);
  get $implicit() { return this.decision(); }
}

@Directive({ selector: '[ngxCan]' })
export class NgxCanDirective {
  readonly ngxCan = input.required<Rule>();
  readonly ngxCanResource = input<Resource>();
  readonly ngxCanThen = input<TemplateRef<unknown> | null>();
  readonly ngxCanElse = input<TemplateRef<FailureContext<Denial>> | null>();
  readonly ngxCanLoading = input<TemplateRef<unknown> | null>();
  readonly ngxCanError = input<TemplateRef<FailureContext<AccessError>> | null>();
  readonly ngxCanOnAllow = input<ViewStrategy>();
  readonly ngxCanOnDeny = input<ViewStrategy>();
  readonly ngxAllowed = output<Allowed>();
  readonly ngxDenied = output<Denial>();

  private readonly container = inject(ViewContainerRef);
  private readonly template = inject(TemplateRef<unknown>);
  private readonly config = inject(PermissionViewService).config;
  private readonly state = inject(PermissionsService).decision(this.ngxCan, { resource: this.ngxCanResource });
  private previous?: 'allowed' | 'denied';
  private rendered?: TemplateRef<unknown> | null;
  private readonly context = new DecisionContext();

  private render(template?: TemplateRef<unknown> | null): void {
    if (template && template === this.rendered) return;
    this.container.clear();
    this.rendered = template;
    if (template) this.container.createEmbeddedView(template, this.context);
  }

  constructor() {
    effect(onCleanup => {
      const decision = this.state();
      const status = decision.status;
      this.context.decision.set(decision);
      ɵreportError(decision, 'ngxCan');
      if (status === 'loading' || status === 'error') {
        const fallback = status === 'loading' ? this.ngxCanLoading() : this.ngxCanError();
        untracked(() => this.render(fallback));
        return;
      }

      const allowed = status === 'allowed';
      const config = this.config();
      const local = allowed ? this.ngxCanOnAllow() : this.ngxCanOnDeny();
      const block = allowed ? this.ngxCanThen() : this.ngxCanElse();
      const strategy = local ?? (block ? undefined : allowed ? config.onAllow : config.onDeny);
      untracked(() => {
        if (this.previous !== status) {
          this.previous = status;
          if (decision.status === 'allowed') this.ngxAllowed.emit(decision);
          else this.ngxDenied.emit(decision);
        }
        if (strategy === undefined) {
          this.render(block ?? (allowed ? this.template : undefined));
        } else if (strategy === 'show') {
          this.render(this.template);
        } else {
          this.render();
          if (strategy === 'remove') return;
          const handler = typeof strategy === 'function' ? strategy
            : config.strategies && Object.hasOwn(config.strategies, strategy) ? config.strategies[strategy] : undefined;
          const cleanup = handler?.({ decision, template: this.template, container: this.container });
          if (cleanup) onCleanup(cleanup);
        }
      });
    });
  }
}

function reportedCan(consumer: string, rule: Signal<Rule>, resource: Signal<Resource | undefined>): Signal<boolean> {
  const state = inject(PermissionsService).decision(rule, { resource });
  effect(() => ɵreportError(state(), consumer));
  return computed(() => state().status === 'allowed');
}

// Attribute bindings bypass directive inputs. Release only attributes we still own,
// even if Angular wrote the same value again while the control was locked.
function nativeRestriction(attribute: 'disabled' | 'readonly', locked: () => boolean) {
  const element: HTMLElement = inject(ElementRef).nativeElement;
  const renderer = inject(Renderer2);
  let owned = false;
  const observer = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(() => {
    owned = false;
    sync();
  });
  function sync() {
    if (observer?.takeRecords().length) owned = false;
    if (locked()) {
      if (!element.hasAttribute(attribute)) {
        renderer.setAttribute(element, attribute, '');
        owned = true;
      }
      observer?.observe(element, { attributeFilter: [attribute] });
      observer?.takeRecords();
    } else {
      observer?.disconnect();
      if (owned) renderer.removeAttribute(element, attribute);
      owned = false;
    }
  }
  inject(DestroyRef).onDestroy(() => observer?.disconnect());
  effect(sync);
  return sync;
}

@Directive({ selector: '[ngxDisableUnless]' })
export class NgxDisableUnlessDirective implements AfterViewChecked {
  readonly ngxDisableUnless = input.required<Rule>();
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly ngxDisableUnlessResource = input<Resource>();
  protected readonly allowed = reportedCan('ngxDisableUnless', this.ngxDisableUnless, this.ngxDisableUnlessResource);
  private readonly sync = nativeRestriction('disabled', () => this.disabled() || !this.allowed());
  ngAfterViewChecked(): void { this.sync(); }
}

@Directive({ selector: '[ngxReadonlyUnless]' })
export class NgxReadonlyUnlessDirective implements AfterViewChecked {
  readonly ngxReadonlyUnless = input.required<Rule>();
  readonly readonly = input(false, { transform: booleanAttribute });
  readonly readOnly = input(false, { transform: booleanAttribute });
  readonly ngxReadonlyUnlessResource = input<Resource>();
  protected readonly allowed = reportedCan('ngxReadonlyUnless', this.ngxReadonlyUnless, this.ngxReadonlyUnlessResource);
  private readonly sync = nativeRestriction('readonly', () => this.readonly() || this.readOnly() || !this.allowed());
  ngAfterViewChecked(): void { this.sync(); }
}
