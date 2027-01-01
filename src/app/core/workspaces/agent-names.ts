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
import { ActiveAgentsHandle } from './active-agents';
import type { ListedAgent, NamedAgent } from './agents.consumes';
import { identifierOf } from './agent-labels';
import { NAMED_AGENT } from './agents.operations';

/** What an agent goes by; unknown where the agent names none. */
export interface KnownAgent {
  readonly name: string | undefined;
  /** The name commands use, where `name` is another. */
  readonly identifier?: string;
}

/** An active agent resolved synchronously in memory from `ActiveAgents`. */
export interface ActiveAgentMatch {
  readonly agentId: string;
  readonly known: KnownAgent;
}

/** The most reads under way at a time: a list may name many agents. */
export const AGENT_NAME_READS = 4;

const UNKNOWN: Signal<KnownAgent | undefined> = signal(undefined).asReadonly();

interface AgentEntry {
  readonly signal: Signal<KnownAgent | undefined>;
  readonly resolved: WritableSignal<KnownAgent | undefined>;
  fetched: boolean;
}

/**
 * Agents by their id, as `app-agent-name` shows them (qits-5274, qits-6103): checks root
 * `ActiveAgents` in memory first (zero HTTP calls for live agents), falling back to `getAgent`
 * (`NAMED_AGENT`, which answers a removed agent too), asked once per agent and app life, in the
 * browser only, when a name is first shown, and {@link AGENT_NAME_READS} at a time. An agent is
 * unknown while it is read, and stays so when qits-workspaces does not know it or the read failed.
 *
 * Staleness (qits-1270): active agents follow `ActiveAgents`; fallback `getAgent` reads are never
 * asked again.
 */
@Injectable({ providedIn: 'root' })
export class AgentNames {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly activeAgents = inject(ActiveAgentsHandle);
  private readonly entries = new Map<string, AgentEntry>();
  private readonly waiting: (() => Promise<void>)[] = [];
  private reading = 0;

  /** Looks up an ACTIVE agent in memory by `agentId` (case-insensitive) with zero HTTP calls. */
  activeById(agentId: string): KnownAgent | undefined {
    const target = agentId.toLowerCase();
    if (!this.browser || !target) return undefined;
    const listed = this.activeAgents
      .current()
      ?.agents()
      .find((agent) => agent.agentId?.toLowerCase() === target);
    return listed ? known(listed) : undefined;
  }

  /**
   * Looks up an ACTIVE agent in memory by its `name` or `displayName` with zero HTTP calls.
   * Returns undefined for humans, service principals, or inactive agents.
   */
  findActiveByName(name: string): ActiveAgentMatch | undefined {
    const target = name.trim();
    if (!this.browser || !target) return undefined;
    const listed = this.activeAgents
      .current()
      ?.agents()
      .find((agent) => agent.agentId && (agent.name === target || agent.displayName === target));
    return listed?.agentId ? { agentId: listed.agentId, known: known(listed) } : undefined;
  }

  /** Looks up an ACTIVE agent in memory by the work item (`entityId`) it works on (zero HTTP calls). */
  findActiveByEntity(entityId: string): ActiveAgentMatch | undefined {
    const target = entityId.trim();
    if (!this.browser || !target) return undefined;
    const listed = this.activeAgents
      .current()
      ?.agents()
      .find((agent) => agent.agentId && agent.entityId === target);
    return listed?.agentId ? { agentId: listed.agentId, known: known(listed) } : undefined;
  }

  /** The agent `agentId`; resolves synchronously from `ActiveAgents` when active, else reads once. */
  of(agentId: string): Signal<KnownAgent | undefined> {
    if (!this.browser) return UNKNOWN;
    let entry = this.entries.get(agentId);
    if (!entry) {
      const resolved = signal<KnownAgent | undefined>(undefined);
      const view = computed(() => this.activeById(agentId) ?? resolved());
      entry = { signal: view, resolved, fetched: false };
      this.entries.set(agentId, entry);
    }
    if (!entry.fetched && !this.activeById(agentId)) {
      entry.fetched = true;
      const target = entry;
      this.waiting.push(async () => {
        if (this.activeById(agentId)) return;
        target.resolved.set(await read(agentId));
      });
      // A microtask later: a template asks while it is drawn, where no signal may be set.
      queueMicrotask(() => this.next());
    }
    return entry.signal;
  }

  private next(): void {
    if (this.reading >= AGENT_NAME_READS) return;
    const read = this.waiting.shift();
    if (!read) return;
    this.reading++;
    void read().finally(() => {
      this.reading--;
      this.next();
    });
  }
}

async function read(agentId: string): Promise<KnownAgent | undefined> {
  try {
    // eslint-disable-next-line app/failed-read-says-so -- the agent stays unknown, as one without a name does
    const { data } = await NAMED_AGENT.fetch({ path: { id: agentId } });
    return data && known(data);
  } catch {
    return undefined;
  }
}

/** An agent of a work item has no name of its own: it is the item's. */
function known(
  agent: Pick<NamedAgent | ListedAgent, 'name' | 'displayName' | 'entityId'>,
): KnownAgent {
  const { name, displayName, entityId } = agent;
  return {
    name: displayName || name || (entityId ? `${entityId}'s agent` : undefined),
    identifier: identifierOf(agent),
  };
}
