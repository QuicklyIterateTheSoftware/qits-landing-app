import { isPlatformBrowser } from '@angular/common';
import {
  computed,
  inject,
  Injectable,
  PLATFORM_ID,
  signal,
  type Signal,
  type WritableSignal,
} from '@angular/core';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { ActiveAgents } from './active-agents';
import type { AgentAttention, AgentDetail, AgentWait, ListedAgent } from './agents.consumes';
import { AGENT_DETAIL } from './agents.operations';

/**
 * The fields shown inside an Agent InfoCard popover (`app-agent-name`, qits-6102): satisfied by
 * both `ListedAgent` (from root `ActiveAgents`, live-updating with zero extra HTTP calls) and
 * `AgentDetail` (lazily fetched via `AGENT_DETAIL` only on popover open when absent from
 * `ActiveAgents`).
 */
export interface AgentPreviewInfo {
  readonly agentId: string;
  readonly name?: string | null;
  readonly displayName?: string | null;
  readonly sessionName?: string | null;
  readonly harness?: string | null;
  readonly kind?: string | null;
  readonly adhoc?: boolean | null;
  readonly leader?: string | null;
  readonly host?: string | null;
  readonly entityId?: string | null;
  readonly entityTitle?: string | null;
  readonly entityStatus?: string | null;
  readonly entityBlocked?: boolean | null;
  readonly state?: string | null;
  readonly runState?: string | null;
  readonly phase?: string | null;
  readonly phaseSince?: string | null;
  readonly activity?: string | null;
  readonly lastActivityAt?: string | null;
  readonly waitingSince?: string | null;
  readonly waitingOn?: string | null;
  readonly waitingOnSince?: string | null;
  readonly blockedAt?: string | null;
  readonly deskAskedAt?: string | null;
  readonly waits?: readonly AgentWait[] | null;
  readonly attention?: AgentAttention | null;
  readonly removal?: AgentDetail['removal'];
}

/** The loading/resolved/error state of one agent's popover preview. */
export type AgentPreviewState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly info: AgentPreviewInfo }
  | { readonly status: 'error'; readonly retryable: boolean };

const UNAVAILABLE: Signal<AgentPreviewState> = signal<AgentPreviewState>({
  status: 'error',
  retryable: false,
}).asReadonly();

/**
 * Resolves live/cached agent details for `<app-agent-name>` popovers (qits-6102):
 *
 * 1. **Fast path (ACTIVE agents — zero extra HTTP calls, live-updating)**: Looks up `agentId` in
 *    root `ActiveAgents` when running in the browser with `QITS_DOMAIN_EVENTS` provided. Because
 *    `Shell` already instantiates `ActiveAgents`, live agents resolve immediately in memory with
 *    their waits, attention, phase and activity.
 * 2. **Lazy fallback (inactive / `OBSOLETE` / `REMOVED` agents, or absent from `ActiveAgents`)**:
 *    Only once a caller actually reads a preview (i.e. when the popover opens) and `ActiveAgents`
 *    is not still loading its initial read, lazily fetches `AGENT_DETAIL` (`getAgent`, already
 *    contracted under `show-agent`), deduplicated and cached per `agentId`.
 */
@Injectable({ providedIn: 'root' })
export class AgentPreviews {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly activeAgents =
    this.browser && inject(QITS_DOMAIN_EVENTS, { optional: true }) ? inject(ActiveAgents) : null;
  private readonly fallback = new Map<string, WritableSignal<AgentPreviewState>>();

  /**
   * Reads the agent's preview reactively (safe inside `computed()`), triggering a lazy
   * `AGENT_DETAIL` fetch only when `ActiveAgents` has settled without naming `agentId`.
   */
  previewOf(agentId: string): AgentPreviewState {
    if (!this.browser || !agentId) {
      return { status: 'error', retryable: false };
    }
    if (this.activeAgents) {
      const listed = this.activeAgents.agents().find((agent) => agent.agentId === agentId);
      if (listed) return { status: 'ready', info: fromListed(listed, agentId) };
      // Wait for ActiveAgents to settle its initial read before falling back to AGENT_DETAIL.
      if (this.activeAgents.resource.isLoading()) return { status: 'loading' };
    }
    return this.fallbackOf(agentId)();
  }

  /** Signal view of {@link previewOf} for direct consumers. */
  of(agentId: string): Signal<AgentPreviewState> {
    if (!this.browser || !agentId) return UNAVAILABLE;
    return computed(() => this.previewOf(agentId));
  }

  /** Retries a failed lazy `AGENT_DETAIL` fetch for `agentId`. */
  retry(agentId: string): void {
    if (!this.browser || !agentId) return;
    const entry = this.fallback.get(agentId);
    if (!entry) return;
    const current = entry();
    if (current.status !== 'error' || !current.retryable) return;
    entry.set({ status: 'loading' });
    void this.fetchDetail(agentId, entry);
  }

  private fallbackOf(agentId: string): Signal<AgentPreviewState> {
    let entry = this.fallback.get(agentId);
    if (!entry) {
      entry = signal<AgentPreviewState>({ status: 'loading' });
      this.fallback.set(agentId, entry);
      // Defer the fetch out of template/computed evaluation, matching `AgentNames` & `AgentHarnesses`.
      queueMicrotask(() => void this.fetchDetail(agentId, entry!));
    }
    return entry.asReadonly();
  }

  private async fetchDetail(
    agentId: string,
    entry: WritableSignal<AgentPreviewState>,
  ): Promise<void> {
    try {
      const { data, error, response } = await AGENT_DETAIL.fetch({ path: { id: agentId } });
      if (data) {
        entry.set({ status: 'ready', info: fromDetail(data, agentId) });
        return;
      }
      const status = response?.status;
      const retryable = status !== 404 && (!!error || !data);
      entry.set({ status: 'error', retryable });
    } catch {
      entry.set({ status: 'error', retryable: true });
    }
  }
}

function fromListed(listed: ListedAgent, fallbackId: string): AgentPreviewInfo {
  return {
    ...listed,
    agentId: listed.agentId ?? fallbackId,
  };
}

function fromDetail(detail: AgentDetail, fallbackId: string): AgentPreviewInfo {
  return {
    ...detail,
    agentId: detail.agentId ?? fallbackId,
  };
}
