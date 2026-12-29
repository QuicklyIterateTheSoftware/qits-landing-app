import { qitsOperation } from '@qits/angular';
import {
  cancelNewFrontDeskConversation,
  chooseFrontDeskHarness,
  getFrontDeskConversation,
  listDeskTriggerMessages,
  requestNewFrontDeskConversation,
} from '../../api/projects';
import { DESK_CONVERSATION_READS, DESK_REFUSAL } from './desk-conversation.consumes';
import { LIST_DESK_TRIGGER_MESSAGES } from './desk-triggers.consumes';

/**
 * qits-projects' delivery desk reads declared as operations (qits-2145), for the Desk page, which
 * reads through `qitsResource` in place of the former `DeskTriggersStore` (qits-2146);
 * `desk.operations.pact.spec.ts` binds each with the same provider, operationId and `consumes`.
 */

/**
 * The messages a project's delivery desk was sent by its desk triggers (epic qits-1604),
 * newest `openedAt` first: every window's state, delivery bookkeeping and the lines it collected.
 */
export const DESK_TRIGGER_MESSAGES = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listDeskTriggerMessages',
  method: 'GET',
  call: listDeskTriggerMessages,
  consumes: LIST_DESK_TRIGGER_MESSAGES,
});

/**
 * The desk's conversation (qits-5859): what runs, what the next one runs, and what an open request
 * for a new one waits for. qits-projects answers it without the desk. Each write below answers the
 * same, and takes qits:admin, qits:admin-agent or qits:desk-admin (403).
 */
export const DESK_CONVERSATION = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'getFrontDeskConversation',
  method: 'GET',
  call: getFrontDeskConversation,
  consumes: DESK_CONVERSATION_READS,
});

/** Asks for a new, empty conversation: once nothing is interrupted, or at once with `force`. */
export const DESK_CONVERSATION_NEW = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'requestNewFrontDeskConversation',
  method: 'POST',
  call: requestNewFrontDeskConversation,
  consumes: DESK_CONVERSATION_READS,
  errorConsumes: DESK_REFUSAL,
});

/** Takes the open request back: the desk keeps its conversation. */
export const DESK_CONVERSATION_KEEP = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'cancelNewFrontDeskConversation',
  method: 'DELETE',
  call: cancelNewFrontDeskConversation,
  consumes: DESK_CONVERSATION_READS,
  errorConsumes: DESK_REFUSAL,
});

/** Sets the harness of the desk's next conversation; it ends nothing. */
export const DESK_HARNESS_CHOOSE = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'chooseFrontDeskHarness',
  method: 'PUT',
  call: chooseFrontDeskHarness,
  consumes: DESK_CONVERSATION_READS,
  errorConsumes: DESK_REFUSAL,
});
