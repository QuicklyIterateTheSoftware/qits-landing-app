import { qitsOperation } from '@qits/angular';
import { listAgentSessions } from '../../api/workspace-daemon';
import { listAgentSessions as listRoomAgentSessions } from '../../api/workspaces';
import { LIST_AGENT_SESSIONS, LIST_ROOM_AGENT_SESSIONS } from './room-sessions.consumes';

/**
 * The project desk's daemon (qits-workspace-daemon, epic qits-770; unified in qits-4214) as the
 * refinement room reads it
 * (qits-3089): its doors are the container proxy's own paths on qits-projects' origin
 * (`/projects/container/{projectId}/…`, the room's `deskBase`), so the call names qits-projects'
 * origin (`baseUrl`, in the params). `room-sessions.operations.pact.spec.ts` binds it.
 *
 * The session lineage of every session the desk ran, roots first, forks nested under their
 * origin; the room shows those it ran for the room (`sessionsOfKey`).
 */
export const ROOM_SESSION_TREE = qitsOperation({
  provider: 'qits-workspace-daemon',
  operationId: 'listAgentSessions',
  method: 'GET',
  call: listAgentSessions,
  consumes: LIST_AGENT_SESSIONS,
});

/**
 * The sessions of the room's agent while qits-workspaces runs it (qits-4855, the room's `agentId`).
 * They are the room's own already.
 */
export const ROOM_AGENT_SESSIONS = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'listAgentSessions',
  method: 'GET',
  call: listRoomAgentSessions,
  consumes: LIST_ROOM_AGENT_SESSIONS,
});
