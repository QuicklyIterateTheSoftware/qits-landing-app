import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { exit, outcomes, QitsExit } from '@qits/angular';
import { harnessName } from '$core/agent-configuration/harness-names';
import { isUserSubject, People } from '$core/idp/people';
import type { RefLink } from '$core/refs/ref-kinds';
import { waitSubject } from '$core/workspaces/agent-attention';
import { agentWaitLabel, identifierOf, runStateLabel } from '$core/workspaces/agent-labels';
import { AgentNames } from '$core/workspaces/agent-names';
import {
  AgentPreviews,
  type AgentPreviewInfo,
  type AgentPreviewState,
} from '$core/workspaces/agent-previews';
import { activityChip } from '$patterns/agents/agents-menu/agents-menu';
import { QitsBadge, type QitsBadgeTone } from '$ui/components/badge/badge';
import type { ChipTone } from '$ui/components/chip/chip';
import { QitsTextRef } from '$ui/components/work-refs/text-ref';
import { qitsRelativeTime, qitsWorkStatusTone } from '$ui/components/work-refs/work-ref';

/** Space kept between the popover panel and the viewport edges. */
const EDGE = 8;

let nextPanelId = 0;

/** One open wait formatted for the popover card. */
interface PopoverWaitLine {
  readonly id: string;
  readonly text: string;
  readonly state?: string;
  readonly brokenReason?: string | null;
}

/**
 * Who did something, inside a text (qits-5274, qits-6102):
 * - a known linked agent renders an inline dotted-underline trigger button that opens an
 *   interactive Agent InfoCard popover on hover, click/tap, or keyboard focus — never navigating
 *   immediately on first click — showing its status, harness/role, ticket, last change, current
 *   waits, and a link to `/agents/:agentId`;
 * - a person stored by their qits-idp user UUID renders by their username (`People`, never "you"),
 *   linked to their page (`people/:userId`), with the UUID as the tooltip;
 * - anybody else, unlinked names (`[linked]="false"`), and agents not yet known render as plain
 *   text. The agent is found by `agentId` (`AgentNames`), never by its name.
 */
