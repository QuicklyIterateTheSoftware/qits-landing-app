import {
  afterRenderEffect,
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { QitsExit } from '@qits/angular';
import {
  QITS_WORK_LINK,
  QitsWorkBriefs,
  qitsWorkDetailPath,
  type QitsWorkBrief,
  type QitsWorkBriefState,
} from '$core/work/work-briefs';
import { projectOfItem } from '$core/work/work-ids';
import { QitsBadge, type QitsBadgeTone } from '$ui/components/badge/badge';

/** The shared entity status palette — neutral otherwise. */
const STATUS_TONES: Readonly<Record<string, QitsBadgeTone>> = {
  REPORTED: 'neutral',
  REFINED: 'highlight',
  READY_FOR_DEV: 'highlight',
  IMPLEMENTING: 'info',
  IMPLEMENTED: 'info',
  VERIFYING: 'info',
  VERIFIED: 'warning',
  DONE: 'success',
  DROPPED: 'neutral',
};

/** A work status's badge tone. */
export function qitsWorkStatusTone(status: string): QitsBadgeTone {
  return STATUS_TONES[status] ?? 'neutral';
}

/**
 * How long ago `instant` was, compactly: `just now`, `5m ago`, `3h ago`, `4d ago`, `2mo ago`,
 * `1y ago`. An instant in the future reads `just now`; one that does not parse, as given.
 */
export function qitsRelativeTime(instant: string, now: number = Date.now()): string {
  const then = Date.parse(instant);
  if (Number.isNaN(then)) return instant;
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

/** The space kept between the panel and the window's edges. */
const EDGE = 8;

let nextPanelId = 0;

/**
 * A work item's qualified id — `qits-1897` — with a compact InfoCard popover: the id as a link to
 * the item's page, its status and when it last changed, then its title.
 *
 * - Default (`lazy = false`, prose / markdown / commit subjects): asks `QitsWorkBriefs` eagerly and
 *   draws plain text until a brief is known, so unknown prose tokens (such as `utf-8`) stay text.
 * - Structured (`lazy = true`, structured UI surfaces): always draws the dotted-underline trigger
 *   immediately with zero initial HTTP requests, asking `QitsWorkBriefs` only when the popover
 *   first opens, showing `Loading…` while pending, and degrading cleanly to the clickable link if
 *   no brief is available.
 *
 * The panel mounts lazily while `open()` is true so closed references emit no hidden DOM or exit
 * outcomes.
 */
@Component({
  selector: 'qits-work-ref',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsBadge, QitsExit],
  host: {
    '(pointerdown)': 'onPointerDown()',
    '(pointercancel)': 'pressing = false',
    '(pointerenter)': 'onPointerEnter($event)',
    '(pointerleave)': 'onPointerLeave($event)',
    '(focusin)': 'onFocusIn()',
    '(focusout)': 'onFocusOut($event)',
    '(click)': 'onClick($event)',
    '(document:pointerup)': 'pressing = false',
    '(document:keydown.escape)': 'onEscape()',
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
  },
  template: `@if (interactive()) {
      <button
        #trigger
        type="button"
        class="qits-work-ref"
        data-qits-state="work-ref"
        [class.qits-work-ref-open]="open()"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="open() ? panelId : null"
        [attr.aria-describedby]="open() ? panelId : null"
        [textContent]="triggerText()"
      ></button>
      @if (open()) {
        <span #panel class="qits-work-ref-panel qits-work-ref-panel-open" popover="manual">
          <span [id]="panelId" role="tooltip" class="qits-work-ref-box">
            <span class="qits-work-ref-head">
              @if (exit(); as to) {
                <a
                  class="qits-work-ref-link"
                  [qitsExit]="to.exit"
                  [exitParams]="to.params"
                  [exitFragment]="fragment()"
                  >{{ qualifiedId() }}</a
                >
              } @else {
                <a class="qits-work-ref-link" [href]="href()">{{ qualifiedId() }}</a>
              }
              @if (shown(); as brief) {
                <qits-badge [label]="statusLabel()" [tone]="statusTone()" />
                <time
                  class="qits-work-ref-time"
                  [attr.datetime]="brief.updatedAt"
                  [title]="brief.updatedAt"
                  >{{ ago() }}</time
                >
              } @else if (loading()) {
                <span class="qits-work-ref-loading">Loading…</span>
              }
            </span>
            @if (shown(); as brief) {
              <span class="qits-work-ref-title">{{ brief.title }}</span>
            }
          </span>
        </span>
      }
    } @else {
      <ng-container>{{ triggerText() }}</ng-container>
    }`,
  styles: `
    :host {
      display: inline;
    }
    .qits-work-ref {
      display: inline;
      text-decoration: underline dotted;
      text-decoration-thickness: 1px;
      text-underline-offset: 2px;
      cursor: pointer;
      border: 0;
      background: transparent;
      padding: 0;
      margin: 0;
      font: inherit;
      color: inherit;
      letter-spacing: inherit;
      text-align: inherit;
      border-radius: 2px;
    }
    .qits-work-ref:focus-visible {
      outline: 2px solid var(--color-focus-ring);
      outline-offset: 1px;
    }
    .qits-work-ref-panel {
      display: none;
      position: fixed;
      inset: auto;
      top: 0;
      left: 0;
      z-index: 1000;
      margin: 0;
      border: 0;
      background: transparent;
      overflow: visible;
      color: inherit;
      /* The transparent strip between the id and the box: the pointer crosses it onto the panel. */
      padding: 4px 0 0;
      width: max-content;
      height: auto;
    }
    .qits-work-ref-panel.qits-work-ref-above {
      padding: 0 0 4px;
    }
    .qits-work-ref-panel-open {
      display: block;
    }
    .qits-work-ref-box {
      display: flex;
      flex-direction: column;
      gap: 4px;
      box-sizing: border-box;
      max-width: min(360px, calc(100vw - 16px));
      padding: 8px 10px;
      background: var(--color-surface);
      border: 1px solid var(--color-line);
      border-radius: 8px;
      box-shadow: 0 8px 24px var(--color-shadow);
      color: var(--color-fg);
      font-family: inherit;
      font-size: 13px;
      font-weight: 400;
      font-style: normal;
      line-height: 1.4;
      text-align: left;
      text-decoration: none;
      white-space: normal;
      cursor: auto;
    }
    .qits-work-ref-head {
      display: flex;
      align-items: center;
      gap: 8px;
      white-space: nowrap;
    }
    .qits-work-ref-link {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      color: var(--color-accent);
      text-decoration: none;
    }
    .qits-work-ref-link:hover,
    .qits-work-ref-link:focus-visible {
      text-decoration: underline;
    }
    .qits-work-ref-time,
    .qits-work-ref-loading {
      font-size: 12px;
      color: var(--color-fg-muted);
    }
    .qits-work-ref-title {
      display: block;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
  `,
})
export class QitsWorkRef {
  /** The item's project: a slug or an id, as the briefs door takes it — a slug for a link. */
  readonly project = input<string | undefined>(undefined);
  /** The item's qualified id, e.g. `qits-1897`; also the default trigger text. */
  readonly qualifiedId = input.required<string>();
  /** The brief, when the caller has it already: shown as given, and nothing is asked for. */
  readonly brief = input<QitsWorkBrief | undefined>(undefined);
  /**
   * Structured mode: render the dotted-underline trigger immediately with zero initial HTTP
   * requests, fetching the brief strictly on first open.
   */
  readonly lazy = input(false, { transform: booleanAttribute });
  /** Optional trigger text, e.g. `ticket/qits-123/part2` or `comments on qits-123`. */
  readonly label = input<string | undefined>(undefined);
  /** Optional URL fragment for the popover link, e.g. `comment-<id>`. */
  readonly fragment = input<string | undefined>(undefined);

  /** The panel's id, for the trigger's `aria-controls` and `aria-describedby`. */
  protected readonly panelId = `qits-work-ref-${nextPanelId++}`;

  private readonly briefs = inject(QitsWorkBriefs);
  private readonly linkFor = inject(QITS_WORK_LINK);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly doc = inject(DOCUMENT);
  private readonly trigger = viewChild<ElementRef<HTMLElement>>('trigger');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');

  private readonly hovered = signal(false);
  private readonly focused = signal(false);
  private readonly pinned = signal(false);
  private readonly dismissed = signal(false);
  private readonly now = signal(Date.now());
  /** Whether a press is in progress, from its `pointerdown` until its `pointerup` / `click`. */
  protected pressing = false;
  /** Suppresses `focusin` reopening while Escape returns focus to the trigger. */
  private returningFocus = false;

  /** The project slug inferred from the explicit input or from `qualifiedId`. */
  private readonly resolvedProject = computed(
    () => this.project() || projectOfItem(this.qualifiedId()),
  );

  /** Whether this reference has been opened at least once in `lazy` mode. */
  private readonly activated = linkedSignal({
    source: () => `${this.resolvedProject() ?? ''}\u0000${this.qualifiedId()}`,
    computation: () => false,
  });

  /** The text shown on the trigger (or plain text when not interactive). */
  protected readonly triggerText = computed(() => this.label() || this.qualifiedId());

  /** The project the link names: as given, else the slug the qualified id spells. */
  private readonly linkProject = computed(() => this.resolvedProject() ?? '');

  private readonly requested = computed(() => {
    if (this.brief()) return undefined;
    if (this.lazy() && !this.activated()) return undefined;
    const project = this.lazy() ? this.resolvedProject() : this.project();
    return project ? this.briefs.request(project, this.qualifiedId()) : undefined;
  });

  /** The brief read state: the brief, `'pending'` while fetching, or `undefined`. */
  protected readonly briefState = computed<QitsWorkBriefState>(() => {
    const given = this.brief();
    if (given) return given;
    return this.requested()?.();
  });

  /** The loaded brief to show, or `undefined` when pending / unavailable. */
  protected readonly shown = computed<QitsWorkBrief | undefined>(() => {
    const state = this.briefState();
    return state === 'pending' ? undefined : state;
  });

  /** Whether the brief is currently being fetched. */
  protected readonly loading = computed(() => this.briefState() === 'pending');

  /** Whether the trigger is rendered as an interactive button. */
  protected readonly interactive = computed(() => this.lazy() || !!this.shown());

  protected readonly open = computed(
    () =>
      this.interactive() &&
      !this.dismissed() &&
      (this.pinned() || this.hovered() || this.focused()),
  );

  private readonly link = computed(() => this.linkFor(this.linkProject(), this.qualifiedId()));
  protected readonly exit = computed(() => {
    const link = this.link();
    return 'exit' in link ? link : undefined;
  });
  protected readonly href = computed(() => {
    const link = this.link();
    const base = 'href' in link ? link.href : qitsWorkDetailPath(this.qualifiedId());
    const fragment = this.fragment();
    return fragment ? `${base}#${encodeURIComponent(fragment)}` : base;
  });
  protected readonly statusLabel = computed(() =>
    (this.shown()?.status ?? '').toLowerCase().replace(/_/g, ' '),
  );
  protected readonly statusTone = computed(() => qitsWorkStatusTone(this.shown()?.status ?? ''));
  protected readonly ago = computed(() =>
    qitsRelativeTime(this.shown()?.updatedAt ?? '', this.now()),
  );

  constructor() {
    afterRenderEffect((onCleanup) => {
      const panel = this.panel()?.nativeElement;
      if (!panel || !this.open()) return;
      showPopover(panel);
      const place = () => this.place(panel);
      place();
      const view = this.doc.defaultView;
      view?.addEventListener('scroll', place, { capture: true, passive: true });
      view?.addEventListener('resize', place, { passive: true });
      onCleanup(() => {
        view?.removeEventListener('scroll', place, { capture: true });
        view?.removeEventListener('resize', place);
        hidePopover(panel);
      });
    });
    afterRenderEffect(() => {
      const panel = this.panel()?.nativeElement;
      if (!panel || !this.open()) return;
      this.briefState();
      this.place(panel);
    });
  }

  protected onPointerDown(): void {
    this.pressing = true;
  }

  protected onPointerEnter(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || !this.interactive()) return;
    this.dismissed.set(false);
    this.reveal();
    this.hovered.set(true);
  }

  protected onPointerLeave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') this.hovered.set(false);
  }

  /** Focus opens for the keyboard; focus that a press or Escape return gave does not. */
  protected onFocusIn(): void {
    if (this.pressing || this.returningFocus || !this.interactive()) return;
    this.dismissed.set(false);
    this.reveal();
    this.focused.set(true);
  }

  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (!next || !this.host.nativeElement.contains(next)) this.focused.set(false);
  }

  protected onClick(event: MouseEvent): void {
    this.pressing = false;
    if (!this.interactive()) return;
    const target = event.target as Node | null;
    if (target && this.panel()?.nativeElement.contains(target)) {
      event.stopPropagation();
      if ((target as Element).closest?.('a.qits-work-ref-link')) this.close();
      else event.preventDefault();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (this.pinned()) {
      this.close();
    } else {
      this.dismissed.set(false);
      this.reveal();
      this.pinned.set(true);
    }
  }

  protected onEscape(): void {
    if (!this.open()) return;
    const active = this.doc.activeElement;
    const inPanel = !!(active && this.panel()?.nativeElement.contains(active));
    this.pinned.set(false);
    this.hovered.set(false);
    this.focused.set(false);
    this.dismissed.set(true);
    if (inPanel) {
      this.returningFocus = true;
      try {
        this.trigger()?.nativeElement.focus();
      } finally {
        this.returningFocus = false;
      }
    }
  }

  protected onDocumentPointerDown(event: PointerEvent): void {
    if (!this.open()) return;
    const target = event.target as Node | null;
    if (target && this.host.nativeElement.contains(target)) return;
    this.close();
  }

  private close(): void {
    this.pinned.set(false);
    this.focused.set(false);
    this.hovered.set(false);
  }

  private reveal(): void {
    if (!this.open()) this.now.set(Date.now());
    this.activated.set(true);
  }

  private place(panel: HTMLElement): void {
    const trigger = this.trigger()?.nativeElement;
    if (!trigger) return;
    const anchor = trigger.getBoundingClientRect();
    const root = this.doc.documentElement;
    const viewWidth = root.clientWidth || this.doc.defaultView?.innerWidth || 0;
    const viewHeight = root.clientHeight || this.doc.defaultView?.innerHeight || 0;
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const left = Math.max(EDGE, Math.min(anchor.left, viewWidth - width - EDGE));
    const above = anchor.bottom + height > viewHeight - EDGE && anchor.top - height >= EDGE;
    panel.classList.toggle('qits-work-ref-above', above);
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(above ? anchor.top - height : anchor.bottom)}px`;
  }
}

type PopoverElement = HTMLElement & { showPopover?: () => void; hidePopover?: () => void };

function showPopover(panel: PopoverElement): void {
  if (typeof panel.showPopover !== 'function' || panel.matches?.(':popover-open')) return;
  try {
    panel.showPopover();
  } catch {
    // Not connected, or the browser refuses: the fixed panel still shows.
  }
}

function hidePopover(panel: PopoverElement): void {
  if (typeof panel.hidePopover !== 'function') return;
  try {
    if (panel.matches(':popover-open')) panel.hidePopover();
  } catch {
    // Nothing to hide.
  }
}
