import { isUuid } from './event-ids';
import { payloadOf, type WithPayload } from './refresh-on';

/**
 * What tells two events of one name apart (qits-2908): the one table mapping an event's name to the
 * payload fields that make it distinct, and `eventDistinction`, which reads them into one line.
 * The Events list (`app-events-list`) shows it beside a row's name and the notifications panel
 * first on a row's second line, so a run going `QUEUED`, then `QUEUED → RUNNING`, or a release
 * publishing four packages at one instant, no longer reads as the same event twice.
 *
 * The table was written from every name qits-events had stored on 2026-12-01, one live payload of
 * each read through `/events/api/events?name=`. A name it does not hold falls back to the change
 * and state fields most payloads use ({@link FALLBACK}). The payload is a JSON string on the wire,
 * so the pact binds it as a string; `events.operations.pact.spec.ts` checks the fields read here
 * against every recorded event of a name in the table instead.
 */

/** A field's value, cut to `short` characters, with a `prefix`/`suffix` around it. */
export interface FieldPart {
  readonly field: string;
  readonly short?: number;
  readonly prefix?: string;
  readonly suffix?: string;
}

/** One part of the line, read from the payload (or from each of its `entities[]`). */
export type DistinctPart =
  | FieldPart
  /** A change: `from → to`, or `to` alone when the payload has no `from`. */
  | { readonly from: string; readonly to: string }
  /** A boolean field as one of two words. */
  | { readonly flag: string; readonly on: string; readonly off: string };

/** How a name's line is read: its parts, from the payload or from each of its `entities[]`. */
export interface Distinction {
  readonly parts: readonly DistinctPart[];
  /** Read the parts from each of `entities[]` (`EntityTransitioned`), each line once. */
  readonly perEntity?: boolean;
}

const field = (name: string, more: Omit<FieldPart, 'field'> = {}): DistinctPart => ({
  field: name,
  ...more,
});
const change = (from: string, to: string): DistinctPart => ({ from, to });
const flag = (name: string, on: string, off: string): DistinctPart => ({ flag: name, on, off });
const sha = (name: string): DistinctPart => field(name, { short: 7 });
const workspace = field('workspaceId', { prefix: 'ws-' });
const of = (...parts: DistinctPart[]): Distinction => ({ parts });

/**
 * Every event name with a line of its own, and the payload fields that make it. A repository,
 * release request, branch or work item the payload names is not repeated here: the row shows those
 * already (`eventSubjects`). No field here is an id without a logical one (a run's `runId`, an
 * agent's `agentId`): epic qits-2909 shows none of those, not even cut short.
 */
