import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { exit, outcomes, QitsExit } from '@qits/angular';
import type { BundleLookup } from '$core/contracts/contracts-view';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import type { ValueMarks } from '$ui/dom/value-marks';

/**
 * The frame of a repository's contracts and entities pages (qits-1994): the page's heading, the
 * repository, the bundle's site and version (no link into a docs reader: the docs reader hands
 * contracts sites back to this page, qits-2337), the Contracts
 * and Entities tabs (declared exits, `switch-contracts-section`, epic qits-2000: each marked
 * current by `[qitsExit]` on its list and the pages below it), and why there is nothing to show when the repository has no readable bundle
 * (`lookup`). The page's own content is projected and drawn only once the bundle is found.
 *
 * Because `<ng-content />` is conditional, a `@let` in the projected content is read only in that
 * content's own view, never from a block nested inside it (qits-2504): a nested read keeps the
 * `@let` as a node, and Angular's hydration serializer throws NG0502 on the server for such a node
 * in projected content that was never inserted (the bundle still loading). Read it through a
 * `computed` on the page instead.
 */
@Component({
  selector: 'app-contracts-frame',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageLayoutComponent, QitsExit, Spinner],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-6xl px-6 pt-8 pb-12">
      <app-page-layout>
        <div slot="header" class="flex flex-col gap-1">
          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1
              class="m-0 text-3xl leading-[1.1] font-bold break-all"
              [attr.data-qits-source]="headingMarks()?.source"
              [attr.data-qits-item]="headingMarks()?.item"
              [attr.data-qits-field]="headingMarks()?.field"
              [attr.data-qits-derived]="headingMarks()?.derived"
            >
              {{ heading() }}
            </h1>
            <span class="repo font-mono text-fg-soft">{{ repo() }}</span>
          </div>
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <nav aria-label="Bundle" class="flex gap-1">
              @for (section of sections; track section.id) {
                <a
                  class="section rounded bg-surface-muted px-2 py-0.5 text-xs font-semibold text-fg-soft not-aria-[current=page]:hover:bg-surface-active aria-[current=page]:bg-surface-inverse aria-[current=page]:text-fg-on-inverse"
                  [qitsExit]="section.exit"
                  [exitParams]="{ slug: slug(), repo: repo() }"
                  >{{ section.label }}</a
                >
              }
            </nav>
            @if (site(); as s) {
              <span
                class="site font-mono text-xs text-fg-soft"
                data-qits-source="qits-artifacts-goservice#listDocsVersions"
                data-qits-derived="versions"
                >{{ s.site }} {{ s.version }}</span
              >
            }
          </div>
        </div>
        <ui-spinner [state]="state()" class="min-h-32">
          @let l = lookup();
          @switch (l.status) {
            @case ('none') {
              <p class="none m-0 text-sm text-fg-soft">
                No contracts bundle is published for {{ repo() }}.
              </p>
            }
            @case ('unreadable') {
              @if (l.status === 'unreadable') {
                <p class="unreadable m-0 text-sm text-danger">
                  Could not read {{ l.sites.join(', ') }}, so whether {{ repo() }} publishes a
                  contracts bundle is not known.
                </p>
              }
            }
            @case ('loaded') {
              <ng-content />
            }
          }
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class ContractsFrame {
  readonly heading = input.required<string>();
  /**
   * The heading's data marks, when it shows data (a state's name, an entity's class; qits-2146),
   * set on the `<h1>` as is. None (the default) means the heading is design copy.
   */
  readonly headingMarks = input<ValueMarks | undefined>(undefined);
  readonly slug = input.required<string>();
  readonly repo = input.required<string>();
  readonly lookup = input.required<BundleLookup>();

  protected readonly site = computed(() => {
    const l = this.lookup();
    return l.status === 'loaded' ? l.site : null;
  });

  protected readonly state = computed((): LoadState => {
    const status = this.lookup().status;
    return status === 'loading' ? 'loading' : status === 'error' ? 'error' : 'loaded';
  });

  protected readonly switching = outcomes('switch-contracts-section', {
    contracts: exit('projects/:slug/components/:repo/contracts'),
    entities: exit('projects/:slug/components/:repo/entities'),
  });

  /** The bundle's two lists, one exit each. */
  protected readonly sections = [
    { id: 'contracts', label: 'Contracts', exit: this.switching.contracts },
    { id: 'entities', label: 'Entities', exit: this.switching.entities },
  ];
}
