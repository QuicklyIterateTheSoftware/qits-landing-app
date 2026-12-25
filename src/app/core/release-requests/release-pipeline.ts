import type {
  ReleaseAutomation,
  ReleaseAutomationsAnswer,
  ReleasePipelineGate,
  ReleaseRequest,
} from './release-request.consumes';
import {
  awaitingApproval,
  formatRelativeTime,
  hasReleased,
  NONE,
  shortShaOrNone,
} from './release-request-model';

/**
 * A release request's pipeline as its page draws it (ported from qits-projects-frontend's
 * `release-pipeline-panel` and `release-gates-panel`): the phases QA → Publish → Deployment, the
 * gates between them, and the sentence for each. Pure: the panels draw what these answer.
 */

/** How a gate stands. */
export type GateTone = 'waiting' | 'passed' | 'failed' | 'unknown';

/** How a phase stands. */
export type PhaseTone = 'pending' | 'running' | 'success' | 'failed' | 'unsettled';

/** One gate, as drawn under the phase it follows. */
export interface DrawnGate {
  readonly key: string;
  /** The gate's name, with ✓ or ✗ once it has answered. */
  readonly name: string;
  readonly tone: GateTone;
  /** What the gate says, starting with "— ". */
  readonly sentence: string;
  /** The service's own detail, if any. */
  readonly detail: string | null;
  /** The approval gate that a person may answer now: Approve and Decline go here. */
  readonly asks: boolean;
  /** The automations gate with rows: the automations go here. */
  readonly automations: boolean;
}

/** One phase, with the gates drawn under it. */
export interface DrawnPhase {
  readonly phase: string;
  /** `P1 · QA`. */
  readonly label: string;
  /** The tree glyph before it: `├`, or `└` for the last. */
  readonly glyph: string;
  /** The tree glyph before its gates: `│`, or a blank under the last. */
  readonly trunk: string;
  /** The state as a mark: `✓ SUCCESS`, `● RUNNING`, `○ pending`… */
  readonly mark: string;
  readonly tone: PhaseTone;
  /** A sentence for CANCELLED, UNKNOWN and SKIPPED, else null. */
  readonly sentence: string | null;
  /** The phase may be run again. */
  readonly rerunnable: boolean;
  readonly rerunLabel: string;
  readonly gates: readonly DrawnGate[];
}

const PHASE_ORDER: readonly { phase: string; name: string; rerunLabel: string }[] = [
  { phase: 'QA', name: 'QA', rerunLabel: 'Run the QA phase again' },
  { phase: 'PUBLISH', name: 'Publish', rerunLabel: 'Run the publish phase again' },
  { phase: 'DEPLOY', name: 'Deployment', rerunLabel: 'Run the deployment phase again' },
];

const GATE_NAMES: Readonly<Record<string, string>> = {
  CI: 'CI',
  APPROVAL: 'Approval',
  PUBLISH: 'Publish',
  DEPLOYMENT: 'Deployment',
  AUTOMATIONS: 'Automations',
};

const AUTOMATION_UNDERWAY_STATES: ReadonlySet<string> = new Set([
  'PENDING',
  'REQUESTED',
  'RUNNING',
]);

