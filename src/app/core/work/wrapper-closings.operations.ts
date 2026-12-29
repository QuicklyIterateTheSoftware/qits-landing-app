import { qitsOperation } from '@qits/angular';
import { listAllWrapperClosings } from '../../api/projects';
import { LIST_WRAPPER_CLOSINGS } from './work.consumes';

/**
 * Where each VERIFIED ticket of the projects that `project` names, or of all, stands on its way to
 * DONE (`listAllWrapperClosings`,
 * qits-1873; qits-2146, in place of `WrapperClosingsStore`). `wrapper-closings.operations.pact.spec.ts`
 * binds it.
 */
export const WRAPPER_CLOSINGS = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listAllWrapperClosings',
  method: 'GET',
  call: listAllWrapperClosings,
  consumes: LIST_WRAPPER_CLOSINGS,
});