export const EVENT_DISTINCTIONS: Readonly<Record<string, Distinction>> = {
  AgentActivityChanged: of(field('activity')),
  AgentAttentionChanged: of(field('code')),
  AgentCleanupDeferred: of(field('reason')),
  AgentHarnessExited: of(
    field('status'),
    field('exitCode', { prefix: 'exit ' }),
    field('stoppedBy'),
  ),
  AgentNudged: of(field('reason'), field('nudgeCount', { prefix: '#' })),
  AgentPlaced: of(workspace),
  AgentRemoved: of(field('reason')),
  AgentRequeued: of(field('reason'), workspace),
  AgentResumed: of(field('reason')),
  AgentStartRefused: of(workspace),
  AgentStarted: of(flag('resumed', 'resumed', 'fresh'), workspace),
  AgentStopped: of(field('previous', { prefix: 'was ' })),
  AgentUsageRecorded: of(field('model'), field('outputTokens', { suffix: ' tokens out' })),
  AgentWaitChanged: of(field('subjectState')),
  AgentWaitClosed: of(field('state')),
  AgentWaitOpened: of(field('label')),
  ApplicationRollbackRequested: of(
    field('applicationName'),
    field('fromVersion', { prefix: 'from ' }),
  ),
  ApprovalRequirementChanged: of(field('state'), field('reason')),
  BranchDeliveryChanged: of(field('step')),
  BuildFailed: of(field('phase'), field('outcome'), sha('commitSha')),
  BuildStatusChanged: of(change('previousStatus', 'status'), field('phase')),
  BuildSuccessful: of(field('phase'), sha('commitSha')),
  DeploymentActive: of(field('applicationName'), field('version')),
  DeploymentFailed: of(field('applicationName'), field('version'), field('status')),
  DeploymentQueued: of(field('applicationName'), field('version')),
  DeploymentRequestDeclined: of(field('appName')),
  DeploymentSkipped: of(field('applicationName'), field('version')),
  DeploymentStarted: of(field('applicationName'), field('version')),
  DeskWaitClosed: of(field('state'), field('label')),
  EntityAssigned: of(field('assignee')),
  EntityBlockChanged: of(flag('blocked', 'blocked', 'unblocked')),
  EntityCommented: of(field('authorName')),
  EntityTransitioned: { parts: [change('statusBefore', 'status')], perEntity: true },
  EnvironmentCreated: of(field('environmentName')),
  ErrorIssueOpened: of(field('serviceName'), field('exceptionType')),
  ErrorIssueRegressed: of(field('serviceName'), field('exceptionType')),
  IdeaArchived: of(field('title')),
  IdeaCreated: of(field('title')),
  IdeaUnarchived: of(field('title')),
  IdeaUpdated: of(field('title'), field('status')),
  MilestoneMet: of(field('displayName')),
  MilestoneUnmet: of(field('displayName')),
  NamedAgentStateChanged: of(field('agentName'), field('state')),
  PeerRegistered: of(field('peerName'), field('kind')),
  PeerRevoked: of(field('peerName'), field('reason')),
  PitchChanged: of(field('change'), field('version', { prefix: 'v' })),
  ProcessRunChanged: of(field('kind'), field('status')),
  ProcessRunStepChanged: of(field('stepId'), field('status')),
  ProjectAgentChanged: of(field('agentName'), field('reportedState')),
  ProjectAgentWaitClosed: of(field('state'), field('label')),
  ProjectChanged: of(field('projectName')),
  ProjectCreated: of(field('projectName')),
  // qits-3088: a refinement room's part changed. The row names no work item for this event
  // (`eventSubjects`), so its qualified id leads.
  RefinementRoomChanged: of(field('qualifiedId'), field('kind')),
  ReleaseRequestChanged: of(field('preRun'), sha('mergedSha')),
  ReleaseRequestSourceMoved: of(change('fromQualifiedId', 'toQualifiedId')),
  ReleaseRequestStateChanged: of(change('previousState', 'state')),
  RepositoryRenamed: of(change('oldName', 'newName')),
  RunnerChanged: of(field('runnerName')),
  RunnerConnected: of(field('runnerName'), field('runnerVersion')),
  RunnerCreated: of(field('runnerName')),
  RunnerDeleted: of(field('runnerName')),
  RunnerDisconnected: of(field('runnerName'), field('reason')),
  RunnerHealthChecked: of(field('runnerName'), field('result')),
  RunnerQuarantined: of(field('runnerName')),
  RunnerRegistered: of(field('runnerName')),
  RunnerReinstated: of(field('runnerName')),
  RunnerUpdateStarted: of(field('runnerName'), change('fromVersion', 'toVersion')),
  RunnerUpdated: of(field('runnerName'), change('fromVersion', 'toVersion')),
  SCMDeleteBranch: of(sha('sha')),
  SCMDeleteTag: of(field('tagName')),
  SCMPublishCommit: of(sha('sha')),
  SCMPublishTag: of(field('tagName')),
  SCMRelease: of(field('version')),
  SoftwareRelease: of(field('packageName'), field('packageType'), field('version')),
  TargetConnectionChanged: of(field('targetName'), flag('connected', 'connected', 'disconnected')),
  TargetLeaseChanged: of(field('state'), field('slotType'), field('ownerApp')),
  TargetLoginChanged: of(
    field('targetName'),
    field('claude', { prefix: 'claude ' }),
    field('kimi', { prefix: 'kimi ' }),
    field('agy', { prefix: 'agy ' }),
  ),
  TargetOomKilled: of(field('targetName'), field('delta', { prefix: '+', suffix: ' OOM kills' })),
  ToggleChanged: of(field('slug'), field('change')),
  // A needed branch has no id, and a needed date is its own `neededStatus` (qits-5194).
  WorkNeedMet: of(
    field('neededQualifiedId'),
    field('repository'),
    field('branch'),
    field('neededStatus'),
  ),
  WorkspaceFailed: of(workspace),
  WorkspaceRemoved: of(workspace, field('reason')),
  WorkspaceStarted: of(workspace),
  WorkspaceStopped: of(workspace),
};

