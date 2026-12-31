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
import { exit, outcomes, QitsExit } from '@qits/angular';
import {
  isReleasedState,
  requestStateLabel,
  requestTone,
} from '$core/projects/release-request-states';
import { participantsOf, requestItems, type ReleaseTone } from '$core/projects/release-requests';
import { SelectedProject } from '$core/projects/selected-project';
import type { RefLink } from '$core/refs/ref-kinds';
import { plainText } from '$core/release/ansi';
import { placementNow } from '$core/release/release-steps';
import { attentionOf, releaseLifecycle } from '$core/release-requests/release-lifecycle';
import { awaitingApproval } from '$core/release-requests/release-request-model';
import {
  ReleaseRequestPreviews,
  type ReleaseRequestPreview,
} from '$core/release-requests/release-request-previews';
import { QitsBadge, type QitsBadgeTone } from '$ui/components/badge/badge';
import { qitsRelativeTime } from './work-ref';

/** The space kept between the panel and the window's edges. */
const EDGE = 8;

/** Maximum carried items listed in the compact popover footer. */
const MAX_ITEMS = 3;

let nextPanelId = 0;

const TONE_MAP: Readonly<Record<ReleaseTone, QitsBadgeTone>> = {
  ok: 'success',
  waiting: 'warning',
  failed: 'danger',
  neutral: 'neutral',
};

function badgeTone(tone: ReleaseTone): QitsBadgeTone {
  return TONE_MAP[tone];
}

function approvalBadgeOf(
  request: ReleaseRequestPreview,
): { readonly label: string; readonly tone: QitsBadgeTone } | null {
  if (awaitingApproval(request)) return { label: 'awaiting approval', tone: 'warning' };
  if (request.approvalRequired && request.approvalState === 'APPROVED') {
    return { label: 'approved', tone: 'success' };
  }
  if (request.approvalRequired && request.approvalState === 'DECLINED') {
    return { label: 'declined', tone: 'danger' };
  }
  return null;
}

function summaryLineOf(request: ReleaseRequestPreview): string | null {
  const now = placementNow(request.placement);
  if (isReleasedState(request.state) && request.version) {
    const base = `Released ${request.version}`;
    if (request.state === 'RELEASED' && now?.label) return `${base} · ${now.label}`;
    return base;
  }
  if (now) {
    const detail = plainText(now.detail).trim();
    return detail ? `${now.label} — ${detail}` : now.label;
  }
  const firstAttention = attentionOf(request)[0];
  if (firstAttention) {
    const step = releaseLifecycle(request)
      .flatMap((stage) => stage.steps)
      .find((candidate) => candidate.key === firstAttention.key);
    if (step) {
      const status =
        step.kind === 'approval' && step.asks ? 'awaiting approval' : step.word || step.state;
      return `${step.label} — ${status}`;
    }
    return firstAttention.label;
  }
  const detail = plainText(request.detail).trim();
  return detail || null;
}

function itemsSummaryOf(request: ReleaseRequestPreview): string | null {
  const items = requestItems(request).map((item) => item.text);
  if (!items.length) return null;
  if (items.length <= MAX_ITEMS) return items.join(', ');
  return `${items.slice(0, MAX_ITEMS).join(', ')} +${items.length - MAX_ITEMS} more`;
}

function participantsSummaryOf(request: ReleaseRequestPreview): string | null {
  const names = participantsOf(request).map((participant) => participant.name);
  return names.length ? names.join(', ') : null;
}

/**
 * An interactive Release Request logical ID reference (`qlaka-rr-32`, `csa-rr-1`, …) with an
 * on-demand InfoCard popover (qits-6104):
 *
 * - Opens on mouse hover, click/tap, and keyboard focus — clicking the trigger never navigates
 *   immediately and stops propagation so enclosing clickable rows stay undisturbed.
 * - Mounts its top-layer `popover="manual"` panel lazily (`@if (open())`) so hidden panels never
 *   bloat rows, break SSR hydration, or register unshown `[qitsExit]` outcomes.
 * - Resolves previews from `ReleaseRequestPreviews` (live `ProjectReleaseRequests` cache first,
 *   lazy `RELEASE_REQUEST` fetch strictly on open) with Loading, Not Found, and Error + Retry
 *   states.
 */
