import type { Consumed } from '@qits/angular';
import type { GetReleasePreparersResponses } from '../../api/release';

/**
 * What a target's card reads of qits-release's preparers (qits-4253): whose each is (`targetName`),
 * its lease (id, state and why), the release memory it holds, waits for and is limited to, since
 * when it runs, the steps that run or wait there, and the last one that ended there.
 * `RELEASE_PREPARERS` declares this list as its `consumes`, and its pact spec binds exactly these
 * fields. `targetName` is null when the target is gone (or its name is not known): then it is no
 * card's.
 */
export const GET_RELEASE_PREPARERS = [
  'preparers[].targetName',
  'preparers[].leaseId',
  'preparers[].state',
  'preparers[].detail',
  'preparers[].memoryHeldMb',
  'preparers[].memoryAskedMb',
  'preparers[].memoryLimitMb',
  'preparers[].startedAt',
  'preparers[].commands[].stepId',
  'preparers[].commands[].requestQualifiedId',
  'preparers[].commands[].step',
  'preparers[].commands[].state',
  'preparers[].commands[].detail',
  'preparers[].commands[].startedAt',
  'preparers[].lastCommand.requestQualifiedId',
  'preparers[].lastCommand.step',
  'preparers[].lastCommand.state',
  'preparers[].lastCommand.startedAt',
  'preparers[].lastCommand.finishedAt',
] as const;

/** The preparers' answer, cut to what a target's card reads. */
export type ReleasePreparers = Consumed<
  GetReleasePreparersResponses[200],
  typeof GET_RELEASE_PREPARERS
>;

/** One target's preparer. */
export type ReleasePreparer = NonNullable<ReleasePreparers['preparers']>[number];

/** One step that runs or waits in a preparer. */
export type PreparerCommand = NonNullable<ReleasePreparer['commands']>[number];
