import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, viewChildren } from '@angular/core';
import { QitsExit, QitsTriggers, type ExitOutcome, type ExternalOutcome } from '@qits/angular';
import { Dropdown } from '$ui/components/dropdown/dropdown';
import type { ValueMarks } from '$ui/dom/value-marks';

/**
 * One step of the trail. A step before the current page leads to `exit` (a declared exit of the
 * layout that draws the trail, with its `params`); the current page, and a step without one, is
 * plain text.
 */
export interface Crumb {
  readonly label: string;
  readonly exit?: ExitOutcome;
  /** The exit's path params. */
  readonly params?: Readonly<Record<string, string | number>>;
  /** Where a label that is data comes from (qits-2141), set on the crumb's item as is. */
  readonly marks?: CrumbMarks;
}

/**
 * The data marks of a crumb whose label is data (qits-2141): the `data-qits-source`,
 * `data-qits-item`, `data-qits-field` and `data-qits-derived` attribute values its layout made of
 * the read, the record and the field the label shows. The trail only sets them.
 */
export type CrumbMarks = ValueMarks;

/**
 * One UI the trail's menu offers (qits-5015): a route of this app, opened through its declared exit,
 * or an application of its own at another address, left for through its declared external outcome.
 */
export type UiEntry =
  | {
      readonly kind: 'route';
      readonly key: string;
      readonly label: string;
      readonly exit: ExitOutcome;
    }
  | {
      readonly kind: 'external';
      readonly key: string;
      readonly label: string;
      /** Where it answers; `''` while that is not known (the server render), and then left out. */
      readonly href: string;
      readonly open: ExternalOutcome;
    };

/**
 * The breadcrumb trail: the brand (`home`, the bold link home), then one link per crumb, the last
 * one where the user is (not a link). With no crumbs the brand itself is where the user is: plain
 * text, not a link, and shown at every width.
 *
 * With `uis` (qits-5015) the brand names the UI the page is one of (`ui`, its key), and a button
 * beside it opens the menu of all of them, at every width while the brand shows. Below 768px, where
 * crumbs take the brand's place, the "…" menu lists the UIs below the path instead, so the heading
 * needs no room for a second button.
 *
 * It declares nothing (epic qits-2000): each crumb carries the exit its layout declares, bound to
 * `<a [qitsExit]>` (marked current only on its very page, `exitActiveExact`, so no ancestor reads as
 * the current page), and the last one is a plain text marked `aria-current` with `current`: `page`
 * (the default) when it is the page shown, `location` when it names where the page is, such as a
 * layer of the navigation the page is one of (qits-2570).
 *
 * ```html
 * <ui-breadcrumbs [crumbs]="crumbs" current="location" />
 * ```
 *
 * From 768px up (the layout's burger breakpoint) the whole trail shows: "qits › qits ›
 * qits-landing-app › UI Builder". Below that only the last crumb and its parent show, after a "…"
 * menu button and with no separator between the "…" and the parent ("… qits-landing-app › UI
 * Builder"). The breakpoint is CSS, so the server renders the same markup as the browser, and the
 * full trail stays in the DOM. With no crumbs there is no "…": the brand is the whole path.
 *
 * The "…" is a `ui-dropdown` whose panel hangs from its left edge and lists the whole path, one
 * row each, top-down: the brand, every crumb before the current page as a link, then the current
 * page, in full and wrapping, never truncated. Its label names the rows before the current page.
 * Following a link in the panel closes it; Escape or a click outside does too, as for any dropdown.
 * The "…" sits outside the trail's list, which clips, so nothing clips the panel.
 *
 * Below 768px, where the two crumbs do not fit, the parent goes whole, its separator with it (the
 * separator is then the parent's own, after its label): the list wraps within one line's height,
 * reversed with the current page first, so the parent drops to the hidden second line rather
 * than shrinking to a sliver, and the current page keeps the whole width ("… Refinement"). It
 * truncates only when it is wider than the trail by itself. From 768px up the crumbs before the
 * current page give way first, a thousand times faster than the current page.
 */
