import { qitsOperation } from '@qits/angular';
import { listAgentSessions } from '../../api/workspaces';
import { LIST_ROOM_AGENT_SESSIONS } from './room-sessions.consumes';

/**
 * The sessions of the refinement room's agent (qits-3089), which qits-workspaces runs (qits-4855,
 * the room's `agentId`): all are the room's own. `room-sessions.operations.pact.spec.ts`
 * binds it.
 */
export const ROOM_AGENT_SESSIONS = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'listAgentSessions',
  method: 'GET',
  call: listAgentSessions,
  consumes: LIST_ROOM_AGENT_SESSIONS,
});
