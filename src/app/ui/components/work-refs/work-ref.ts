import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { QitsExit } from '@qits/angular';
import {
  QITS_WORK_LINK,
  QitsWorkBriefs,
  qitsWorkDetailPath,
  type QitsWorkBrief,
} from '$core/work/work-briefs';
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

type PointerKind = 'mouse' | 'coarse';

/**
 * A work item's qualified id — `qits-1897` — and, once its brief is known, a reference to it with a
 * compact popover: the id as a link to the item's page, its status and when it last changed, then
 * its title.
 */
@Component({
  selector: 'qits-work-ref',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsBadge, QitsExit],
  host: {
    '(pointerdown)': 'onPointerDown($event)',
    '(pointercancel)': 'pressing = undefined',
    '(pointerenter)': 'onPointerEnter($event)',
    '(pointerleave)': 'onPointerLeave($event)',
    '(focusin)': 'onFocusIn()',
    '(focusout)': 'onFocusOut($event)',
    '(click)': 'onClick($event)',
    '(document:keydown.escape)': 'onEscape()',
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
  },
  template: `@if (shown(); as brief) {
      <span
        #trigger
        class="qits-work-ref"
        tabindex="0"
        [class.qits-work-ref-open]="open()"
        [attr.aria-describedby]="panelId"
        >{{ qualifiedId() }}</span
      ><span
        #panel
        class="qits-work-ref-panel"
        popover="manual"
        [class.qits-work-ref-panel-open]="open()"
      >
        <span [id]="panelId" role="tooltip" class="qits-work-ref-box">
          <span class="qits-work-ref-head">
            @if (exit(); as to) {
              <a class="qits-work-ref-link" [qitsExit]="to.exit" [exitParams]="to.params">{{
                qualifiedId()
              }}</a>
            } @else {
              <a class="qits-work-ref-link" [href]="href()">{{ qualifiedId() }}</a>
            }
            <qits-badge [label]="statusLabel()" [tone]="statusTone()" />
            <time
              class="qits-work-ref-time"
              [attr.datetime]="brief.updatedAt"
              [title]="brief.updatedAt"
              >{{ ago() }}</time
            >
          </span>
          <span class="qits-work-ref-title">{{ brief.title }}</span>
        </span>
      </span>
    } @else {
      <ng-container>{{ qualifiedId() }}</ng-container>
    }`,
  styles: `
    :host {
      display: inline;
    }
    .qits-work-ref {
      text-decoration: underline dotted;
      text-decoration-thickness: 1px;
      text-underline-offset: 2px;
      cursor: help;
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
    .qits-work-ref-time {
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
  /** The item's qualified id, e.g. `qits-1897`; also the text drawn. */
  readonly qualifiedId = input.required<string>();
  /** The brief, when the caller has it already: shown as given, and nothing is asked for. */
  readonly brief = input<QitsWorkBrief | undefined>(undefined);

  /** The panel's id, for the id's `aria-describedby`. */
  protected readonly panelId = `qits-work-ref-${nextPanelId++}`;

  private readonly briefs = inject(QitsWorkBriefs);
  private readonly linkFor = inject(QITS_WORK_LINK);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly doc = inject(DOCUMENT);
  private readonly trigger = viewChild<ElementRef<HTMLElement>>('trigger');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');

  private readonly hovered = signal(false);
  private readonly focused = signal(false);
  private readonly tapped = signal(false);
  private readonly dismissed = signal(false);
  private readonly now = signal(Date.now());
  /** The kind of the press in progress, from its `pointerdown` until its `click`. */
  protected pressing: PointerKind | undefined;

  /** The project the link names: as given, else the slug the qualified id spells. */
  private readonly linkProject = computed(
    () => this.project() || this.qualifiedId().replace(/-\d+$/, ''),
  );

  private readonly requested = computed(() => {
    if (this.brief()) return undefined;
    const project = this.project();
    return project ? this.briefs.request(project, this.qualifiedId()) : undefined;
  });

  /** The brief to show, or `undefined` for plain text. */
  protected readonly shown = computed<QitsWorkBrief | undefined>(() => {
    const given = this.brief();
    if (given) return given;
    const state = this.requested()?.();
    return state === 'pending' ? undefined : state;
  });

  protected readonly open = computed(
    () =>
      !!this.shown() && !this.dismissed() && (this.hovered() || this.focused() || this.tapped()),
  );

  private readonly link = computed(() => this.linkFor(this.linkProject(), this.qualifiedId()));
  protected readonly exit = computed(() => {
    const link = this.link();
    return 'exit' in link ? link : undefined;
  });
  protected readonly href = computed(() => {
    const link = this.link();
    return 'href' in link ? link.href : qitsWorkDetailPath(this.linkProject(), this.qualifiedId());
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
      if (!panel) return;
      if (!this.open()) {
        hidePopover(panel);
        return;
      }
      showPopover(panel);
      const place = () => this.place(panel);
      place();
      const view = this.doc.defaultView;
      view?.addEventListener('scroll', place, { capture: true, passive: true });
      view?.addEventListener('resize', place, { passive: true });
      onCleanup(() => {
        view?.removeEventListener('scroll', place, { capture: true });
        view?.removeEventListener('resize', place);
      });
    });
  }

  protected onPointerDown(event: PointerEvent): void {
    this.pressing = event.pointerType === 'mouse' ? 'mouse' : 'coarse';
  }

  protected onPointerEnter(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || !this.shown()) return;
    this.dismissed.set(false);
    this.reveal();
    this.hovered.set(true);
  }

  protected onPointerLeave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') this.hovered.set(false);
  }

  /** Focus opens for the keyboard; focus that a press gave is the press's business. */
  protected onFocusIn(): void {
    if (this.pressing || !this.shown()) return;
    this.dismissed.set(false);
    this.reveal();
    this.focused.set(true);
  }

  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (!next || !this.host.nativeElement.contains(next)) this.focused.set(false);
  }

  protected onClick(event: MouseEvent): void {
    const kind = this.pressing ?? (this.coarseDevice() ? 'coarse' : 'mouse');
    this.pressing = undefined;
    if (!this.shown()) return;
    const target = event.target as Node | null;
    if (target && this.panel()?.nativeElement.contains(target)) {
      event.stopPropagation();
      if ((target as Element).closest?.('a.qits-work-ref-link')) this.close();
      else event.preventDefault();
      return;
    }
    if (kind !== 'coarse') return;
    event.preventDefault();
    event.stopPropagation();
    if (this.open()) {
      this.close();
    } else {
      this.dismissed.set(false);
      this.reveal();
      this.tapped.set(true);
    }
  }

  protected onEscape(): void {
    if (!this.open()) return;
    this.tapped.set(false);
    this.dismissed.set(true);
  }

  protected onDocumentPointerDown(event: PointerEvent): void {
    if (!this.open()) return;
    const target = event.target as Node | null;
    if (target && this.host.nativeElement.contains(target)) return;
    this.close();
  }

  private close(): void {
    this.tapped.set(false);
    this.focused.set(false);
    this.hovered.set(false);
  }

  private reveal(): void {
    if (!this.open()) this.now.set(Date.now());
  }

  private coarseDevice(): boolean {
    return !!this.doc.defaultView?.matchMedia?.('(pointer: coarse)').matches;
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
