import type { ListSwarmServicesResponses } from '../../api/system';
import type { Consumed } from '@qits/angular';

/**
 * What the Components page still reads of qits-system's swarm (`SWARM_SERVICE_STATES`, qits-3653)
 * until qits-5346 removes qits-system: each service's name and replicas, from which a tile shows
 * its repository's service state (`swarmServiceState`).
 */
export const SWARM_SERVICE_NAMES = ['[].name', '[].replicas'] as const;

/** One swarm service, cut to its name and replicas. */
export type SwarmServiceReplicas = Consumed<
  ListSwarmServicesResponses[200],
  typeof SWARM_SERVICE_NAMES
>[number];
