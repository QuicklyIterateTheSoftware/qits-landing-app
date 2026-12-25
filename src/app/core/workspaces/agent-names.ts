import { isPlatformBrowser } from '@angular/common';
import { inject, Injectable, PLATFORM_ID, signal, type Signal } from '@angular/core';
import type { NamedAgent } from './agents.consumes';
import { NAMED_AGENT } from './agents.operations';

/** What an agent goes by, and the project its page is in; each unknown where the agent names none. */
export interface KnownAgent {
  readonly name: string | undefined;
  readonly project: string | undefined;
}

/** The most reads under way at a time: a list may name many agents. */
export const AGENT_NAME_READS = 4;

const UNKNOWN: Signal<KnownAgent | undefined> = signal(undefined).asReadonly();

/**
 * Agents by their id, as `app-agent-name` shows them (qits-5274): `getAgent`, which answers a removed
 * agent too, asked once per agent and app life, in the browser only, when a name is first shown, and
 * {@link AGENT_NAME_READS} at a time. An agent is unknown while it is read, and stays so when
 * qits-workspaces does not know it or the read failed.
 *
 * Staleness (qits-1270): nothing is read again. An agent keeps its name and its project.
 */
@Injectable({ providedIn: 'root' })
export class AgentNames {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly agents = new Map<string, Signal<KnownAgent | undefined>>();
  private readonly waiting: (() => Promise<void>)[] = [];
  private reading = 0;

  /** The agent `agentId`; undefined until it is known. */
  of(agentId: string): Signal<KnownAgent | undefined> {
    if (!this.browser) return UNKNOWN;
    let agent = this.agents.get(agentId);
    if (!agent) {
      const known = signal<KnownAgent | undefined>(undefined);
      agent = known.asReadonly();
      this.agents.set(agentId, agent);
      this.waiting.push(async () => known.set(await read(agentId)));
      // A microtask later: a template asks while it is drawn, where no signal may be set.
      queueMicrotask(() => this.next());
    }
    return agent;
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
    const { data } = await NAMED_AGENT.fetch({ path: { id: agentId } });
    return data && known(data);
  } catch {
    return undefined;
  }
}

/** An agent of a work item has no name of its own: it is the item's, and in the item's project. */
function known({ name, entityId, projectSlug, repositoryProjectSlug }: NamedAgent): KnownAgent {
  return {
    name: name || (entityId ? `${entityId}'s agent` : undefined),
    project: projectSlug || repositoryProjectSlug || entityId?.replace(/-\d+$/, '') || undefined,
  };
}