@Component({
  selector: 'ui-breadcrumbs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dropdown, NgTemplateOutlet, QitsExit, QitsTriggers],
  host: { class: 'flex min-w-0 items-center' },
  template: `
    <!-- The UIs, as both menus list them: the one the page is in is marked current. -->
    <ng-template #uiRows>
      <ul class="m-0 list-none py-1 pl-0 text-sm" aria-label="Applications">
        @for (entry of shownUis(); track entry.key) {
          <li>
            @if (entry.kind === 'route') {
              <a
                class="block px-3 py-1.5 text-fg-soft no-underline hover:bg-surface-muted hover:text-fg focus-visible:-outline-offset-2 aria-[current]:font-semibold aria-[current]:text-fg"
                [qitsExit]="entry.exit"
                [exitCurrent]="entry.key === ui() ? 'true' : null"
                (click)="closeMenus()"
                >{{ entry.label }}</a
              >
            } @else {
              <a
                class="block px-3 py-1.5 text-fg-soft no-underline hover:bg-surface-muted hover:text-fg focus-visible:-outline-offset-2"
                [attr.href]="entry.href"
                [qitsTriggers]="[entry.open]"
                (click)="leave($event, entry.href, entry.open)"
                >{{ entry.label }}</a
              >
            }
          </li>
        }
      </ul>
    </ng-template>
    <nav aria-label="Breadcrumb" class="flex min-w-0 items-center">
      @if (crumbs().length > 0) {
        <div class="flex shrink-0 md:hidden" data-crumbs-ellipsis>
          <ui-dropdown
            align="start"
            [label]="'Show the full path: ' + ancestors()"
            panelLabel="Full path"
          >
            <svg
              dropdown-trigger
              viewBox="0 0 24 24"
              aria-hidden="true"
              class="size-5"
              fill="currentColor"
            >
              <circle cx="5" cy="12" r="1.75" />
              <circle cx="12" cy="12" r="1.75" />
              <circle cx="19" cy="12" r="1.75" />
            </svg>
            <ol dropdown-panel class="m-0 list-none py-1 pl-0 text-sm">
              @for (row of path(); track $index; let last = $last) {
                <li
                  [attr.data-qits-source]="row.marks?.source"
                  [attr.data-qits-item]="row.marks?.item"
                  [attr.data-qits-field]="row.marks?.field"
                  [attr.data-qits-derived]="row.marks?.derived"
                >
                  @if (last || !row.exit) {
                    <span
                      class="block px-3 py-1.5 font-medium whitespace-normal break-words text-fg"
                      [attr.aria-current]="last ? current() : null"
                      >{{ row.label }}</span
                    >
                  } @else {
                    <a
                      class="block px-3 py-1.5 whitespace-normal break-words text-fg-soft no-underline hover:bg-surface-muted hover:text-fg focus-visible:-outline-offset-2"
                      [qitsExit]="row.exit"
                      [exitParams]="row.params"
                      [exitActiveExact]="true"
                      (click)="closeMenus()"
                      >{{ row.label }}</a
                    >
                  }
                </li>
              }
            </ol>
            @if (shownUis().length > 0) {
              <div dropdown-panel class="border-t border-line" data-ui-switch>
                <!-- A heading for the eye: the list below carries it as its name. -->
                <p class="m-0 px-3 pt-2 text-xs font-semibold text-fg-muted" aria-hidden="true">
                  Applications
                </p>
                <ng-container [ngTemplateOutlet]="uiRows" />
              </div>
            }
          </ui-dropdown>
        </div>
      }
      <!-- Below 768px the list runs reversed and wraps within one line's height, with the current
           page ordered first: the current page always takes the visible line, and the parent stays
           on it only when it fits whole, else it wraps out of sight. -->
      <ol
        class="m-0 flex min-w-0 list-none items-center overflow-hidden p-0 max-md:flex-row-reverse max-md:flex-wrap max-md:content-start max-md:justify-end"
        [class]="crumbs().length > 0 ? 'max-md:h-6' : 'max-md:h-8'"
      >
        <!-- The brand; alone, it is where the user is: text, shown at every width. -->
        <li
          class="min-w-0 items-center *:focus-visible:-outline-offset-2"
          [class]="crumbs().length > 0 ? 'hidden shrink-[1000] md:flex' : 'flex'"
        >
          @if (crumbs().length === 0) {
            <span class="truncate font-bold text-fg" [attr.aria-current]="current()">{{
              home().label
            }}</span>
          } @else if (home().exit; as exit) {
            <a
              class="truncate font-bold text-fg no-underline"
              [qitsExit]="exit"
              [exitParams]="home().params"
              [exitActiveExact]="true"
              >{{ home().label }}</a
            >
          } @else {
            <span class="truncate font-bold text-fg">{{ home().label }}</span>
          }
          @if (shownUis().length > 0) {
            <ui-dropdown
              class="shrink-0"
              align="start"
              label="Switch application"
              panelLabel="Applications"
              [triggerClass]="switchButton"
              data-ui-menu
            >
              <svg
                dropdown-trigger
                viewBox="0 0 24 24"
                aria-hidden="true"
                class="size-4"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
              <div dropdown-panel class="min-w-40">
                <ng-container [ngTemplateOutlet]="uiRows" />
              </div>
            </ui-dropdown>
          }
        </li>
        @for (crumb of crumbs(); track $index; let index = $index) {
          <!-- A crumb before the current page shrinks a thousand times faster than the current page,
               and its separators go with it (the li clips). -->
          <li
            class="min-w-0 items-center overflow-hidden"
            [class]="
              (index < crumbs().length - 2 ? 'hidden md:flex' : 'flex') +
              (index === crumbs().length - 1 ? ' max-md:-order-1' : ' shrink-[1000]')
            "
            [attr.data-qits-source]="crumb.marks?.source"
            [attr.data-qits-item]="crumb.marks?.item"
            [attr.data-qits-field]="crumb.marks?.field"
            [attr.data-qits-derived]="crumb.marks?.derived"
          >
            <!-- Below 768px nothing separates the "…" from the first crumb that shows. -->
            <span
              aria-hidden="true"
              class="shrink-0 px-2 text-fg-faint"
              [class]="index >= crumbs().length - 2 ? 'hidden md:inline' : ''"
              >›</span
            >
            <!-- Where the user is (the last crumb) is text, not a link. -->
            @if (index === crumbs().length - 1 || !crumb.exit) {
              <span
                class="min-w-0 truncate text-fg-soft aria-[current]:text-fg"
                [attr.aria-current]="index === crumbs().length - 1 ? current() : null"
                >{{ crumb.label }}</span
              >
            } @else {
              <a
                class="min-w-0 truncate text-fg-soft focus-visible:-outline-offset-2 no-underline hover:text-fg"
                [qitsExit]="crumb.exit"
                [exitParams]="crumb.params"
                [exitActiveExact]="true"
                >{{ crumb.label }}</a
              >
            }
            <!-- Below 768px the parent carries the separator before the current page, so it goes
                 with the parent when the parent gives way. Drawn as generated content, so the
                 trail's text still has one "›" between the parent and the current page. -->
            @if (index === crumbs().length - 2) {
              <span
                aria-hidden="true"
                class="shrink-0 px-2 text-fg-faint after:content-['›'] md:hidden"
              ></span>
            }
          </li>
        }
      </ol>
    </nav>
  `,
})
export class Breadcrumbs {
  readonly crumbs = input.required<readonly Crumb[]>();