/** "a", "a and b", "a, b and c". */
export function listed(labels: readonly string[]): string {
  if (labels.length <= 1) return labels[0] ?? '';
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

/** A gate's state as a tone. */
export function gateToneOf(state: string | undefined): GateTone {
  switch (state) {
    case 'PASSED':
      return 'passed';
    case 'FAILED':
      return 'failed';
    case 'PENDING':
      return 'waiting';
    default:
      return 'unknown';
  }
}

/** A phase's state as a mark. */
export function phaseMark(state: string | undefined): string {
  switch (state) {
    case 'SUCCESS':
      return '✓ SUCCESS';
    case 'RUNNING':
      return '● RUNNING';
    case 'FAILED':
      return '✗ FAILED';
    case 'CANCELLED':
      return '✗ CANCELLED';
    case 'UNKNOWN':
      return '○ UNKNOWN';
    case 'SKIPPED':
      return '○ SKIPPED';
    default:
      return '○ pending';
  }
}

/** A phase's state as a tone. */
export function phaseTone(state: string | undefined): PhaseTone {
  switch (state) {
    case 'SUCCESS':
      return 'success';
    case 'RUNNING':
      return 'running';
    case 'FAILED':
      return 'failed';
    case 'CANCELLED':
    case 'UNKNOWN':
    case 'SKIPPED':
      return 'unsettled';
    default:
      return 'pending';
  }
}

/** The sentence under a CANCELLED, UNKNOWN or SKIPPED phase. */
export function phaseSentence(state: string | undefined): string | null {
  if (state === 'CANCELLED') {
    return (
      'This phase was cancelled before it answered. Nothing refused the release, and nothing ' +
      'happens here until it is run again.'
    );
  }
  if (state === 'UNKNOWN') {
    return (
      'What this phase came to could not be read, so nothing about it is known. The request is ' +
      'held — nothing has refused it — and running the phase again is what settles it.'
    );
  }
  if (state === 'SKIPPED') {
    // Also a QA phase with no test step, and a phase of a superseded fold.
    return 'This phase did not run, and the release does not wait for it.';
  }
  return null;
}

/** A phase may be run again unless it succeeded or was skipped, or is pending and never ran. */
export function phaseRerunnable(
  state: string | undefined,
  runId: string | null | undefined,
): boolean {
  if (state === 'SUCCESS' || state === 'SKIPPED') return false;
  return (state ?? 'PENDING') !== 'PENDING' || !!runId;
}

/** What the sentences about a request's gates read of it; a list's row has it as a page's answer. */
export type GatedRequest = Pick<
  ReleaseRequest,
  | 'state'
  | 'approvalRequired'
  | 'approvalState'
  | 'approvedBy'
  | 'approvedByAgentId'
  | 'approvedAt'
  | 'approvalNote'
>;

/** What an automation's row says in words. */
type WordedAutomation = Pick<ReleaseAutomation, 'label' | 'state'>;

/**
 * The automations of `request`'s fold: the answer's rows, or undefined while there is no answer,
 * when it could not be read, when it names no automation, and when it is of another fold than the
 * one on show.
 */
export function automationsOf(
  request: Pick<ReleaseRequest, 'mergedSha'>,
  answer: ReleaseAutomationsAnswer | undefined,
): readonly ReleaseAutomation[] | undefined {
  if (!answer?.automations.length || answer.foldSha !== request.mergedSha) return undefined;
  return answer.automations;
}

/** A decision on the approval, around the name of who made it, which may link an agent. */
export interface ApprovalDecision {
  /** `approved by` or `declined by`. */
  readonly verb: string;
  readonly name: string;
  readonly agentId: string | null;
  /** `, 3h ago` after an approval, else empty. */
  readonly when: string;
}

/** Who decided the approval, and when. */
export function approvalDecision(
  request: Pick<GatedRequest, 'approvalState' | 'approvedBy' | 'approvedByAgentId' | 'approvedAt'>,
  now = Date.now(),
): ApprovalDecision {
  const declined = request.approvalState === 'DECLINED';
  return {
    verb: declined ? 'declined by' : 'approved by',
    name: request.approvedBy || NONE,
    agentId: request.approvedByAgentId,
    when: declined ? '' : `, ${formatRelativeTime(request.approvedAt, now)}`,
  };
}

function automationsSentence(rows: readonly WordedAutomation[], tone: GateTone): string | null {
  if (tone === 'failed') {
    const failed = rows.filter((row) => row.state === 'FAILED').map((row) => row.label ?? '');
    return failed.length > 0
      ? `— ${listed(failed)} failed. The run says why; Re-run asks again once it is fixed.`
      : null;
  }
  if (tone === 'waiting') {
    const underway = rows
      .filter((row) => AUTOMATION_UNDERWAY_STATES.has(row.state ?? ''))
      .map((row) => row.label ?? '');
    if (underway.length === 0) return null;
    return (
      `— ${listed(underway)} ${underway.length === 1 ? 'is' : 'are'} still running; ` +
      'nothing has refused the release'
    );
  }
  return null;
}

/** What a pipeline gate says; the automations gate names the `automations` that hold it, if read. */
export function gateSentence(
  request: GatedRequest,
  gate: { readonly kind?: string; readonly state?: string },
  tone: GateTone,
  now = Date.now(),
  automations: readonly WordedAutomation[] = [],
): string {
  if (gate.kind === 'APPROVAL' && (tone === 'passed' || tone === 'failed')) {
    const { verb, name, when } = approvalDecision(request, now);
    return `— ${verb} ${name}${when}`;
  }
  // A release of a retired application is not deployed (qits-5142).
  if (gate.kind === 'DEPLOYMENT' && gate.state === 'SKIPPED') {
    return '— not deployed: the application is retired';
  }
  if (tone === 'unknown') {
    return gate.state === 'UNKNOWN' || !gate.state
      ? '— what this gate says could not be read. The request is held, and nothing has refused it.'
      : `— ${gate.state.toLowerCase().replace(/_/g, ' ')}`;
  }
  const waiting = tone === 'waiting';
  const released = hasReleased(request);
  switch (gate.kind) {
    case 'CI':
      return waiting
        ? '— waiting on a build of this fold'
        : tone === 'passed'
          ? '— every build of this fold is green'
          : '— a build of this fold went red. That is content: a push onto a ' +
            'participating branch re-folds the request and asks again.';
    case 'APPROVAL':
      return '— waiting for a person';
    case 'AUTOMATIONS': {
      const sentence = automationsSentence(automations, tone);
      if (sentence) return sentence;
      break;
    }
    case 'PUBLISH':
      return waiting
        ? released
          ? '— released, waiting on the release pipeline of this tag'
          : '— answered after the tag, never before it'
        : tone === 'passed'
          ? '— the release pipeline of this tag is green'
          : '— the release pipeline of this tag failed. That is the environment rather than a ' +
            'refusal, and this request stays open until it goes green.';
    case 'DEPLOYMENT':
      return waiting
        ? released
          ? '— released, waiting on its deployment to go live'
          : '— answered after the tag, never before it'
        : tone === 'passed'
          ? '— live, and main carries this release'
          : '— the deployment of this release did not go live, and this request stays open ' +
            'until it does.';
  }
  return waiting
    ? '— waiting on this gate; nothing has refused the release'
    : tone === 'passed'
      ? '— answered, and it passed'
      : '— this gate refused the release';
}

function drawGate(
  request: GatedRequest,
  gate: ReleasePipelineGate,
  now: number,
  automations: readonly WordedAutomation[],
): DrawnGate {
  const tone = gateToneOf(gate.state);
  const name = GATE_NAMES[gate.kind ?? ''] ?? (gate.kind || 'gate').replace(/_/g, ' ');
  const marked = tone === 'passed' ? `✓ ${name}` : tone === 'failed' ? `✗ ${name}` : name;
  const qaPublish = gate.between === 'QA_PUBLISH';
  return {
    key: `${gate.between}:${gate.kind}`,
    name: marked,
    tone,
    sentence: gateSentence(request, gate, tone, now, automations),
    detail: gate.detail?.trim() || null,
    asks: gate.kind === 'APPROVAL' && qaPublish && awaitingApproval(request),
    automations: gate.kind === 'AUTOMATIONS' && qaPublish && automations.length > 0,
  };
}

/**
 * The phases to draw, in order. DEPLOY is drawn only when the pipeline reports it or names a
 * DEPLOYMENT gate; the edge after the last phase (DEPLOY_FINALIZED) hangs under the last one.
 * `automations` are the fold's, where they were read.
 */
export function drawPipeline(
  request: GatedRequest & Pick<ReleaseRequest, 'pipeline'>,
  now = Date.now(),
  automations: readonly WordedAutomation[] = [],
): readonly DrawnPhase[] {
  const pipeline = request.pipeline;
  const reported = new Map((pipeline?.phases ?? []).map((phase) => [phase.phase, phase]));
  const gates = pipeline?.gates ?? [];
  const deploys = reported.has('DEPLOY') || gates.some((gate) => gate.kind === 'DEPLOYMENT');
  const expected = PHASE_ORDER.filter((entry) => entry.phase !== 'DEPLOY' || deploys);
  return expected.map((entry, index) => {
    const last = index === expected.length - 1;
    const phase = reported.get(entry.phase);
    const state = phase?.state ?? 'PENDING';
    const edges = new Set<string>();
    if (entry.phase === 'QA') edges.add('QA_PUBLISH');
    if (entry.phase === 'PUBLISH') edges.add('PUBLISH_DEPLOY');
    if (entry.phase === 'DEPLOY' || last) edges.add('DEPLOY_FINALIZED');
    return {
      phase: entry.phase,
      label: `P${index + 1} · ${entry.name}`,
      glyph: last ? '└' : '├',
      trunk: last ? ' ' : '│',
      mark: phaseMark(state),
      tone: phaseTone(state),
      sentence: phaseSentence(state),
      rerunnable: phaseRerunnable(state, phase?.runId),
      rerunLabel: entry.rerunLabel,
      gates: gates
        .filter((gate) => edges.has(gate.between ?? ''))
        .map((gate) => drawGate(request, gate, now, automations)),
    };
  });
}

/** The line after the last phase: FINALIZED, with ✓ once the tag is on main. */
export function terminalLine(
  request: Pick<ReleaseRequest, 'state' | 'mergedToMainAt'>,
  now = Date.now(),
): { readonly name: string; readonly sentence: string } {
  const at = request.mergedToMainAt;
  if (at) {
    return {
      name: '✓ FINALIZED',
      sentence: `— the tag is on main and this release is finished, ${formatRelativeTime(at, now)}`,
    };
  }
  return {
    name: 'FINALIZED',
    sentence: hasReleased(request)
      ? '— released, waiting for the tag to reach main'
      : '— the tag reaches main once everything this release promised has happened',
  };
}

/**
 * Why a decision about a fold (approve, decline, waive) was refused. A 409 whose message names
 * another fold than the one sent means the fold moved under the reader; say so. Any other 409 is
 * the service's own sentence (or `refused`); anything else is a failure (null here).
 */
export function movedFold(
  status: number,
  message: string | undefined,
  sent: string,
  nothing: string,
  refused: string,
): string | null {
  if (status !== 409) return null;
  const now = [...(message?.matchAll(/\b[0-9a-f]{7,64}\b/g) ?? [])]
    .map((match) => match[0])
    .find((sha) => sha !== sent);
  return now
    ? `The fold changed while this was being read — this request is on ${shortShaOrNone(now)} ` +
        `now, not ${shortShaOrNone(sent)}. ${nothing}; look at the new fold.`
    : (message ?? refused);
}

/** Automation states after which the gate holds nothing back. */
const AUTOMATION_SETTLED_STATES: ReadonlySet<string> = new Set([
  'FRESH',
  'WAIVED',
  'NOT_APPLICABLE',
  'DEFERRED',
]);

/**
 * Automation states that are no part of the pre-run on this fold: the kind does not apply to the
 * repository (`NOT_APPLICABLE`), or QA checks its output instead of a run before it (`DEFERRED`,
 * qits-1178). The page greys both.
 */
const AUTOMATION_SET_ASIDE_STATES: ReadonlySet<string> = new Set(['NOT_APPLICABLE', 'DEFERRED']);

/** The automation is no part of the pre-run on this fold. */
export function automationSetAside(row: Pick<ReleaseAutomation, 'state'>): boolean {
  return AUTOMATION_SET_ASIDE_STATES.has(row.state ?? '');
}

/** What a `DEFERRED` automation says: QA checks the output, and fails when it is stale. */
export const CHECKED_BY_QA = 'checked by QA';

/** The automations gate's name in the plain gates list: ✓ when settled, ✗ when one failed. */
export function automationsName(rows: readonly Pick<ReleaseAutomation, 'state'>[]): string {
  if (rows.length === 0 || rows.every((row) => AUTOMATION_SETTLED_STATES.has(row.state ?? ''))) {
    return '✓ Automations';
  }
  return rows.some((row) => row.state === 'FAILED') ? '✗ Automations' : 'Automations';
}

/**
 * Automation states a person may run again. `DEFERRED` is one: when QA finds the output stale,
 * running the kind here is how it is regenerated (qits-1182).
 */
const AUTOMATION_RERUNNABLE_STATES: ReadonlySet<string> = new Set([
  'FAILED',
  'UNKNOWN',
  'FRESH',
  'DEFERRED',
]);

/** The automation may be run again. */
export function automationRerunnable(row: Pick<ReleaseAutomation, 'state'>): boolean {
  return AUTOMATION_RERUNNABLE_STATES.has(row.state ?? '');
}

/** An automation's state and detail as one sentence. */
export function automationSentence(row: Pick<ReleaseAutomation, 'state' | 'detail'>): string {
  const word =
    row.state === 'DEFERRED'
      ? CHECKED_BY_QA
      : (row.state || 'unknown').toLowerCase().replace(/_/g, ' ');
  const detail = row.detail?.trim() || null;
  if (!detail) return word;
  switch (row.state) {
    case 'FRESH':
      return `${word} (${detail})`;
    case 'COMMITTED':
      return `${word}; ${detail}`;
    case 'FAILED':
      return `${word}: ${detail}`;
    default:
      return `${word} — ${detail}`;
  }
}

/** Where a failed automation stopped: `step screenshots · node-base:1 · exit 1`. */
export function failureLine(
  failure: Pick<NonNullable<ReleaseAutomation['failure']>, 'step' | 'image' | 'exitCode'>,
): string {
  const image = failure.image.trim();
  const parts = [`step ${failure.step}`, image.split('/').pop() || image].filter(Boolean);
  if (failure.exitCode !== null) {
    parts.push(`exit ${failure.exitCode}`);
  }
  return parts.join(' · ');
}
