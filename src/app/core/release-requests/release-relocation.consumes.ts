import type { RelocateReleaseRequestResponses } from '../../api/release';
import type { Consumed } from '@qits/angular';

/**
 * What the Move button reads of qits-release's `relocateReleaseRequest` (qits-3964): the node the
 * request leaves, the node it goes to, whether the move waits for the step that runs, and the
 * service's sentence. `RELOCATE_RELEASE` declares this list as its `consumes`, and its pact spec
 * binds exactly these fields.
 */
export const RELOCATE_RELEASE_REQUEST = ['from', 'to', 'waitsForStep', 'detail'] as const;

/** The move's answer, cut to what the button reads. */
export type ReleaseRelocation = Consumed<
  RelocateReleaseRequestResponses[202],
  typeof RELOCATE_RELEASE_REQUEST
>;