@Component({
  selector: 'qits-rr-ref',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsBadge, QitsExit],
  host: {
    '(pointerdown)': 'onPointerDown()',
    '(pointercancel)': 'pointerPressing = false',
    '(pointerenter)': 'onPointerEnter($event)',
    '(pointerleave)': 'onPointerLeave($event)',
    '(focusin)': 'onFocusIn()',
    '(focusout)': 'onFocusOut($event)',
    '(document:keydown.escape)': 'onEscape()',
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
    '(document:pointerup)': 'onDocumentPointerUp()',
  },
  template: `<button
      #trigger
      type="button"
      class="qits-rr-ref"
      data-qits-state="qits-rr-ref"
      [class.qits-rr-ref-open]="open()"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="open() ? panelId : null"
      [attr.aria-describedby]="open() ? panelId : null"
      (click)="onTriggerClick($event)"
    >
      <ng-container>{{ triggerText() }}</ng-container>
    </button>
    @if (open()) {
      <span #panel class="qits-rr-ref-panel" popover="manual" (click)="$event.stopPropagation()">
        <span [id]="panelId" role="tooltip" class="qits-rr-ref-box">
          <span class="qits-rr-ref-head">
            <a
              class="qits-rr-ref-link"
              [qitsExit]="resolvedLink().exit"
              [exitParams]="resolvedLink().params"
              (click)="onLinkClick($event)"
              >{{ qualifiedId() }}</a
            >
            @if (loadedRequest(); as req) {
              <qits-badge [label]="stateLabel()" [tone]="stateTone()" />
              @if (approvalBadge(); as approval) {
                <qits-badge [label]="approval.label" [tone]="approval.tone" />
              }
              @if (timestamp(); as ts) {
                <time class="qits-rr-ref-time" [attr.datetime]="ts" [title]="ts">{{ ago() }}</time>
              }
            }
          </span>
          @if (loadedRequest(); as req) {
            @if (req.repoName || req.version) {
              <span class="qits-rr-ref-repo-line">
                @if (req.repoName) {
                  <span class="qits-rr-ref-repo">{{ req.repoName }}</span>
                }
                @if (crossProjectSlug(); as otherProject) {
                  <span class="qits-rr-ref-muted">· {{ otherProject }}</span>
                }
                @if (req.version) {
                  <span class="qits-rr-ref-version">{{ req.version }}</span>
                }
              </span>
            }
            @if (summaryLine(); as summary) {
              <span class="qits-rr-ref-summary">{{ summary }}</span>
            }
            @if (itemsSummary() || participantsSummary()) {
              <span class="qits-rr-ref-footer">
                @if (itemsSummary(); as items) {
                  <span class="qits-rr-ref-items">{{ items }}</span>
                }
                @if (participantsSummary(); as participants) {
                  <span class="qits-rr-ref-participants">{{ participants }}</span>
                }
              </span>
            }
          } @else if (isNotFound()) {
            <span class="qits-rr-ref-muted">Release request not found.</span>
          } @else if (isError()) {
            <span class="qits-rr-ref-error-row">
              <span class="qits-rr-ref-error">Could not load release request.</span>
              <button type="button" class="qits-rr-ref-retry" (click)="onRetryClick($event)">
                Retry
              </button>
            </span>
          } @else {
            <span class="qits-rr-ref-muted">Loading…</span>
          }
        </span>
      </span>
    }`,
  styles: `
    :host {
      display: inline;
    }
    .qits-rr-ref {
      display: inline;
      margin: 0;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--color-accent);
      font: inherit;
      line-height: inherit;
      text-align: inherit;
      text-decoration: underline dotted;
      text-decoration-thickness: 1px;
      text-underline-offset: 2px;
      cursor: pointer;
      border-radius: 2px;
    }
    .qits-rr-ref:focus-visible {
      outline: 2px solid var(--color-focus-ring);
      outline-offset: 1px;
    }
    .qits-rr-ref-panel {
      display: block;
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
      /* Transparent 4px bridge between trigger and box so pointer crosses onto the panel. */
      padding: 4px 0 0;
      width: max-content;
      height: auto;
    }
    .qits-rr-ref-panel.qits-rr-ref-above {
      padding: 0 0 4px;
    }
    .qits-rr-ref-box {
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
    .qits-rr-ref-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 8px;
    }
    .qits-rr-ref-link {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      color: var(--color-accent);
      text-decoration: none;
    }
    .qits-rr-ref-link:hover,
    .qits-rr-ref-link:focus-visible {
      text-decoration: underline;
    }
    .qits-rr-ref-time {
      font-size: 12px;
      color: var(--color-fg-muted);
    }
    .qits-rr-ref-repo-line {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 4px 6px;
    }
    .qits-rr-ref-repo {
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .qits-rr-ref-version {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      color: var(--color-fg-soft);
    }
    .qits-rr-ref-summary {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      overflow: hidden;
      overflow-wrap: anywhere;
      color: var(--color-fg-soft);
    }
    .qits-rr-ref-footer {
      display: flex;
      flex-wrap: wrap;
      gap: 2px 8px;
      font-size: 12px;
      color: var(--color-fg-muted);
    }
    .qits-rr-ref-items {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      overflow-wrap: anywhere;
    }
    .qits-rr-ref-participants {
      overflow-wrap: anywhere;
    }
    .qits-rr-ref-muted {
      font-size: 12px;
      color: var(--color-fg-muted);
    }
    .qits-rr-ref-error-row {
      display: flex;
      align-items: baseline;
      gap: 8px;
      font-size: 12px;
    }
    .qits-rr-ref-error {
      color: var(--color-danger);
    }
    .qits-rr-ref-retry {
      margin: 0;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--color-accent);
      font: inherit;
      font-weight: 600;
      text-decoration: underline;
      cursor: pointer;
    }
    .qits-rr-ref-retry:focus-visible {
      outline: 2px solid var(--color-focus-ring);
      outline-offset: 1px;
      border-radius: 2px;
    }
  `,
})
export class QitsReleaseRequestRef {
  /** The release request's logical id, e.g. `qlaka-rr-32`. */
  readonly qualifiedId = input.required<string>();
  /** Optional display text for the trigger button; defaults to `qualifiedId()`. */
  readonly label = input<string | undefined>(undefined);
  /** Optional caller-declared exit preserving the caller's outcome; falls back to `open-rr-ref:opened`. */
  readonly link = input<RefLink | undefined>(undefined);

