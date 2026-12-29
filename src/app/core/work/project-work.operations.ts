import { qitsOperation } from '@qits/angular';
import { listWork } from '../../api/projects';
import { LIST_PROJECT_WORK } from './work.consumes';

/**
 * qits-projects' read of the projects' work as the work section makes it (qits-2146), in place
 * of `WorkStore`: the planning tree every work page draws.
 * `project-work.operations.pact.spec.ts` binds it with the same provider, operationId and `consumes` as `WorkStore`'s pact spec did (its interactions moved there unchanged). The moves
 * (`MOVE_WORK`) are `work.operations.ts`'.
 */

/**
 * The planning tree of the projects that `project` names, or of all (`listWork` with `order=tree`,
 * qits-5892: one read, however many projects), as the work section reads it (`SelectedWork`):
 * each entity's id, qualified id, title, archetype, status, parent, priority and needs
 * (`LIST_PROJECT_WORK`). Narrowed by a query (`OPEN_WORK_QUERIES`, qits-5108) outside the Archive;
 * the whole tree, unfiltered, only while a page wants the closed items.
 */
export const PROJECT_WORK = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listWork',
  method: 'GET',
  call: listWork,
  consumes: LIST_PROJECT_WORK,
});
