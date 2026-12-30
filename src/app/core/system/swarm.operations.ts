import { qitsOperation } from '@qits/angular';
import { listSwarmServices } from '../../api/system';
import { SWARM_SERVICE_NAMES } from './swarm.consumes';

/**
 * `SWARM_SERVICE_STATES` (qits-3653): `docker service ls` on qits-system, cut to each service's
 * name and replicas, for the Components page's deployment lines (kept until qits-5346).
 */
export const SWARM_SERVICE_STATES = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'listSwarmServices',
  method: 'GET',
  call: listSwarmServices,
  consumes: SWARM_SERVICE_NAMES,
});
