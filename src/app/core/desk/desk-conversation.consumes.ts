import type { Consumed } from '@qits/angular';
import type { GetFrontDeskConversationResponses } from '../../api/projects';

/**
 * What the section "The desk" of the Desk page (qits-5859) reads from qits-projects: the same of the
 * read and of every write, as each answers the desk as it is then. The operations in
 * `desk.operations.ts` declare it as their `consumes`, and `desk-conversation.operations.pact.spec.ts` binds it.
 */
export const DESK_CONVERSATION_READS = [
  'sessionId',
  'since',
  'newConversationEvery',
  'nextDueAt',
  'request.askedAt',
  'request.askedBy',
  'request.waitsForText',
  'request.forced',
  'request.ended',
  'harness',
  'model',
  'effort',
  'state',
  'startRefusal',
  'nextHarness',
  'nextModel',
  'nextEffort',
  'nextHarnessChosen',
  'nextHarnessRefusal',
  'harnesses[].harness',
  'harnesses[].displayName',
  'harnesses[].usable',
  'harnesses[].refusal',
  'harnesses[].quotaUsedUp.resetsAt',
  'harnesses[].quotaUsedUp.window',
  'harnesses[].model',
  'harnesses[].effort',
] as const;

/** What a refusal says: the service's own words, and the refusal's name where it has one. */
export const DESK_REFUSAL = ['message', 'error'] as const;

/** The desk's conversation, cut to what the page reads. */
export type DeskConversationView = Consumed<
  GetFrontDeskConversationResponses[200],
  typeof DESK_CONVERSATION_READS
>;

/** The open request for a new desk. */
export type DeskRequest = NonNullable<DeskConversationView['request']>;

/** A harness that the next desk can run. */
export type DeskHarnessOption = DeskConversationView['harnesses'][number];
