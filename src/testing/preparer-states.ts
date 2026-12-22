/**
 * The qits-release provider states the preparer block's specs read (qits-4253), named once for the
 * plain, pact and browser specs. Both record the target `lab` has in qits-system's states.
 */

/** A preparer that holds 1000 MB and waits for more: one step runs there, one waits. */
export const BUSY_PREPARER = 'a release preparer with a command running and one waiting';

/** An idle preparer whose last step succeeded, then one whose target is gone. */
export const IDLE_PREPARER = 'an idle release preparer and one whose target is gone';
