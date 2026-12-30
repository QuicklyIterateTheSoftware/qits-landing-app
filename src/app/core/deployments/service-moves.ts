import { QitsApiError } from '@qits/angular';
import type { MoveAnswer, ServiceMove } from './deployments.consumes';

/**
 * The words of a service's move to another node (qits-5941), from qits-deployments' answers. Pure: the
 * page only draws them.
 */

/** Who may move a service, or ask whether it could (`moveApplication`). */
export const MOVE_ROLES = [
  'qits:admin',
  'qits:admin-agent',
  'qits:desk-admin',
  'qits:desk',
] as const;

type Nodes = Pick<ServiceMove, 'from' | 'to'>;

/** The steps of a move that goes well, in order; `done` is its end. */
const STEPS: readonly {
  readonly step: ServiceMove['step'];
  readonly label: (move: Nodes) => string;
}[] = [
  { step: 'checking', label: ({ to }) => `Check that it can run on ${to}` },
  { step: 'starting', label: ({ to }) => `Start a second copy on ${to}` },
  { step: 'testing', label: () => 'Test the new copy' },
  { step: 'switching', label: () => 'Send callers to the new copy' },
  { step: 'draining', label: () => 'Wait until nobody uses the old address' },
  { step: 'ending', label: ({ from }) => `End the old copy on ${from}` },
];

/** One line of the steps. */
export interface MoveStepLine {
  readonly label: string;
  readonly state: 'done' | 'now' | 'next';
}

/** The steps with the one that runs now; empty once the move goes back or is over. */
export function moveSteps(move: Nodes & Pick<ServiceMove, 'step'>): readonly MoveStepLine[] {
  const now = STEPS.findIndex(({ step }) => step === move.step);
  if (now < 0) return [];
  return STEPS.map(({ label }, at) => ({
    label: label(move),
    state: at < now ? 'done' : at === now ? 'now' : 'next',
  }));
}

/**
 * What a move does on its way back, null on the way there. A move does not go through each of these: it
 * can jump to `removing`.
 */
export function wayBack(move: Nodes & Pick<ServiceMove, 'step'>): string | null {
  switch (move.step) {
    case 'switching-back':
      return 'Callers are sent back to the old copy.';
    case 'draining-back':
      return 'It waits until nobody uses the address of the new copy.';
    case 'removing':
      return `The new copy on ${move.to} is being removed.`;
    default:
      return null;
  }
}

/** Whether the move is not over. */
export const isMoving = (move: Pick<ServiceMove, 'step'>): boolean => move.step !== 'done';

/** The newest move of the service with this name in Docker; the list is newest first. */
export function moveOf(service: string, moves: readonly ServiceMove[]): ServiceMove | undefined {
  return moves.find((move) => move.service === service);
}

/** Whether a failed move is still news: nobody has changed the service since. */
export function isNews(move: Pick<ServiceMove, 'since'>, requestedAt: string | undefined): boolean {
  return !move.since || !requestedAt || Date.parse(requestedAt) <= Date.parse(move.since);
}

/** What the deployer said of one node: the service can move there, is there already, or why not. */
export type NodeAnswer =
  | { readonly kind: 'fits' }
  | { readonly kind: 'here' }
  | { readonly kind: 'refused'; readonly why: string };

/** The answer to a check that was not refused. */
export function nodeAnswer(answer: Pick<MoveAnswer, 'step'>): NodeAnswer {
  return { kind: answer.step === 'done' ? 'here' : 'fits' };
}

/** The one reason why no node can have the service, when it is the same for all of them; else null. */
export function sameRefusal(answers: readonly NodeAnswer[]): string | null {
  const others = answers.filter((answer) => answer.kind !== 'here');
  const [first] = others;
  if (others.length < 2 || first?.kind !== 'refused') return null;
  return others.every((each) => each.kind === 'refused' && each.why === first.why)
    ? first.why
    : null;
}

/** Why a check or a move was refused: the deployer's own words, else what the status says. */
export function moveRefusal(
  status: number | undefined,
  message: string | null | undefined,
): string {
  if (!status) return 'The deployer could not be reached.';
  if (status === 403) {
    return 'Moving a service needs qits:admin, qits:admin-agent, qits:desk-admin or qits:desk.';
  }
  return message || `The deployer refused it (${status}).`;
}

/** {@link moveRefusal} of what a write threw. */
export function thrownMoveRefusal(error: unknown): string {
  if (!(error instanceof QitsApiError)) return moveRefusal(undefined, null);
  return moveRefusal(error.status, (error.error as { message?: string } | undefined)?.message);
}
