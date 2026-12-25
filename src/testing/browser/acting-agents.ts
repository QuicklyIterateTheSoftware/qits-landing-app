import type { HttpTestingController } from '@angular/common/http/testing';
import type { AgentDto } from '../../app/api/workspaces';
import { goldenMaster } from './golden-master';

/**
 * Two agents of qits-workspaces' recordings that acted on a release request (qits-5274): the
 * standing `developer`, and the one of the work item `contract-00000001-9`. No recording of
 * qits-release names one of them on a request, so `release-requests.ts` puts their ids there.
 */
const STATES = {
  standing: 'a running standing agent',
  onItem: 'an agent with a saved prompt draft',
} as const;

/** The recorded answer of `getAgent` for `agent`. */
export const actingAgent = (agent: keyof typeof STATES): Promise<AgentDto> =>
  goldenMaster<AgentDto>(STATES[agent], 'getAgent', 'qits-workspaces');

/** Answers the one read each of the shown `agents` causes. */
export async function answerActingAgents(
  http: HttpTestingController,
  agents: readonly (keyof typeof STATES)[] = ['standing', 'onItem'],
): Promise<void> {
  for (const name of agents) {
    const agent = await actingAgent(name);
    http.expectOne(`/workspaces/api/agents/${agent.agentId}`).flush(agent);
  }
}
