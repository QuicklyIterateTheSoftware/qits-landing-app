import type { GoldenMasters } from '@qits/angular/testing';
import { isRecorded } from './golden-masters';

/**
 * The doors that read several projects at once, or all (qits-5892), each with the door of one project
 * that records the same answer: the provider serves both from the same rows. `query` is what the app
 * always asks for; `list` says whether the door takes `project` (a single request or step does not).
 */
const DOORS: Readonly<
  Record<
    string,
    {
      readonly from: string;
      readonly list: boolean;
      readonly query?: Readonly<Record<string, string>>;
    }
  >
> = {
  listWork: { from: 'listProjectWork', list: true, query: { order: 'tree' } },
  listAllOrphanedWork: { from: 'listOrphanedWork', list: true },
  listAllWrapperClosings: { from: 'listWrapperClosings', list: true },
  listReleaseRequests: { from: 'listProjectReleaseRequests', list: true },
  listPlacesOfReleaseRequests: { from: 'listProjectReleaseRequestPlaces', list: true },
  getReleaseRequestByRef: { from: 'getProjectReleaseRequest', list: false },
  listReleaseSteps: { from: 'listProjectReleaseSteps', list: true },
  getReleaseStep: { from: 'getProjectReleaseStep', list: false },
  listFlakyTests: { from: 'listProjectFlakyTests', list: true },
};

/**
 * `masters` with the merged doors ({@link DOORS}) in the states that record one project's: the
 * recorded request moved to the merged door, asking for the state's project alone (`project` takes an
 * id as well as a slug, and a state names its project by id), and the recorded answer. So every
 * state a page is drawn in is checked at the door the page reads. The providers record the merged
 * doors themselves in a state of two projects, from their qits-5892 releases on. What these answer
 * beyond the old doors (`projectSlug` of a flaky test) is bound there only.
 */
export function mergedDoors(masters: GoldenMasters): GoldenMasters {
  // A state that records the merged door alone (several projects' work) answers as it is.
  const doorOf = (state: string, operationId: string) => {
    const door = DOORS[operationId];
    return door && isRecorded(state, door.from, masters) ? door : undefined;
  };
  const oldOf = (state: string, operationId: string) =>
    doorOf(state, operationId)?.from ?? operationId;
  return {
    operation: (state, operationId) => {
      const door = doorOf(state, operationId);
      if (!door) return masters.operation(state, operationId);
      const op = masters.operation(state, door.from);
      return {
        ...op,
        operationId,
        path: op.path.replace('/projects/{projectId}/', '/'),
        query: door.list ? { ...door.query, ...op.query, project: '{projectId}' } : { ...op.query },
      };
    },
    body: (state, operationId) => masters.body(state, oldOf(state, operationId)),
    text: (state, operationId) => masters.text(state, oldOf(state, operationId)),
  };
}
