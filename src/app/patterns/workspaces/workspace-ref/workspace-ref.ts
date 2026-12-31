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
import { harnessName } from '$core/agent-configuration/harness-names';
import type { RefLink } from '$core/refs/ref-kinds';
import { isAdhoc } from '$core/workspaces/adhoc';
import { agentTitle, placementNote, runtimeLabel } from '$core/workspaces/agent-labels';
import {
  parseWorkspaceSlotId,
  WorkspacePreviews,
  type WorkspaceBrief,
  type WorkspacePreviewState,
} from '$core/workspaces/workspace-previews';
import { activityChip } from '$patterns/agents/agents-menu/agents-menu';
import { QitsBadge, type QitsBadgeTone } from '$ui/components/badge/badge';

/** The space kept between the panel and the viewport's edges. */
const EDGE = 8;

const RUNTIME_BADGE_TONES: Readonly<Record<string, QitsBadgeTone>> = {
  RUNNING: 'success',
  PROVISIONING: 'warning',
  QUEUED: 'warning',
  FAILED: 'danger',
  UNAVAILABLE: 'danger',
  STOPPED: 'neutral',
};

let nextPanelId = 0;

/** One hosted active agent summarized as plain text inside the popover. */
interface HostedAgentRow {
  readonly key: string;
  readonly title: string;
  readonly entityId: string;
  readonly harness: string;
  readonly status: string;
}

/**
 * Interactive workspace ID reference (`ws-<id>`, qits-6106): renders an inline button trigger with
 * a dotted underline that opens a lazily mounted top-layer InfoCard popover on hover, click/tap, or
 * keyboard focus without navigating immediately on first click.
 *
 * The InfoCard links to `/workspaces/:slotId` (preserving a caller's declared `[link]` exit, or
 * falling back to `open-workspace-ref:workspace`) and summarizes runtime status, project/repository,
 * placement or ad-hoc host, daemon version/outdated state, runtime error, and live active agents
 * hosted in the workspace.
 */