  protected readonly panelId = `qits-rr-ref-${nextPanelId++}`;

  private readonly previews = inject(ReleaseRequestPreviews);
  private readonly selectedProject = inject(SelectedProject, { optional: true });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly doc = inject(DOCUMENT);
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');

  private readonly fallback = outcomes('open-rr-ref', {
    opened: exit('releases/requests/:requestId'),
  });

  private readonly hovered = signal(false);
  private readonly focused = signal(false);
  private readonly pinned = signal(false);
  private readonly dismissed = signal(false);
  private readonly now = signal(Date.now());
  protected pointerPressing = false;
  private suppressFocusOpen = false;

  protected readonly triggerText = computed(() => this.label() ?? this.qualifiedId());

  protected readonly resolvedLink = computed<RefLink>(
    () =>
      this.link() ?? {
        exit: this.fallback.opened,
        params: { requestId: this.qualifiedId() },
      },
  );

  protected readonly open = computed(
    () => !this.dismissed() && (this.pinned() || this.hovered() || this.focused()),
  );

  protected readonly previewState = computed(() =>
    this.open() ? this.previews.stateOf(this.qualifiedId()) : 'idle',
  );

  protected readonly loadedRequest = computed<ReleaseRequestPreview | undefined>(() => {
    const state = this.previewState();
    return typeof state === 'object' && state.status === 'loaded' ? state.request : undefined;
  });

