import { Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { marked } from 'marked';
import sdk from '@stackblitz/sdk';

interface Guide { path: string; title: string; body: string }

@Component({
  selector: 'app-guides',
  imports: [RouterLink],
  template: `
    <div class="guides">
      <aside (keydown.escape)="expanded.set(false); query.set(''); browse.focus()">
        <button class="browse outline" #browse [attr.aria-expanded]="expanded() || !!query()" aria-controls="guides"
          (click)="toggleGuides()">{{ expanded() || query() ? 'Close guides' : 'Browse guides' }}</button>
        <label>Search documentation
          <input type="search" [value]="query()" (input)="query.set($any($event.target).value)">
        </label>
        <div id="guides" [class.open]="expanded() || query()">
        @for (guide of matches(); track guide.path) {
          <a [routerLink]="['/docs', key(guide)]" (click)="expanded.set(false); query.set(''); message.set('')" [attr.aria-current]="current() === guide ? 'page' : null">
            {{ key(guide) === 'MIGRATION' ? 'Migration' : guide.title }}
          </a>
        } @empty { <p>{{ error() || (guides().length ? 'No matching guides. Try another term.' : 'Loading guides…') }}</p> }
        <button class="try" [disabled]="!files()" (click)="openExample()">Open in StackBlitz</button>
        </div>
      </aside>
      <section>
        @if (current(); as guide) {
          <nav aria-label="Guide actions">
            <a [href]="guide.path">Markdown</a>
            <button class="plain" (click)="copy(guide.body)">Copy guide</button>
          </nav>
          <div class="feedback" role="status">{{ message() }}</div>
          <article (click)="follow($event)">
            @for (block of blocks(); track $index) {
              @if (block.code !== undefined) {
                <div class="snippet">
                  <button class="copy-code" (click)="copy(block.code)">Copy code</button>
                  <pre tabindex="0"><code>{{ block.code }}</code></pre>
                </div>
              } @else {
                <div [innerHTML]="block.html"></div>
              }
            }
          </article>
        } @else { <p>{{ error() || (guides().length ? 'Guide not found.' : 'Loading documentation…') }}</p> }
      </section>
    </div>
  `,
})
export class Guides {
  private readonly router = inject(Router);
  readonly slug = input.required<string>();
  readonly guides = signal<Guide[]>([]);
  readonly query = signal('');
  readonly expanded = signal(false);
  toggleGuides() {
    this.expanded.set(!this.expanded() && !this.query());
    this.query.set('');
  }
  readonly error = signal('');
  readonly files = signal<Record<string, string> | undefined>(undefined);
  readonly message = signal('');
  private feedbackTimer?: ReturnType<typeof setTimeout>;
  readonly current = computed(() => this.guides().find(g => this.key(g) === this.slug()));
  readonly matches = computed(() => this.guides().filter(g => g.body.toLowerCase().includes(this.query().trim().toLowerCase())));
  readonly blocks = computed(() => marked.lexer(this.current()?.body ?? '')
    .map(token => token.type === 'code' ? { code: token.text } : { html: marked.parser([token]) }));

  constructor() {
    fetch('guide-index.json').then(r => r.json()).then(data => this.guides.set(data))
      .catch(() => this.error.set('Documentation unavailable. Refresh to retry.'));
    fetch('stackblitz.json').then(r => r.json()).then(data => this.files.set(data))
      .catch(() => this.message.set('StackBlitz example unavailable.'));
  }
  key(guide: Guide) { return guide.path.replace(/\.md$/, '').replaceAll('/', '-'); }
  follow(event: MouseEvent) {
    const target = event.target as HTMLElement;
    const href = target.closest('a')?.getAttribute('href');
    if (!href || !this.current()) return;
    const base = new URL(this.current()!.path, document.baseURI);
    const url = new URL(href, base);
    const match = this.guides().find(g => new URL(g.path, document.baseURI).href === url.href);
    if (match) {
      event.preventDefault();
      void this.router.navigate(['/docs', this.key(match)]).then(() => window.scrollTo(0, 0));
    }
  }
  async copy(text: string) {
    clearTimeout(this.feedbackTimer);
    try { await navigator.clipboard.writeText(text); this.message.set('Copied.'); }
    catch { this.message.set('Select the text to copy it.'); }
    this.feedbackTimer = setTimeout(() => this.message.set(''), 2500);
  }
  openExample() {
    sdk.openProject({ title: 'Angular permission playground', template: 'node', files: this.files()! },
      { openFile: 'src/main.ts', startScript: 'start' });
  }
}