@Component({
  selector: 'app-workspace-ref',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsBadge, QitsExit],
  host: {
    '(pointerdown)': 'onPointerDown()',
    '(pointercancel)': 'pressing = false',
    '(pointerenter)': 'onPointerEnter($event)',
    '(pointerleave)': 'onPointerLeave($event)',
    '(focusin)': 'onFocusIn()',
    '(focusout)': 'onFocusOut($event)',
    '(document:keydown.escape)': 'onEscape()',
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
  },
  template: `@if (resolvedSlotId(); as id) {
      <button
        #trigger
        type="button"
        class="workspace-ref-trigger font-mono text-accent underline decoration-dotted decoration-1 underline-offset-2 cursor-pointer border-0 bg-transparent p-0 font-inherit"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="open() ? panelId : null"
        [attr.aria-describedby]="open() ? panelId : null"
        [textContent]="displayLabel()"
        (click)="onTriggerClick($event)"
      ></button>
      @if (open()) {
        <div
          #panel
          [id]="panelId"
          class="workspace-ref-panel"
          popover="manual"
          role="region"
          [attr.aria-label]="'Workspace ' + headerLabel()"
          (click)="$event.stopPropagation()"
        >
          <div class="workspace-ref-box">
            <div class="flex flex-wrap items-center gap-1.5">
              @if (resolvedLink(); as to) {
                <a
                  class="font-mono text-xs font-semibold text-accent no-underline hover:underline focus-visible:underline"
                  [qitsExit]="to.exit"
                  [exitParams]="to.params"
                  (click)="onLinkClick($event)"
                  >{{ headerLabel() }}</a
                >
              }
              @if (shownSlot(); as brief) {
                <qits-badge [label]="runtimeText(brief)" [tone]="runtimeTone(brief)" />
                @if (brief.admin) {
                  <qits-badge label="admin" tone="info" />
                }
                @if (brief.daemonOutdated) {
                  <qits-badge label="daemon outdated" tone="warning" />
                }
              }
            </div>

            @if (shownSlot(); as brief) {
              @if (projectRepo(); as repo) {
                <div class="text-xs text-fg-muted break-words">{{ repo }}</div>
              }
              @if (placementText(); as where) {
                <div class="text-xs text-fg-muted break-words">{{ where }}</div>
              }
              @if (brief.daemonVersion; as version) {
                <div class="font-mono text-xs text-fg-muted">daemon {{ version }}</div>
              }
              @if (brief.runtimeError; as err) {
                <div class="text-xs text-danger break-words" role="alert">{{ err }}</div>
              }
            } @else if (previewState().status === 'loading') {
              <div class="text-xs text-fg-muted" role="status">Loading workspace…</div>
            } @else if (previewState().status === 'missing') {
              <div class="text-xs text-fg-muted" role="status">
                Workspace is no longer active or was removed.
              </div>
            } @else if (previewState().status === 'error') {
              <div class="flex items-center justify-between gap-2 text-xs text-danger" role="alert">
                <span>Could not load workspace details.</span>
                <button
                  type="button"
                  class="cursor-pointer rounded border border-line bg-surface px-2 py-0.5 text-xs font-semibold text-fg hover:bg-surface-muted"
                  (click)="onRetryClick($event, id)"
                >
                  Retry
                </button>
              </div>
            }

            @if (hostedAgents().length > 0) {
              <div class="mt-1 border-t border-line pt-1.5">
                <div class="mb-1 text-xs font-semibold text-fg-soft">
                  Active agents ({{ hostedAgents().length }})
                </div>
                <ul class="m-0 flex list-none flex-col gap-1 p-0">
                  @for (agent of hostedAgents(); track agent.key) {
                    <li class="flex flex-col text-xs">
                      <span class="font-medium text-fg break-words">
                        {{ agent.title }}
                        @if (agent.entityId) {
                          <span class="ml-1 font-mono font-normal text-fg-muted">{{
                            agent.entityId
                          }}</span>
                        }
                      </span>
                      <span class="text-fg-muted">{{ agent.harness }} · {{ agent.status }}</span>
                    </li>
                  }
                </ul>
              </div>
            } @else if (shownSlot()) {
              <div class="mt-1 border-t border-line pt-1.5 text-xs text-fg-muted">
                No active agents
              </div>
            }
          </div>
        </div>
      }
    } @else {
      <ng-container>{{ displayLabel() }}</ng-container>
    }`,
  styles: `
    :host {
      display: inline;
    }
    .workspace-ref-trigger {
      font-size: inherit;
      font-weight: inherit;
      line-height: inherit;
      border-radius: 2px;
    }
    .workspace-ref-trigger:focus-visible {
      outline: 2px solid var(--color-focus-ring);
      outline-offset: 1px;
    }
    .workspace-ref-panel {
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
      /* Transparent 4px hover bridge so pointer movement from trigger onto panel keeps hover. */
      padding: 4px 0 0;
      width: max-content;
      height: auto;
    }
    .workspace-ref-panel.workspace-ref-above {
      padding: 0 0 4px;
    }
    .workspace-ref-box {
      display: flex;
      flex-direction: column;
      gap: 4px;
      box-sizing: border-box;
      min-width: 220px;
      max-width: min(380px, calc(100vw - 16px));
      padding: 10px 12px;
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
  `,
})
export class WorkspaceRef {
  /** Numeric workspace slot row id (e.g. `1000178`). */
  readonly slotId = input<number | undefined>(undefined);
  /** Logical workspace id (e.g. `ws-1000178`), parsed when `slotId` is omitted. */
  readonly workspaceId = input<string | undefined>(undefined);
  /** Trigger text override (defaults to `workspaceId` or `ws-<slotId>`). */
  readonly label = input<string | undefined>(undefined);
  /** Fast-path workspace data when the caller already loaded the slot. */
  readonly slot = input<WorkspaceBrief | undefined>(undefined);
  /** Optional caller exit override preserving page-declared outcomes. */
  readonly link = input<RefLink | undefined>(undefined);

  protected readonly panelId = `workspace-ref-${nextPanelId++}`;

  private readonly previews = inject(WorkspacePreviews);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly doc = inject(DOCUMENT);
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');

  private readonly defaultExit = outcomes('open-workspace-ref', {
    workspace: exit('workspaces/:slotId'),
  });

  private readonly hovered = signal(false);
  private readonly focused = signal(false);
  private readonly pinned = signal(false);
  private readonly dismissed = signal(false);
  private readonly now = signal(Date.now());
  protected pressing = false;
  private returningFocus = false;

  /** Resolved positive numeric slot id, or `undefined` if neither input yields one. */
  protected readonly resolvedSlotId = computed((): number | undefined => {
    const direct = this.slotId();
    if (typeof direct === 'number' && Number.isSafeInteger(direct) && direct > 0) return direct;
    return parseWorkspaceSlotId(this.workspaceId());
  });

  /** Text rendered in the inline trigger button (or plain fallback). */
  protected readonly displayLabel = computed(() => {
    const explicit = this.label()?.trim();
    if (explicit) return explicit;
    const raw = this.workspaceId()?.trim();
    if (raw) return raw;
    const id = this.resolvedSlotId();
    return id !== undefined ? `ws-${id}` : '';
  });

  /** Cached/fetched preview state for the resolved slot id (reads without fetching). */
  protected readonly previewState = computed((): WorkspacePreviewState => {
    const id = this.resolvedSlotId();
    return id !== undefined ? this.previews.peek(id)() : { status: 'idle' };
  });

  /** Resolved workspace brief: caller `[slot]` input wins, else loaded cache entry. */
  protected readonly shownSlot = computed((): WorkspaceBrief | undefined => {
    const given = this.slot();
    if (given) return given;
    const state = this.previewState();
    return state.status === 'loaded' ? state.slot : undefined;
  });