@Component({
  selector: 'app-agent-name',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsBadge, QitsExit, QitsTextRef],
  host: {
    class: 'inline break-words',
    '(pointerdown)': 'onPointerDown($event)',
    '(pointercancel)': 'pressing = false',
    '(pointerenter)': 'onPointerEnter($event)',
    '(pointerleave)': 'onPointerLeave($event)',
    '(focusin)': 'onFocusIn()',
    '(focusout)': 'onFocusOut($event)',
    '(click)': 'onClick($event)',
    '(document:keydown.escape)': 'onEscape()',
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
  },
  template: `@if (interactiveAgentId(); as id) {
      <button
        #trigger
        type="button"
        class="app-agent-trigger"
        data-qits-state="agent-popover"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="open() ? panelId : null"
        [attr.aria-describedby]="open() ? panelId : null"
        [attr.title]="open() ? null : tooltip()"
        [textContent]="shown()"
      ></button>
      @if (open()) {
        <span #panel class="app-agent-panel" popover="manual">
          <span [id]="panelId" role="group" [attr.aria-label]="shown()" class="app-agent-box">
            <span class="app-agent-head">
              @if (resolvedLink(); as to) {
                <a class="app-agent-card-link" [qitsExit]="to.exit" [exitParams]="to.params">{{
                  shown()
                }}</a>
              }
              @if (distinctIdentifier(); as ident) {
                <span class="font-mono text-xs text-fg-muted">{{ ident }}</span>
              }
              @if (statusBadge(); as badge) {
                <qits-badge [label]="badge.label" [tone]="badge.tone" />
              }
              @if (changedAt(); as at) {
                <time class="text-xs text-fg-muted" [attr.datetime]="at" [title]="at">{{
                  changedAgo()
                }}</time>
              }
            </span>
            @if (preview(); as state) {
              @if (state.status === 'loading') {
                <span class="text-xs text-fg-muted">Loading…</span>
              } @else if (state.status === 'error') {
                @if (state.retryable) {
                  <span class="flex items-center gap-2 text-xs text-fg-muted">
                    <span>Could not load details.</span>
                    <button type="button" class="app-agent-retry" (click)="onRetry($event)">
                      Retry
                    </button>
                  </span>
                }
              } @else {
                @if (metaLine(); as meta) {
                  <span class="text-xs text-fg-muted">{{ meta }}</span>
                }
                @if (state.info.entityId; as ticketId) {
                  <span class="flex flex-col gap-0.5 border-t border-line-subtle pt-1">
                    <span class="flex flex-wrap items-center gap-1.5">
                      <span class="font-mono text-xs font-medium text-fg-soft">{{ ticketId }}</span>
                      @if (state.info.entityStatus; as entityStatus) {
                        <qits-badge
                          [label]="formatEntityStatus(entityStatus)"
                          [tone]="entityStatusTone(entityStatus)"
                        />
                      }
                      @if (state.info.entityBlocked) {
                        <qits-badge label="blocked" tone="danger" />
                      }
                    </span>
                    @if (state.info.entityTitle; as ticketTitle) {
                      <span class="font-medium text-fg [overflow-wrap:anywhere]">{{
                        ticketTitle
                      }}</span>
                    }
                  </span>
                }
                @if (waitLines().length > 0 || fallbackWait() || state.info.attention?.reason) {
                  <span class="flex flex-col gap-0.5 border-t border-line-subtle pt-1 text-xs">
                    @for (wait of waitLines(); track wait.id) {
                      <span class="text-fg-soft [overflow-wrap:anywhere]">
                        Waits on {{ wait.text }}
                        @if (wait.state) {
                          <span class="text-fg-muted">[{{ wait.state }}]</span>
                        }
                        @if (wait.brokenReason) {
                          <span class="text-danger"> — {{ wait.brokenReason }}</span>
                        }
                      </span>
                    } @empty {
                      @if (fallbackWait(); as waiting) {
                        <span class="text-fg-soft [overflow-wrap:anywhere]">{{ waiting }}</span>
                      }
                    }
                    @if (state.info.attention?.reason; as reason) {
                      <span class="text-danger [overflow-wrap:anywhere]">{{ reason }}</span>
                    }
                  </span>
                }
              }
            }
          </span>
        </span>
      }
    } @else if (personLink(); as to) {
      <qits-text-ref [text]="shown()" [link]="to" [title]="tooltip()" />
    } @else if (agent()) {
      <span [title]="tooltip()">{{ shown() }}</span>
    } @else if (person(); as username) {
      <span [title]="name()">{{ username }}</span>
    } @else {
      <ng-container>{{ name() }}</ng-container>
    }`,
  styles: `
    .app-agent-trigger {
      display: inline;
      font: inherit;
      color: var(--color-accent);
      text-decoration: underline dotted;
      text-decoration-thickness: 1px;
      text-underline-offset: 2px;
      cursor: pointer;
      border: 0;
      background: transparent;
      padding: 0;
      margin: 0;
      border-radius: 2px;
      text-align: inherit;
    }
    .app-agent-trigger:focus-visible {
      outline: 2px solid var(--color-focus-ring);
      outline-offset: 1px;
    }
    .app-agent-panel {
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
      /* Transparent 4px bridge between trigger and card so the pointer crosses onto the panel. */
      padding: 4px 0 0;
      width: max-content;
      height: auto;
    }
    .app-agent-panel.app-agent-above {
      padding: 0 0 4px;
    }
    .app-agent-box {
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
    .app-agent-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
    }
    .app-agent-card-link {
      font-weight: 600;
      color: var(--color-accent);
      text-decoration: none;
      overflow-wrap: anywhere;
    }
    .app-agent-card-link:hover,
    .app-agent-card-link:focus-visible {
      text-decoration: underline;
    }
    .app-agent-retry {
      font: inherit;
      color: var(--color-accent);
      background: transparent;
      border: 0;
      padding: 0;
      cursor: pointer;
      text-decoration: underline;
    }
    .app-agent-retry:focus-visible {
      outline: 2px solid var(--color-focus-ring);
      outline-offset: 1px;
      border-radius: 2px;
    }
  `,
})
export class AgentName {
  private readonly names = inject(AgentNames);
  private readonly people = inject(People);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly doc = inject(DOCUMENT);
  private readonly trigger = viewChild<ElementRef<HTMLElement>>('trigger');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private previews: AgentPreviews | null = null;

  protected readonly opening = outcomes('open-acting-agent', {
    agent: exit('agents/:agentId'),
  });
  private readonly openingPerson = outcomes('open-acting-person', {
    person: exit('people/:userId'),
  });

  /** The name as it was stored: a person's, a service's, or that of an agent's token. */
  readonly name = input.required<string>();
  /** The agent the name belongs to; null for anybody else. */
  readonly agentId = input<string | null>(null);
  /** False inside a link or a button, where no link may be: the readable name is then text. */
  readonly linked = input(true);
  /**
   * When true and `agentId` is non-null, skips eager `NAMED_AGENT` fetches on mount: checks
   * `ActiveAgents` in memory first (zero HTTP calls) and renders the interactive trigger immediately
   * with `name()`, lazily fetching `AGENT_DETAIL` only when the popover opens (qits-6103).
   */
  readonly lazy = input(false);
  /**
   * Opt-in in-memory resolution by `name()` against `ActiveAgents` when `agentId` is null and
   * `name()` is not a user UUID (zero HTTP calls, qits-6103).
   */
  readonly resolveByName = input(false);
  /** Optional caller exit override preserving page-declared outcomes on the popover card link. */
  readonly link = input<RefLink | undefined>(undefined);

