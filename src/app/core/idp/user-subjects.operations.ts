import { qitsOperation } from '@qits/angular';
import { listUserSubjects } from '../../api/idp';
import { IDP_REFUSAL, LIST_USER_SUBJECTS } from './user-subjects.consumes';

/**
 * `USER_SUBJECTS` (qits-2725): every account's subject and username, sorted by username, for the
 * Toggles rule editor's person picker, the Assignee field's users (`app-assignee-picker`,
 * qits-5034), and the names of the people who lead ad-hoc agents
 * (`AdhocLeaders`, qits-4758); `user-subjects.operations.pact.spec.ts` binds it. An admin
 * (a person or an admin agent) or the delivery desk; any other caller is 403, and the editor then offers typing alone.
 */
export const USER_SUBJECTS = qitsOperation({
  provider: 'qits-idp-service',
  operationId: 'listUserSubjects',
  method: 'GET',
  call: listUserSubjects,
  consumes: LIST_USER_SUBJECTS,
  errorConsumes: IDP_REFUSAL,
});
