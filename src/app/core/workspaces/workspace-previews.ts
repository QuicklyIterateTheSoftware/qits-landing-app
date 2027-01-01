import { isPlatformBrowser } from '@angular/common';
import {
  inject,
  Injectable,
  Injector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
  type Signal,
  type WritableSignal,
} from '@angular/core';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { ActiveAgents } from './active-agents';
import type { ListedAgent } from './agents.consumes';
import { SLOT_DETAIL } from './agents.operations';

/**
 * The fields of a workspace slot that `<app-workspace-ref>` renders in its InfoCard popover
 * (qits-6106). Both `ActiveSlot` (`LIST_ACTIVE_SLOTS`) and `SlotDetail` (`GET_SLOT`) satisfy this
 * shape so callers that already loaded active slots pay zero extra HTTP requests.
 */
export interface WorkspaceBrief {
  readonly id?: number;
  readonly workspaceId?: string;
  readonly projectSlug?: string | null;
  readonly repository?: string | null;
  readonly runtimeStatus?: string | null;
  readonly runtimeError?: string | null;
  readonly placement?: string | null;
  readonly home?: string | null;
  readonly node?: string | null;
  readonly queuedAt?: string | null;
  readonly admin?: boolean | null;
  readonly daemonConnectedAt?: string | null;
  readonly daemonVersion?: string | null;
  readonly daemonOutdated?: boolean | null;
  readonly adhoc?: boolean | null;
  readonly leader?: string | null;
  readonly host?: string | null;
}

/** What `WorkspacePreviews` knows about one numeric workspace slot id. */
export type WorkspacePreviewState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly slot: WorkspaceBrief }
  | { readonly status: 'missing' }
  | { readonly status: 'error' };

const WORKSPACE_ID = /^ws-(\d+)$/i;
const IDLE: WorkspacePreviewState = { status: 'idle' };

/**
 * Parses a logical workspace id (`ws-1000178`, case-insensitive) into its positive numeric slot
 * row id, rejecting node names such as `ws-proof`, `ws-0`, and non-numeric strings.
 */
export function parseWorkspaceSlotId(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const match = WORKSPACE_ID.exec(raw.trim());
  if (!match) return undefined;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

/**
 * Lazy workspace preview cache and live hosted-agent lookup for `<app-workspace-ref>` (qits-6106):
 *
 * 1. **Zero N+1 on initial render**: never issues `getWorkspace` requests when triggers mount.
 * 2. **Fast path**: callers that already loaded `ACTIVE_SLOTS` can pass `[slot]` directly and/or
 *    call `seed(slots)`. Hosted active agents resolve live from root `ActiveAgents` (guarded for
 *    browser + optional `QITS_DOMAIN_EVENTS`, zero extra HTTP requests).
 * 3. **Lazy fallback**: strictly on popover open, `load(slotId)` calls `SLOT_DETAIL.fetch` once,
 *    deduplicated in flight and cached per `slotId`, with `404` mapped to `missing` and non-404
 *    failures mapped to `error` with an explicit `retry(slotId)`.
 */
@Injectable({ providedIn: 'root' })
export class WorkspacePreviews {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly injector = inject(Injector);
  private readonly activeAgents =
    this.browser && inject(QITS_DOMAIN_EVENTS, { optional: true }) ? inject(ActiveAgents) : null;

  private readonly entries = new Map<number, WritableSignal<WorkspacePreviewState>>();
  private readonly inFlight = new Set<number>();

  /** Seeds already-loaded slots (e.g. from `ACTIVE_SLOTS`) into the cache. */
  seed(slots: readonly WorkspaceBrief[]): void {
    for (const slot of slots) {
      if (typeof slot.id === 'number' && Number.isSafeInteger(slot.id) && slot.id > 0) {
        this.entryOf(slot.id).set({ status: 'loaded', slot });
      }
    }
  }

  /** Reactive state for `slotId` without triggering any network request. */
  peek(slotId: number): Signal<WorkspacePreviewState> {
    return this.entryOf(slotId).asReadonly();
  }

  /**
   * Starts a lazy `SLOT_DETAIL` fetch for `slotId` if it is currently `idle` and not already in
   * flight. No-op on the server, for invalid ids, or once cached (`loaded`, `missing`, `error`).
   */
  load(slotId: number): void {
    if (!this.browser || !Number.isSafeInteger(slotId) || slotId <= 0) return;
    if (this.inFlight.has(slotId)) return;
    const entry = this.entryOf(slotId);
    if (entry().status !== 'idle') return;
    this.startFetch(slotId, entry);
  }

  /** Retries fetching `slotId` after a failure (deduplicated if already in flight). */
  retry(slotId: number): void {
    if (!this.browser || !Number.isSafeInteger(slotId) || slotId <= 0) return;
    if (this.inFlight.has(slotId)) return;
    this.startFetch(slotId, this.entryOf(slotId));
  }

  /** Live active agents currently hosted in `slotId` (zero extra HTTP requests). */
  agentsIn(slotId: number): readonly ListedAgent[] {
    if (!this.activeAgents || !Number.isSafeInteger(slotId) || slotId <= 0) return [];
    return this.activeAgents.agents().filter((agent) => agent.workspaceRowId === slotId);
  }

  private entryOf(slotId: number): WritableSignal<WorkspacePreviewState> {
    let entry = this.entries.get(slotId);
    if (!entry) {
      entry = signal<WorkspacePreviewState>(IDLE);
      this.entries.set(slotId, entry);
    }
    return entry;
  }

  private startFetch(slotId: number, entry: WritableSignal<WorkspacePreviewState>): void {
    this.inFlight.add(slotId);
    entry.set({ status: 'loading' });
    void this.fetchSlot(slotId, entry);
  }

  private async fetchSlot(
    slotId: number,
    entry: WritableSignal<WorkspacePreviewState>,
  ): Promise<void> {
    try {
      const { data, error, response } = await runInInjectionContext(this.injector, () =>
        SLOT_DETAIL.fetch({ path: { id: slotId } }),
      );
      if (response?.status === 404) {
        entry.set({ status: 'missing' });
        return;
      }
      if (error !== undefined || !data?.workspace) {
        entry.set({ status: 'error' });
        return;
      }
      entry.set({ status: 'loaded', slot: data.workspace });
    } catch {
      entry.set({ status: 'error' });
    } finally {
      this.inFlight.delete(slotId);
    }
  }
}