  /** The trail's first item, ahead of the crumbs: the brand, linking home through its exit. */
  readonly home = input<Crumb>({ label: 'qits' });

  /**
   * The last crumb's (or the lone brand's) `aria-current`: `page` when it is the page shown,
   * `location` when it names where the page is (a layer of the navigation, qits-2570).
   */
  readonly current = input<'page' | 'location'>('page');

  /** The UIs the trail's menu offers; none, no menu. */
  readonly uis = input<readonly UiEntry[]>([]);

  /** The key of the UI the page is one of. */
  readonly ui = input('');

  /** The UIs with an address. */
  protected readonly shownUis = computed(() =>
    this.uis().filter((entry) => entry.kind === 'route' || entry.href),
  );

  protected readonly switchButton =
    'inline-flex h-8 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-fg-muted hover:bg-surface-muted hover:text-fg aria-expanded:bg-surface-muted aria-expanded:text-fg';

  /** The "…" menu and the UIs' menu, which a link in their panels closes as it navigates. */
  private readonly dropdowns = viewChildren(Dropdown);

  protected closeMenus(): void {
    for (const dropdown of this.dropdowns()) dropdown.close();
  }

  /** An external UI's plain click records its outcome and leaves; any other is the browser's. */
  protected leave(event: MouseEvent, href: string, open: ExternalOutcome): void {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    this.closeMenus();
    open.leave(href);
  }

  /** The whole path, as the "…" panel lists it: the brand, then every crumb. */
  protected readonly path = computed(() => [this.home(), ...this.crumbs()]);

  /** The labels of the panel's rows before the current page, as one trail ("Qits › Projects"). */
  protected readonly ancestors = computed(() =>
    this.path()
      .slice(0, -1)
      .map((crumb) => crumb.label)
      .join(' › '),
  );
}
