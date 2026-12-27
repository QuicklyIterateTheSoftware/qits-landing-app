import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { BUMP_EVENTS } from '$core/maintenance/bump-events';
import { type StandingEntry } from '$core/maintenance/maintenance.consumes';
import { BUMP_STANDING_READ } from '$core/maintenance/maintenance.operations';
import { SelectedProject } from '$core/projects/selected-project';
import { loadState } from '$core/resources/load-state';
import { Dropdown } from '$ui/components/dropdown/dropdown';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** The domain events after which bumps may have moved (`$core/maintenance/bump-events.ts`). */
export { BUMP_EVENTS } from '$core/maintenance/bump-events';

/** How long a burst of domain events waits before the bumps are read again. */
export { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';

/** How many of a bump's changes a row names before it says how many more there are. */
export const CHANGES_SHOWN = 3;

/** A chip's Tailwind classes, written out in full so Tailwind finds them. */
const CHIP = {
  running: 'bg-accent-soft text-accent',
  waiting: 'bg-warning-soft text-warning-strong',
  neutral: 'bg-surface-muted text-fg-soft',
} as const;

/**
 * How an owed bump stands, in a word (qits-4019): `HELD` is in flight — a release request carries
 * it; `BLOCKED` waits on other owed repositories; `READY` waits for room. `NEXT_RELEASE` is not
 * owed: only pact states moved, and the repository's next release request takes them along.
 */
export function bumpState(entry: StandingEntry): { label: string; tone: keyof typeof CHIP } {
  if (entry.reason === 'HELD') return { label: 'IN FLIGHT', tone: 'running' };
  if (entry.reason === 'NEXT_RELEASE') return { label: 'NEXT RELEASE', tone: 'neutral' };
  if (entry.reason === 'BLOCKED') return { label: 'WAITING', tone: 'waiting' };
  return { label: 'OWED', tone: 'neutral' };
}

/**
 * The top bar's bumps menu (a lighthouse): every version bump owed across the platform, as
 * qits-maintenance's standing has it (qits-4019) — each owed repository, what its bump moves, and
 * how it stands: in flight (a release request carries it), waiting on the owed repositories it
 * names, owed, or left to its next release (only pact states moved). The header counts the owed
 * ones. Always shown, because bumps are the platform's, not a project's.
 *
 * It read `listPendingBumps` until qits-4019, which lists only the bump rows of the retired CI
 * path: with every bump written by a release request's pre-run, that list was always empty, and the
 * menu said "No pending version bumps" while thirty were owed.
 *
 * The standing is read the first time the menu opens, never before, and again on an opening after
 * a failure, and after domain events that move bumps ({@link BUMP_EVENTS}), at most once a second:
 * its own `qitsResource` over `BUMP_STANDING_READ` (qits-2146; the menu is its one reader, mounted
 * in the shell for the app's lifetime). A failed read again keeps the list shown. The button and
 * the panel are `ui-dropdown`'s; the list scrolls inside the panel. Staleness (qits-1270): the
 * resource's `refreshOn`, `BUMP_EVENTS`, any of them (bumps are the platform's, so none is
 * narrowed) → the standing; nothing is read before the first opening.
 *
 * What it shows carries the data marks (qits-2141): the list its read (`qitsEntityList`), each row
 * its owed repository (`qitsEntity`, by `repository`), each value its field or the fields it is
 * derived from (`qitsField`); each change line its change, by the dependency's `name`.
 *
 * Each row's repository opens that component's release requests in the open project
 * (`open-menu-bump`, `projects/<slug>/components/<repository>/release-requests`), where the request
 * that carries a bump in flight is, closing the menu. With no project open, the rows are not links.
 */
@Component({
  selector: 'app-bumps-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dropdown, QitsEntity, QitsEntityList, QitsExit, QitsField, Spinner],
  host: { class: 'inline-flex' },
  template: `
    <ui-dropdown
      #menu
      label="Version bumps"
      panelLabel="Owed version bumps"
      panelId="bumps-menu"
      (opened)="opened()"
    >
      <svg
        dropdown-trigger
        viewBox="0 0 24 24"
        aria-hidden="true"
        class="size-5"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M9 22l1-11h4l1 11z" />
        <path d="M8 11h8" />
        <path d="M10 7h4v4h-4z" />
        <path d="M12 3v4" />
        <path d="M4 6l3 1.5M20 6l-3 1.5M4 11h2M20 11h-2" />
      </svg>
      <div dropdown-panel>
        <ui-spinner [state]="state()" class="min-h-16" [qitsEntityList]="bumps">
          @if (standing(); as answer) {
            @if ((answer.owed ?? 0) > 0) {
              <p
                class="m-0 border-b border-line-subtle px-3 py-2 text-xs text-fg-muted"
                [fieldOf]="answer"
                [qitsField]="{ derived: ['owed', 'held'] }"
              >
                {{ answer.owed }} owed, {{ answer.held ?? 0 }} in flight
              </p>
            }
          }
          <ul class="m-0 max-h-96 list-none overflow-y-auto p-0">
            @for (entry of entries(); track entry.repository) {
              <li
                class="flex flex-col gap-1 border-b border-line-subtle px-3 py-2 last:border-b-0"
                [qitsEntity]="entry"
                entityKey="repository"
              >
                <div class="flex items-baseline justify-between gap-2">
                  @if (slug()) {
                    <a
                      class="truncate text-sm font-semibold text-accent no-underline hover:underline"
                      [qitsExit]="opening.requests"
                      [exitParams]="{ slug: slug(), repo: entry.repository ?? '' }"
                      [title]="'The release requests of ' + (entry.repository ?? '')"
                      (click)="menu.close()"
                      [fieldOf]="entry"
                      qitsField="repository"
                      >{{ entry.repository }}</a
                    >
                  } @else {
                    <span
                      class="truncate text-sm font-semibold text-fg"
                      [fieldOf]="entry"
                      qitsField="repository"
                      >{{ entry.repository }}</span
                    >
                  }
                  <span
                    class="shrink-0 rounded px-1.5 text-[0.6875rem] leading-4 font-semibold"
                    [class]="chip(entry)"
                    [fieldOf]="entry"
                    [qitsField]="{ derived: ['reason'] }"
                    >{{ label(entry) }}</span
                  >
                </div>
                @if ((entry.blockedBy ?? []).length) {
                  <span
                    class="truncate text-[0.75rem] text-fg-soft"
                    [fieldOf]="entry"
                    [qitsField]="{ derived: ['blockedBy'] }"
                    >waits on {{ (entry.blockedBy ?? []).join(', ') }}</span
                  >
                }
                <ul class="m-0 list-none p-0">
                  @for (change of shown(entry); track $index) {
                    <li
                      class="truncate text-[0.8125rem] text-fg-soft"
                      [qitsEntity]="change"
                      entityKey="name"
                      [fieldOf]="change"
                      [qitsField]="{ derived: ['from', 'to'] }"
                    >
                      <span class="text-fg" [fieldOf]="change" qitsField="name">{{
                        change.name
                      }}</span>
                      {{ change.from }} → {{ change.to }}
                      <span
                        class="text-[0.6875rem] text-fg-muted"
                        [fieldOf]="change"
                        [qitsField]="{ derived: ['ecosystem'] }"
                        >{{ change.ecosystem?.toLowerCase() }}</span
                      >
                    </li>
                  }
                </ul>
                @if (more(entry)) {
                  <span
                    class="text-[0.6875rem] text-fg-muted"
                    [fieldOf]="entry"
                    [qitsField]="{ derived: ['changes'] }"
                    >+{{ more(entry) }} more</span
                  >
                }
              </li>
            }
          </ul>
          @if (state() === 'loaded' && entries().length === 0) {
            <p class="m-0 px-3 py-4 text-center text-sm text-fg-muted">No version bumps owed</p>
          }
        </ui-spinner>
      </div>
    </ui-dropdown>
  `,
})
export class BumpsMenu {
  private readonly selected = inject(SelectedProject);

  /** A component's release requests in the open project (qits-4019). */
  protected readonly opening = outcomes('open-menu-bump', {
    requests: exit('projects/:slug/components/:repo/release-requests'),
  });

  /** The open project's slug; `''` with no project open, when no row is a link. */
  protected readonly slug = computed(() => this.selected.slug() ?? '');

  /** Whether the menu has been opened: nothing is read before. */
  private readonly asked = signal(false);

  /**
   * The standing, from the first opening on (in the browser only: nobody opens it on the server);
   * read again after `BUMP_EVENTS`.
   */
  protected readonly bumps = qitsResource(
    BUMP_STANDING_READ,
    () => (this.asked() ? {} : undefined),
    { refreshOn: { names: BUMP_EVENTS } },
  );

  /** The standing read; undefined until read. */
  protected readonly standing = computed(() =>
    this.bumps.hasValue() ? this.bumps.value() : undefined,
  );

  /** Every owed repository, in the order the dispatcher would hand them out; none until read. */
  protected readonly entries = computed(
    (): readonly StandingEntry[] => this.standing()?.standing ?? [],
  );

  protected readonly state = computed((): LoadState => loadState(this.bumps));

  /**
   * Each time the panel opens: the first opening reads the bumps, one after a failure reads them
   * again.
   */
  protected opened(): void {
    if (!this.asked()) {
      this.asked.set(true);
      return;
    }
    if (this.bumps.status() === 'error') this.bumps.reload();
  }

  protected shown(entry: StandingEntry) {
    return (entry.changes ?? []).slice(0, CHANGES_SHOWN);
  }

  protected more(entry: StandingEntry): number {
    return Math.max(0, (entry.changes ?? []).length - CHANGES_SHOWN);
  }

  protected label(entry: StandingEntry): string {
    return bumpState(entry).label;
  }

  protected chip(entry: StandingEntry): string {
    return CHIP[bumpState(entry).tone];
  }
}
