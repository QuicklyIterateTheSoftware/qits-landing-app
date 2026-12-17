/**
 * An idea status's chip tone (`ui-chip`'s `tone`): DONE is done, QUEUED has work under way, and
 * PLANNED (or an unknown status) waits for work.
 */
export function ideaStatusTone(status: string | undefined): 'ok' | 'waiting' | 'neutral' {
  if (status === 'DONE') return 'ok';
  if (status === 'QUEUED') return 'waiting';
  return 'neutral';
}

/**
 * What names an idea in an address and on screen (qits-3611): its logical id (`<project slug>-i-<n>`,
 * `qualifiedId`), or its id where the answer carries none. Every idea door takes either, so an old
 * address by id still opens the idea.
 */
export function ideaRef(
  idea: { readonly id?: string | null; readonly qualifiedId?: string | null } | null | undefined,
): string {
  return idea?.qualifiedId || idea?.id || '';
}
