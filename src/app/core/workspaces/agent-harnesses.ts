import { isPlatformBrowser } from '@angular/common';
import {
  assertInInjectionContext,
  computed,
  inject,
  Injectable,
  Injector,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { ActiveAgents } from './active-agents';
import { AGENT_DETAIL } from './agents.operations';

const UNKNOWN: Signal<string | null> = signal<string | null>(null).asReadonly();

/**
 * Resolves an agent's harness (`'AGY'`, `'CLAUDE'`, etc.) by `agentId` for Voice Live button
 * gating (qits-6046):
 *
 * 1. Checks the root `ActiveAgents` cache first (zero extra HTTP requests for already-listed
 *    agents).
 * 2. When `ActiveAgents` has settled without naming `agentId` (e.g. a newly started agent),
 *    falls back once to `AGENT_DETAIL` (`getAgent`, already contracted — no new Pact needed).
 */
@Injectable({ providedIn: 'root' })
export class AgentHarnesses {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly activeAgents =
    this.browser && inject(QITS_DOMAIN_EVENTS, { optional: true }) ? inject(ActiveAgents) : null;
  private readonly fallback = new Map<string, Signal<string | null>>();

  /** Reads the agent's harness reactively (safe to call inside `computed()`), or null if unknown. */
  harnessOf(agentId: string): string | null {
    if (!this.browser || !agentId) return null;
    if (this.activeAgents) {
      const listed = this.activeAgents.agents().find((agent) => agent.agentId === agentId);
      if (listed?.harness) return listed.harness;
      // Wait for ActiveAgents to finish its initial read before issuing a fallback getAgent call.
      if (this.activeAgents.resource.isLoading()) return null;
    }
    return this.fallbackOf(agentId)();
  }

  /** Signal view of {@link harnessOf} for direct consumers. */
  of(agentId: string): Signal<string | null> {
    if (!this.browser || !agentId) return UNKNOWN;
    return computed(() => this.harnessOf(agentId));
  }

  private fallbackOf(agentId: string): Signal<string | null> {
    let entry = this.fallback.get(agentId);
    if (!entry) {
      const resolved = signal<string | null>(null);
      entry = resolved.asReadonly();
      this.fallback.set(agentId, entry);
      // Defer the fetch out of template/computed evaluation, matching `AgentNames`.
      queueMicrotask(() => void readHarness(agentId).then((harness) => resolved.set(harness)));
    }
    return entry;
  }
}

async function readHarness(agentId: string): Promise<string | null> {
  try {
    // eslint-disable-next-line app/failed-read-says-so -- unknown harness simply hides the Voice Live button
    const { data } = await AGENT_DETAIL.fetch({ path: { id: agentId } });
    return data?.harness ?? null;
  } catch {
    return null;
  }
}

/**
 * Reactive harness signal for an agent web terminal host (qits-6046).
 *
 * When `knownHarness` already knows the active agent's harness (e.g. `AgentTerminalPage`'s
 * `OPEN_AGENT` while viewing its initial agent), returns it directly without instantiating
 * `ActiveAgents` or issuing any HTTP requests. Otherwise resolves via {@link AgentHarnesses}
 * (`ActiveAgents` first, `AGENT_DETAIL` fallback).
 */
export function useAgentHarness(options: {
  readonly activeAgentId: () => string | null;
  readonly knownHarness?: () => string | null | undefined;
}): Signal<string | null> {
  assertInInjectionContext(useAgentHarness);
  const browser = isPlatformBrowser(inject(PLATFORM_ID));
  const injector = inject(Injector);
  let harnesses: AgentHarnesses | null = null;

  return computed(() => {
    if (!browser) return null;
    const id = options.activeAgentId();
    if (!id) return null;
    const known = options.knownHarness?.();
    if (known) return known;
    harnesses ??= untracked(() => injector.get(AgentHarnesses));
    return harnesses.harnessOf(id);
  });
}
