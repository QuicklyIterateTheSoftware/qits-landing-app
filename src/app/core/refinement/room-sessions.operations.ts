import { qitsOperation } from '@qits/angular';
import { listAgentSessions } from '../../api/projects-daemon';
import { LIST_AGENT_SESSIONS } from './room-sessions.consumes';

/**
 * The project desk's daemon (qits-workspace-daemon, epic qits-770; unified in qits-4214) as the
 * refinement room reads it
 * (qits-3089): its doors are the container proxy's own paths on qits-projects' origin
 * (`/projects/container/{projectId}/…`, the room's `deskBase`), so the generated client calls
 * qits-projects' origin. `room-sessions.operations.pact.spec.ts` binds it.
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
