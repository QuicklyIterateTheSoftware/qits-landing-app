import { qitsOperation, type Consumed } from '@qits/angular';
import { listOrphanedWork, type ListOrphanedWorkResponses } from '../../api/projects';

/**
 * What the Orphaned tab reads of a project's orphaned work: each item's id, qualified id and title
 * (its link), its status, the name of its old holder, its last change, and since when the holder is
 * gone (null while the platform has not seen it yet).
 */
export const LIST_ORPHANED_WORK = [
  'entities[].id',
  'entities[].qualifiedId',
  'entities[].title',
  'entities[].status',
  'entities[].assignee',
  'entities[].updatedAt',
  'entities[].holderGoneSince',
] as const;

/** A project's orphaned work, cut to what the tab reads. */
export type OrphanedWorkList = Consumed<ListOrphanedWorkResponses[200], typeof LIST_ORPHANED_WORK>;

/**
 * A project's work that is assigned to a user or an agent that no longer exists and is not
 * verified or closed yet, the newest change first (`listOrphanedWork`, qits-5036). A 503 says that
 * it is not known now. `orphaned-work.operations.pact.spec.ts` binds it.
 */
export const ORPHANED_WORK = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listOrphanedWork',
  method: 'GET',
  call: listOrphanedWork,
  consumes: LIST_ORPHANED_WORK,
});