  /** Label for the direct link inside the popover header. */
  protected readonly headerLabel = computed(
    () => this.shownSlot()?.workspaceId?.trim() || this.displayLabel(),
  );

  /** Declared exit for the direct link inside the popover header. */
  protected readonly resolvedLink = computed((): RefLink | undefined => {
    const given = this.link();
    if (given) return given;
    const id = this.resolvedSlotId();
    return id !== undefined
      ? { exit: this.defaultExit.workspace, params: { slotId: String(id) } }
      : undefined;
  });

  protected readonly open = computed(
    () =>
      this.resolvedSlotId() !== undefined &&
      !this.dismissed() &&
      (this.pinned() || this.hovered() || this.focused()),
  );

  protected readonly projectRepo = computed(() => {
    const brief = this.shownSlot();
    if (!brief) return '';
    const project = brief.projectSlug?.trim() || '';
    const repo = brief.repository?.trim() || '';
    if (project && repo && project !== repo) return `${project} / ${repo}`;
    return project || repo;
  });

  protected readonly placementText = computed(() => {
    const brief = this.shownSlot();
    if (!brief) return '';
    const base = placementNote(brief, new Date(this.now()));
    const host = isAdhoc(brief) ? brief.host?.trim() : '';
    return host ? `${base} (${host})` : base;
  });

  protected readonly hostedAgents = computed((): readonly HostedAgentRow[] => {
    const id = this.resolvedSlotId();
    if (id === undefined || !this.open()) return [];
    const now = this.now();
    return this.previews.agentsIn(id).map((agent, index) => {
      const title = agentTitle(agent);
      const rawEntity = agent.entityId?.trim() ?? '';
      return {
        key: agent.agentId ?? `${index}`,
        title,
        entityId: rawEntity && rawEntity !== title ? rawEntity : '',
        harness: harnessName(agent.harness),
        status: activityChip(agent, now).label,
      };
    });
  });

  constructor() {
    afterRenderEffect((onCleanup) => {
      const isOpen = this.open();
      // Re-clamp when async content or live agent rows change the panel's dimensions.
      this.previewState();
      this.shownSlot();
      this.hostedAgents();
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
      });
    });
  }

  protected runtimeText(brief: WorkspaceBrief): string {
    return runtimeLabel(brief.runtimeStatus);
  }

  protected runtimeTone(brief: WorkspaceBrief): QitsBadgeTone {
    return RUNTIME_BADGE_TONES[brief.runtimeStatus ?? ''] ?? 'neutral';
  }

  protected onPointerDown(): void {
    this.pressing = true;
  }

  protected onPointerEnter(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || this.resolvedSlotId() === undefined) return;
    this.dismissed.set(false);
    this.reveal();
    this.hovered.set(true);
    this.ensureLoaded();
  }

  protected onPointerLeave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') this.hovered.set(false);
  }

  /** Keyboard focus opens the popover; focus given by a pointer press is handled by click. */
  protected onFocusIn(): void {
    if (this.pressing || this.returningFocus || this.resolvedSlotId() === undefined) return;
    this.dismissed.set(false);
    this.reveal();
    this.focused.set(true);
    this.ensureLoaded();
  }

  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (!next || !this.host.nativeElement.contains(next)) {
      this.focused.set(false);
      this.pressing = false;
    }
  }

  protected onTriggerClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.pressing = false;
    if (this.resolvedSlotId() === undefined) return;
    if (this.pinned()) {
      this.close();
      return;
    }
    this.dismissed.set(false);
    this.reveal();
    this.pinned.set(true);
    this.ensureLoaded();
  }

  protected onLinkClick(event: MouseEvent): void {
    event.stopPropagation();
    this.close();
  }

  protected onRetryClick(event: MouseEvent, slotId: number): void {
    event.preventDefault();
    event.stopPropagation();
    this.previews.retry(slotId);
  }

  protected onEscape(): void {
    if (!this.open()) return;
    const panel = this.panel()?.nativeElement;
    const active = this.doc.activeElement;
    const focusInsidePanel = !!(panel && active && panel.contains(active));
    this.close();
    this.dismissed.set(true);
    if (focusInsidePanel) {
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

  private ensureLoaded(): void {
    if (this.slot()) return;
    const id = this.resolvedSlotId();
    if (id !== undefined) this.previews.load(id);
  }

  private reveal(): void {
    if (!this.open()) this.now.set(Date.now());
  }

  private close(): void {
    this.pinned.set(false);
    this.hovered.set(false);
    this.focused.set(false);
    this.pressing = false;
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
    panel.classList.toggle('workspace-ref-above', above);
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(above ? anchor.top - height : anchor.bottom)}px`;
  }
}

type PopoverElement = HTMLElement & { showPopover?: () => void };

function showPopover(panel: PopoverElement): void {
  if (typeof panel.showPopover !== 'function' || panel.matches?.(':popover-open')) return;
  try {
    panel.showPopover();
  } catch {
    // Not connected, or the browser refuses: the fixed panel still shows.
  }
}
