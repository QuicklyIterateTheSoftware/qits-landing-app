import { formatBytes } from '$core/artifacts/artifact-listings';
import type { ChipTone } from '$ui/components/chip/chip';
import type { MemoryLimitDecision } from './maintenance.consumes';

/**
 * What the component page's Memory card (qits-3831) makes of qits-maintenance's memory-limit
 * decisions: the decision as a word and a tone, the sentence that explains it, and the headroom
 * between the declared limit and the window's working-set peak.
 */

/** A figure that is not there: no limit declared, or no history measured. */
export const NO_FIGURE = '—';

/**
 * The decision in a few words: `Raise to 384m`, `Lower to 128m`, `Keep 256m`, `Held at 256m` (a
 * held move proposes nothing: what holds it is in {@link decisionWhy}).
 */
export function decisionLabel(
  decision: Pick<MemoryLimitDecision, 'reason' | 'proposed' | 'current'>,
): string {
  const { reason, proposed, current } = decision;
  switch (reason) {
    case 'RAISE_OOM':
    case 'RAISE_SQUEEZED':
    case 'RAISE_PEAK':
    case 'RAISE_FLOOR':
      return proposed ? `Raise to ${proposed}` : 'Raise';
    case 'LOWER':
      return proposed ? `Lower to ${proposed}` : 'Lower';
    case 'KEEP':
      return current ? `Keep ${current}` : 'Keep';
    case 'HELD_GATE':
    case 'HELD_BUDGET':
      return current ? `Held at ${current}` : 'Held';
    case 'NO_LIMIT':
      return 'No limit declared';
    case 'NO_HISTORY':
      return 'No history yet';
    case 'DISABLED':
      return 'Opted out';
    default:
      return reason ?? NO_FIGURE;
  }
}

/** The decision's tone: an OOM kill is a failure, any other raise or a hold waits, a lowering is fine. */
export function decisionTone(reason: MemoryLimitDecision['reason']): ChipTone {
  switch (reason) {
    case 'RAISE_OOM':
      return 'failed';
    case 'RAISE_SQUEEZED':
    case 'RAISE_PEAK':
    case 'RAISE_FLOOR':
    case 'HELD_GATE':
    case 'HELD_BUDGET':
      return 'waiting';
    case 'LOWER':
    case 'KEEP':
      return 'ok';
    default:
      return 'neutral';
  }
}

/**
 * Why: a held decision says what holds it (`held because …`, the rule's sentence when the service
 * names nothing); any other says the rule's own sentence.
 */
export function decisionWhy(
  decision: Pick<MemoryLimitDecision, 'reason' | 'heldBecause' | 'explanation'>,
): string {
  const held = decision.reason === 'HELD_GATE' || decision.reason === 'HELD_BUDGET';
  if (held && decision.heldBecause) return `held because ${decision.heldBecause}`;
  return decision.explanation ?? '';
}

/** A byte figure in binary units (`240 MiB`), signed when below zero; `—` when there is none. */
export function memoryFigure(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return NO_FIGURE;
  return bytes < 0 ? `−${formatBytes(-bytes)}` : formatBytes(bytes);
}

/** The headroom's share of the declared limit, in whole percent; null without both figures. */
export function headroomPercent(
  decision: Pick<MemoryLimitDecision, 'headroomBytes' | 'currentBytes'>,
): number | null {
  const { headroomBytes, currentBytes } = decision;
  if (headroomBytes === null || headroomBytes === undefined) return null;
  if (!currentBytes) return null;
  return Math.round((headroomBytes / currentBytes) * 100);
}

/** The headroom as shown: `16.0 MiB (6%)`, or `—`. */
export function headroomLabel(
  decision: Pick<MemoryLimitDecision, 'headroomBytes' | 'currentBytes'>,
): string {
  const figure = memoryFigure(decision.headroomBytes);
  const percent = headroomPercent(decision);
  if (percent === null) return figure;
  return `${figure} (${percent < 0 ? `−${-percent}` : percent}%)`;
}

/** Below this share of the limit the headroom is drawn as tight (the rule adds 10% to the peak). */
export const TIGHT_HEADROOM_PERCENT = 10;

/** The headroom's text colour: danger below zero, warning when tight, plain otherwise. */
export function headroomClass(
  decision: Pick<MemoryLimitDecision, 'headroomBytes' | 'currentBytes'>,
): string {
  const percent = headroomPercent(decision);
  if (percent === null) return 'text-fg';
  if (percent < 0) return 'text-danger-strong';
  return percent < TIGHT_HEADROOM_PERCENT ? 'text-warning-strong' : 'text-fg';
}

/** The decisions in the card's order: by application. */
export function byApplication(decisions: readonly MemoryLimitDecision[]): MemoryLimitDecision[] {
  return [...decisions].sort((a, b) => (a.application ?? '').localeCompare(b.application ?? ''));
}