  protected readonly isNotFound = computed(() => this.previewState() === 'not-found');
  protected readonly isError = computed(() => {
    const state = this.previewState();
    return typeof state === 'object' && state.status === 'error';
  });

  protected readonly stateLabel = computed(() => requestStateLabel(this.loadedRequest()?.state));
  protected readonly stateTone = computed(() =>
    badgeTone(requestTone(this.loadedRequest()?.state)),
  );
  protected readonly approvalBadge = computed(() => {
    const req = this.loadedRequest();
    return req ? approvalBadgeOf(req) : null;
  });
  protected readonly timestamp = computed(() => {
    const req = this.loadedRequest();
    return req?.mergedToMainAt || req?.updatedAt || null;
  });
  protected readonly ago = computed(() => {
    const ts = this.timestamp();
    return ts ? qitsRelativeTime(ts, this.now()) : '';
  });
  protected readonly crossProjectSlug = computed(() => {
    const reqSlug = this.loadedRequest()?.projectSlug?.trim();
    if (!reqSlug) return null;
    const currentSlug = this.selectedProject?.slug?.()?.trim();
    return currentSlug && reqSlug !== currentSlug ? reqSlug : null;
  });
  protected readonly summaryLine = computed(() => {
    const req = this.loadedRequest();
    return req ? summaryLineOf(req) : null;
  });
  protected readonly itemsSummary = computed(() => {
    const req = this.loadedRequest();
    return req ? itemsSummaryOf(req) : null;
  });
  protected readonly participantsSummary = computed(() => {
    const req = this.loadedRequest();
    return req ? participantsSummaryOf(req) : null;
  });

  constructor() {
    afterRenderEffect((onCleanup) => {
      const panel = this.panel()?.nativeElement;
      if (!panel) return;
      // Re-position whenever preview content changes size (loading -> loaded/error/not-found).
      this.previewState();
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
  }

  protected onPointerDown(): void {
    this.pointerPressing = true;
  }

  protected onDocumentPointerUp(): void {
    if (this.pointerPressing) {
      queueMicrotask(() => {
        this.pointerPressing = false;
      });
    }
  }

  protected onPointerEnter(event: PointerEvent): void {
    if (event.pointerType !== 'mouse') return;
    this.dismissed.set(false);
    this.reveal();
    this.hovered.set(true);
  }

  protected onPointerLeave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') this.hovered.set(false);
  }

  protected onFocusIn(): void {
    if (this.pointerPressing || this.suppressFocusOpen) return;
    this.dismissed.set(false);
    this.reveal();
    this.focused.set(true);
  }

  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (!next || !this.host.nativeElement.contains(next)) this.focused.set(false);
  }

  protected onTriggerClick(event: MouseEvent): void {
    this.pointerPressing = false;
    event.preventDefault();
    event.stopPropagation();
    if (this.pinned()) {
      this.close();
      this.dismissed.set(true);
    } else {
      this.dismissed.set(false);
      this.reveal();
      this.pinned.set(true);
    }
  }

  protected onLinkClick(event: MouseEvent): void {
    event.stopPropagation();
    this.close();
  }

  protected onRetryClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.previews.retry(this.qualifiedId());
  }

  protected onEscape(): void {
    if (!this.open()) return;
    const active = this.doc.activeElement;
    const wasInPanel = !!active && !!this.panel()?.nativeElement.contains(active);
    this.close();
    this.dismissed.set(true);
    if (wasInPanel) {
      this.suppressFocusOpen = true;
      try {
        this.trigger()?.nativeElement.focus();
      } finally {
        this.suppressFocusOpen = false;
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
    this.previews.load(this.qualifiedId());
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
    panel.classList.toggle('qits-rr-ref-above', above);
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
