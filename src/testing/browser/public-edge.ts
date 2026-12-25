import { recorded } from '@qits/angular/testing/browser';
import { PUBLIC_EDGES, type PublicEdgeCase } from '../public-edge';

/**
 * An answer of `getPublicEdge` for a browser spec (qits-5261), registered as a recording. It starts
 * from no recording of qits-deployments, so it names no state, and the route ledger leaves it out. It
 * goes, for `goldenMaster(…)`, once qits-deployments' golden masters hold the operation.
 */
export const publicEdgeAnswer = (name: PublicEdgeCase) =>
  recorded(PUBLIC_EDGES[name], {
    provider: 'qits-deployments-goservice',
    operationId: 'getPublicEdge',
  });
