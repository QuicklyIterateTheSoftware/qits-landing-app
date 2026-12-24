/**
 * The qits-release provider states the preparer block's specs read (qits-4253), named once for the
 * plain, pact and browser specs. Both record the preparer of `lab`, the
 * target of qits-system's recordings (older ones call it `workstation`).
 */

/** A preparer that holds 1000 MB and waits for more: one step runs there, one waits. */
export const BUSY_PREPARER = 'a release preparer with a command running and one waiting';

/** An idle preparer whose last step succeeded, then one whose target is gone. */
export const IDLE_PREPARER = 'an idle release preparer and one whose target is gone';

/**
 * A recorded answer with its first preparer on the target `name`: a card finds its preparer by the
 * target's name, and older recordings call it `workstation` where qits-system's say `lab`.
 */
export function onTarget<T extends { readonly preparers?: readonly object[] }>(
  answer: T,
  name = 'lab',
): T {
  const [own, ...others] = answer.preparers ?? [];
  return { ...answer, preparers: [{ ...own, targetName: name }, ...others] };
}
