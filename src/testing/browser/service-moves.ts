import { recorded } from '@qits/angular/testing/browser';
import type { ListDeploymentsResponses, ListMovesResponses } from '../../app/api/deployments';
import type { ListServicesResponses } from '../../app/api/nodes';
import { goldenMaster } from './golden-master';

/**
 * A service of nodes-control's recordings that moves to another node, for the page of a service
 * (qits-5941). qits-deployments and nodes-control record on their own, so neither names a service of the
 * other: each answer here is a recorded one with the name (or the id) of the service changed.
 */

/** The service of nodes-control's recordings, and the page of its new copy. */
export const MOVED_SERVICE = 'dev-example';
export const NEW_COPY = '00000000-0000-4000-8000-000000000009';

/** The tier's deployments, of which the newest runs as {@link MOVED_SERVICE}. */
export async function deployedAsAnswer() {
  const state = 'the deployments of an environment asked for by its name';
  const operationId = 'listDeployments';
  const answer = await goldenMaster<ListDeploymentsResponses[200]>(
    state,
    operationId,
    'qits-deployments',
  );
  const deployments = answer.deployments?.map((each) => ({
    ...each,
    containerName: MOVED_SERVICE,
  }));
  return recorded(
    { ...answer, deployments },
    { provider: 'qits-deployments-goservice', state, operationId },
  );
}

/** The recorded moves, with the one of `service` as that of {@link MOVED_SERVICE}. */
export async function movesOfAnswer(service: string) {
  const state = 'services that were moved';
  const operationId = 'listMoves';
  const answer = await goldenMaster<ListMovesResponses[200]>(
    state,
    operationId,
    'qits-deployments',
  );
  const moves = answer.moves.map((move) =>
    move.service === service ? { ...move, service: MOVED_SERVICE } : move,
  );
  return recorded({ moves }, { provider: 'qits-deployments-goservice', state, operationId });
}

/** The services once the old copy is gone: the recorded one, by the id of the new copy. */
export async function newCopyAnswer() {
  const state = 'a service that was taken over, asked by an admin';
  const operationId = 'listServices';
  const [service] = await goldenMaster<ListServicesResponses[200]>(
    state,
    operationId,
    'nodes-control',
  );
  return recorded([{ ...service, id: NEW_COPY }], {
    provider: 'nodes-control-goservice',
    state,
    operationId,
  });
}