/**
 * A name the table does not hold: the first change it carries (`previousStatus → status`,
 * `previousState → state`, `statusBefore → status`), else the first of `status`, `state`, `step`,
 * `phase`, `reason`, `version` it carries.
 */
export const FALLBACK: readonly (readonly DistinctPart[])[] = [
  [change('previousStatus', 'status')],
  [change('previousState', 'state')],
  [change('statusBefore', 'status')],
  ...['status', 'state', 'step', 'phase', 'reason', 'version'].map((name) => [field(name)]),
];

/** How long a value may be before it is cut with `…` (a label, a title). */
const MAX_VALUE = 80;

/**
 * A payload value as text; undefined for an object, an array, null, an empty string or a UUID (an
 * older event's `authorName`, say: epic qits-2909 draws no UUID, so the field counts as absent).
 */
function textOf(value: unknown): string | undefined {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value !== 'string' || value.trim().length === 0 || isUuid(value)) return undefined;
  const text = value.trim();
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE - 1)}…` : text;
}

/** One part read from `holder`; undefined when the payload does not carry it. */
function partOf(holder: Readonly<Record<string, unknown>>, part: DistinctPart): string | undefined {
  if ('flag' in part) {
    const value = holder[part.flag];
    return typeof value === 'boolean' ? (value ? part.on : part.off) : undefined;
  }
  if ('from' in part) {
    const to = textOf(holder[part.to]);
    if (to === undefined) return undefined;
    const from = textOf(holder[part.from]);
    return from === undefined ? to : `${from} → ${to}`;
  }
  const value = textOf(holder[part.field]);
  if (value === undefined) return undefined;
  const cut = part.short ? value.slice(0, part.short) : value;
  return `${part.prefix ?? ''}${cut}${part.suffix ?? ''}`;
}

/** The parts `holder` carries, joined by ` · `; undefined when it carries none. */
function lineOf(
  holder: Readonly<Record<string, unknown>>,
  parts: readonly DistinctPart[],
): string | undefined {
  const present = parts
    .map((part) => partOf(holder, part))
    .filter((text): text is string => !!text);
  return present.length ? present.join(' · ') : undefined;
}

/** `payload`'s `entities[]` that are objects. */
function entitiesOf(payload: Readonly<Record<string, unknown>>): Record<string, unknown>[] {
  const entities = payload['entities'];
  return Array.isArray(entities)
    ? entities.filter(
        (entity): entity is Record<string, unknown> => !!entity && typeof entity === 'object',
      )
    : [];
}

/**
 * The line that tells `event` apart from another event of its name: its name's
 * {@link EVENT_DISTINCTIONS} entry read from its payload (each of `entities[]` for a `perEntity`
 * one, each line once, joined by `, `), or for any other name the first of {@link FALLBACK} it
 * carries. Undefined when the payload carries none of them, or is not a JSON object.
 */
export function eventDistinction(
  event: WithPayload & { readonly name?: string },
): string | undefined {
  const payload = payloadOf(event);
  if (!payload) return undefined;
  const distinction =
    event.name && Object.hasOwn(EVENT_DISTINCTIONS, event.name)
      ? EVENT_DISTINCTIONS[event.name]
      : undefined;
  if (!distinction) {
    for (const parts of FALLBACK) {
      const line = lineOf(payload, parts);
      if (line) return line;
    }
    return undefined;
  }
  if (!distinction.perEntity) return lineOf(payload, distinction.parts);
  const lines = entitiesOf(payload)
    .map((entity) => lineOf(entity, distinction.parts))
    .filter((line): line is string => !!line);
  return lines.length ? [...new Set(lines)].join(', ') : undefined;
}
