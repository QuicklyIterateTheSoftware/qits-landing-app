import { qitsOperation, type Consumed } from '@qits/angular';
import { listAllOrphanedWork, type ListAllOrphanedWorkResponses } from '../../api/projects';

/**
 * What the Orphaned tab reads of a project's orphaned work: each item's qualified id and title
 * (its link), its project, its status, the name of its old holder, its last change, and since when the holder is
 * gone (null while the platform has not seen it yet).
 */
export const LIST_ORPHANED_WORK = [
  'entities[].qualifiedId',
  'entities[].projectSlug',
  'entities[].title',
  'entities[].status',
  'entities[].blocked',
  'entities[].assignee',
  'entities[].updatedAt',
  'entities[].holderGoneSince',
] as const;

/** A project's orphaned work, cut to what the tab reads. */
export type OrphanedWorkList = Consumed<
  ListAllOrphanedWorkResponses[200],
  typeof LIST_ORPHANED_WORK
>;

/**
 * The work of the projects that `project` names, or of all, that is assigned to a user or an agent that no longer exists and is not
 * verified or closed yet, the newest change first (`listAllOrphanedWork`, qits-5036, qits-5892). A 503 says that
 * it is not known now. `orphaned-work.operations.pact.spec.ts` binds it.
 */
export const ORPHANED_WORK = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listAllOrphanedWork',
  method: 'GET',
  call: listAllOrphanedWork,
  consumes: LIST_ORPHANED_WORK,
});