  protected readonly panelId = `app-agent-name-${nextPanelId++}`;
  private readonly hovered = signal(false);
  private readonly focused = signal(false);
  private readonly pinned = signal(false);
  private readonly dismissed = signal(false);
  protected readonly now = signal(Date.now());
  protected pressing = false;
  private restoringFocus = false;

  private readonly activeByName = computed(() => {
    if (this.agentId() || !this.resolveByName()) return undefined;
    const stored = this.name();
    if (!stored || isUserSubject(stored)) return undefined;
    return this.names.findActiveByName(stored);
  });

  private readonly resolvedAgentId = computed(
    () => this.agentId() || this.activeByName()?.agentId || null,
  );

  protected readonly agent = computed(() => {
    const id = this.agentId();
    if (id) return this.lazy() ? this.names.activeById(id) : this.names.of(id)();
    return this.activeByName()?.known;
  });
  protected readonly person = computed(() => {
    if (this.resolvedAgentId()) return undefined;
    const stored = this.name();
    return isUserSubject(stored) ? this.people.username(stored) : undefined;
  });

  /** Non-null when this instance renders the interactive agent trigger + InfoCard popover. */
  protected readonly interactiveAgentId = computed(() => {
    if (!this.linked()) return null;
    const id = this.agentId();
    if (id) return this.lazy() || this.agent() ? id : null;
    return this.activeByName()?.agentId ?? null;
  });

  /** Declared exit for the direct link inside the popover header. */
  protected readonly resolvedLink = computed((): RefLink | undefined => {
    const given = this.link();
    if (given) return given;
    const id = this.interactiveAgentId();
    return id ? { exit: this.opening.agent, params: { agentId: id } } : undefined;
  });

  /** Non-null only for linked non-agent person UUIDs (`/people/:userId`). */
  protected readonly personLink = computed((): RefLink | undefined => {
    if (!this.linked() || this.resolvedAgentId()) return undefined;
    const stored = this.name();
    if (isUserSubject(stored)) {
      return { exit: this.openingPerson.person, params: { userId: stored } };
    }
    return undefined;
  });

  protected readonly open = computed(
    () =>
      !!this.interactiveAgentId() &&
      !this.dismissed() &&
      (this.hovered() || this.focused() || this.pinned()),
  );

  /** Lazily resolves agent preview data only while the popover is open. */
  protected readonly preview = computed((): AgentPreviewState | null => {
    if (!this.open()) return null;
    const id = this.interactiveAgentId();
    if (!id) return null;
    this.previews ??= untracked(() => this.injector.get(AgentPreviews));
    return this.previews.previewOf(id);
  });

  private readonly info = computed((): AgentPreviewInfo | undefined => {
    const state = this.preview();
    return state?.status === 'ready' ? state.info : undefined;
  });

  private readonly previewName = computed((): string | undefined => {
    const info = this.info();
    if (!info) return undefined;
    return (
      info.displayName || info.name || (info.entityId ? `${info.entityId}'s agent` : undefined)
    );
  });

  protected readonly shown = computed(
    () => this.agent()?.name ?? this.previewName() ?? this.person() ?? this.name(),
  );
  protected readonly tooltip = computed(() => this.agent()?.identifier ?? this.name());

  protected readonly distinctIdentifier = computed((): string | undefined => {
    const shown = this.shown();
    const fromName = this.agent()?.identifier;
    if (fromName && fromName !== shown) return fromName;
    const info = this.info();
    const fromInfo = info ? identifierOf(info) : undefined;
    return fromInfo && fromInfo !== shown ? fromInfo : undefined;
  });

  protected readonly statusBadge = computed(
    (): { readonly label: string; readonly tone: QitsBadgeTone } | null => {
      const info = this.info();
      if (!info) return null;
      if (info.state && info.state !== 'ACTIVE') {
        return { label: info.state.toLowerCase(), tone: 'neutral' };
      }
      const chip = activityChip(info, this.now());
      return { label: chip.label, tone: chipToneToBadgeTone(chip.tone) };
    },
  );

  protected readonly changedAt = computed((): string | null => {
    const info = this.info();
    return info ? latestAgentChangeAt(info) : null;
  });

  protected readonly changedAgo = computed(() => {
    const at = this.changedAt();
    return at ? qitsRelativeTime(at, this.now()) : '';
  });

  protected readonly metaLine = computed((): string | null => {
    const info = this.info();
    if (!info) return null;
    const parts: string[] = [harnessName(info.harness)];
    if (info.adhoc) {
      parts.push('ad-hoc');
    } else if (info.kind?.trim()) {
      parts.push(info.kind.trim().toLowerCase());
    }
    const runState = info.runState ? runStateLabel(info) : '';
    if (runState) parts.push(runState);
    const phase = info.phase?.trim().toLowerCase();
    if (phase && !runState.toLowerCase().includes(phase)) {
      parts.push(phase);
    }
    return parts.join(' · ');
  });

  protected readonly waitLines = computed((): readonly PopoverWaitLine[] => {
    const waits = this.info()?.waits;
    if (!waits?.length) return [];
    return waits.map((wait, index) => {
      const subject = waitSubject(wait, {});
      return {
        id: wait.id ?? String(index),
        text: subject.text || wait.label || 'wait',
        state: subject.state,
        brokenReason: wait.brokenReason,
      };
    });
  });

  protected readonly fallbackWait = computed((): string | null => {
    const info = this.info();
    if (!info || info.waits?.length) return null;
    return agentWaitLabel(info, new Date(this.now()));
  });

  protected readonly entityStatusTone = qitsWorkStatusTone;

  constructor() {
    effect(() => {
      if (!this.resolvedAgentId() && isUserSubject(this.name())) {
        this.people.wantUsernames();
      }
    });

    afterRenderEffect((onCleanup) => {
      const isOpen = this.open();
      // Re-place whenever async preview data changes the panel's dimensions.
      this.preview();
      const panel = this.panel()?.nativeElement;
      if (!isOpen || !panel) return;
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

  protected formatEntityStatus(status: string): string {
    return status.toLowerCase().replace(/_/g, ' ');
  }

  protected onPointerDown(event: PointerEvent): void {
    if (!this.interactiveAgentId()) return;
    const target = event.target as Node | null;
    if (target && this.panel()?.nativeElement.contains(target)) return;
    this.pressing = true;
  }

  protected onPointerEnter(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || !this.interactiveAgentId()) return;
    this.dismissed.set(false);
    this.reveal();
    this.hovered.set(true);
  }

  protected onPointerLeave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') this.hovered.set(false);
  }

  /** Focus opens for keyboard navigation; focus from a pointer press is handled by `onClick`. */
  protected onFocusIn(): void {
    if (this.pressing || this.restoringFocus || !this.interactiveAgentId()) return;
    this.dismissed.set(false);
    this.reveal();
    this.focused.set(true);
  }

  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (!next || !this.host.nativeElement.contains(next)) {
      this.focused.set(false);
      this.pressing = false;
    }
  }

  protected onClick(event: MouseEvent): void {
    this.pressing = false;
    if (!this.interactiveAgentId()) return;
    const target = event.target as Node | null;
    if (target && this.panel()?.nativeElement.contains(target)) {
      event.stopPropagation();
      if ((target as Element).closest?.('a.app-agent-card-link')) {
        this.close();
      } else if (!(target as Element).closest?.('button.app-agent-retry')) {
        event.preventDefault();
      }
      return;
    }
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

  protected onRetry(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const id = this.interactiveAgentId();
    if (id) this.previews?.retry(id);
  }

  protected onEscape(): void {
    if (!this.open()) return;
    const active = this.doc.activeElement;
    const focusInsidePanel = !!(active && this.panel()?.nativeElement.contains(active));
    this.close();
    this.dismissed.set(true);
    if (focusInsidePanel) {
      this.restoringFocus = true;
      try {
        this.trigger()?.nativeElement.focus();
      } finally {
        this.restoringFocus = false;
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
    panel.classList.toggle('app-agent-above', above);
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(above ? anchor.top - height : anchor.bottom)}px`;
  }
}

/** Most recent valid ISO timestamp representing when the agent's status or activity last changed. */
export function latestAgentChangeAt(info: AgentPreviewInfo): string | null {
  const candidates = [
    info.lastActivityAt,
    info.phaseSince,
    info.waitingSince,
    info.waitingOnSince,
    info.blockedAt,
    info.attention?.since,
    info.removal?.askedAt,
  ];
  let latest: string | null = null;
  let latestMs = -Infinity;
  for (const candidate of candidates) {
    if (!candidate) continue;
    const ms = Date.parse(candidate);
    if (!Number.isNaN(ms) && ms > latestMs) {
      latestMs = ms;
      latest = candidate;
    }
  }
  return latest;
}

function chipToneToBadgeTone(tone: ChipTone): QitsBadgeTone {
  switch (tone) {
    case 'ok':
      return 'success';
    case 'waiting':
      return 'warning';
    case 'failed':
      return 'danger';
    default:
      return 'neutral';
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
