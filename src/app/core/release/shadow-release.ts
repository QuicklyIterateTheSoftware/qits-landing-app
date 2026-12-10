import { durationBetween, formatDuration } from '$core/ci/ci-run';
import type { ReleaseBadge } from '$core/release-requests/release-request-model';
import { connectionStateOf, type ConnectionState } from '$core/system/target-connection';
import type { MirrorRequest, ShadowPair } from './shadow-release.consumes';

/**
 * Pure rules of the shadow run (epic qits-3367, feature qits-3380): what the new release service
 * does for a Java release request, in the words the panel, the lists' chips and the Shadow run
 * page show. Nothing here calls a service.
 *
 * The answers come from a Go service whose document does not say which fields may be null, so
 * the generated types call them strings. Every rule here reads them as possibly missing.
 */

/**
 * A target as the shadow panel names it: its id, name and its runner's connection (`connected`,
 * and `connectionState` from a qits-system that tells an upgrading runner apart, qits-3630).
 */
export interface TargetName {
  readonly id?: string | null;
  readonly name?: string | null;
  readonly connected?: boolean | null;
  readonly connectionState?: string | null;
}

/** One step run of the mirror request's checkout. */
export type MirrorStep = NonNullable<NonNullable<MirrorRequest['checkout']>['steps']>[number];

/** One worktree of the mirror request's checkout. */
export type MirrorWorktree = NonNullable<
  NonNullable<MirrorRequest['checkout']>['worktrees']
>[number];

/** The pair of the Java request `javaId` among `pairs`; undefined when it is not mirrored. */
export function pairOf(
  pairs: readonly ShadowPair[] | null | undefined,
  javaId: string | null | undefined,
): ShadowPair | undefined {
  if (!javaId) return undefined;
  return (pairs ?? []).find((pair) => pair.java.id === javaId);
}

/** The pairs by Java request id, for a list that shows one chip per row. */
export function pairsByJavaId(
  pairs: readonly ShadowPair[] | null | undefined,
): ReadonlyMap<string, ShadowPair> {
  const map = new Map<string, ShadowPair>();
  for (const pair of pairs ?? []) {
    const id = pair.java.id as string | null;
    if (id && !map.has(id)) map.set(id, pair);
  }
  return map;
}

/** The mirror request of `pair`, as its address; undefined while the pair names none. */
export function mirrorAddress(
  pair: ShadowPair | undefined,
): { readonly repoId: string; readonly requestId: string } | undefined {
  const requestId = pair?.release.id as string | null | undefined;
  return pair && requestId ? { repoId: pair.repoId, requestId } : undefined;
}

/** A number of seconds as a duration (`45s`, `2m 5s`); `–` when there is none. */
export function formatSeconds(seconds: number | null | undefined): string {
  return typeof seconds === 'number' && Number.isFinite(seconds)
    ? formatDuration(seconds * 1000)
    : '–';
}

/** The kinds of build verdict the panel tells apart. */
export type VerdictKind = 'GREEN' | 'RED' | 'BLOCKED' | 'PENDING';

/** The build verdict on the mirror request's current fold, as the panel says it. */
export interface MirrorVerdict {
  readonly kind: VerdictKind;
  readonly badge: ReleaseBadge;
  /** Why: the failed step and its reason, the step that is owed, what it waits for. */
  readonly reason: string | null;
}

const VERDICT_BADGES: Readonly<Record<VerdictKind, ReleaseBadge>> = {
  GREEN: { label: 'green', tone: 'ok' },
  RED: { label: 'red', tone: 'failed' },
  BLOCKED: { label: 'blocked', tone: 'waiting' },
  PENDING: { label: 'pending', tone: 'neutral' },
};

/** Whether `step` failed because the kernel stopped it for its memory. */
function killedForMemory(step: MirrorStep): boolean {
  return step.oomKilled === true;
}

/**
 * The verdict of the mirror's fold. The pair's `buildState` is the service's raw verdict
 * (`WAITING`, `RUNNING`, `GREEN`, `RED`, `BLOCKED`, `SUPERSEDED`); the reason comes from the
 * fold's steps (`steps`, in order): the failed step and why, or the step that is owed. The
 * request's own `buildVerdict` is not in the service's document yet, so the pair says the state.
 */
export function mirrorVerdict(
  pair: ShadowPair | undefined,
  steps: readonly MirrorStep[],
): MirrorVerdict {
  const state = (pair?.release.buildState as string | null | undefined) ?? '';
  if (state === 'GREEN') {
    return { kind: 'GREEN', badge: VERDICT_BADGES.GREEN, reason: null };
  }
  if (state === 'RED') {
    const failed = steps.find((step) => step.state === 'FAILED');
    let reason: string | null = null;
    if (failed) {
      reason = killedForMemory(failed)
        ? `“${failed.step}” was stopped because it used more than its ${failed.memoryMb ?? 0} MB.`
        : `“${failed.step}” failed${typeof failed.exitCode === 'number' ? ` with exit code ${failed.exitCode}` : ''}.`;
      const detail = (failed.detail as string | null | undefined)?.trim();
      if (detail) reason = `${reason} ${detail}`;
    }
    return { kind: 'RED', badge: VERDICT_BADGES.RED, reason };
  }
  if (state === 'BLOCKED') {
    const owed = steps.find((step) => step.state === 'OWED');
    const detail = (owed?.detail as string | null | undefined)?.trim();
    return {
      kind: 'BLOCKED',
      badge: VERDICT_BADGES.BLOCKED,
      reason: owed
        ? `“${owed.step}” cannot run here yet${detail ? `: ${detail}` : '.'}`
        : 'A step of the build cannot run here yet.',
    };
  }
  const reason =
    state === 'RUNNING'
      ? 'The build is running.'
      : state === 'SUPERSEDED'
        ? 'A newer fold replaced this one.'
        : 'The build has not started.';
  return { kind: 'PENDING', badge: VERDICT_BADGES.PENDING, reason };
}

/** The fold's worktree of `answer`; undefined while it has none. */
export function foldWorktree(answer: MirrorRequest | undefined): MirrorWorktree | undefined {
  return (answer?.checkout?.worktrees ?? []).find((worktree) => worktree.kind === 'FOLD');
}

/**
 * The steps of the fold's worktree at its current move, in order: for each position the newest
 * attempt (`steps` is newest first). Steps of an earlier move are left out.
 */
export function foldSteps(answer: MirrorRequest | undefined): readonly MirrorStep[] {
  const fold = foldWorktree(answer);
  if (!fold) return [];
  const newest = new Map<number, MirrorStep>();
  for (const step of answer?.checkout?.steps ?? []) {
    if (step.worktreeId !== fold.id || step.generation !== fold.generation) continue;
    const seen = newest.get(step.position);
    if (!seen || step.id > seen.id) newest.set(step.position, step);
  }
  return [...newest.values()].sort((a, b) => a.position - b.position);
}

const STEP_TONES: Readonly<Record<string, ReleaseBadge['tone']>> = {
  SUCCEEDED: 'ok',
  SKIPPED: 'ok',
  FAILED: 'failed',
  OWED: 'waiting',
  QUEUED: 'neutral',
  STARTING: 'waiting',
  LEASED: 'waiting',
  RUNNING: 'waiting',
  ENDING: 'waiting',
  SUPERSEDED: 'neutral',
};

/** One step as the panel lists it. */
export interface StepLine {
  readonly id: number;
  readonly name: string;
  readonly phase: string;
  readonly badge: ReleaseBadge;
  /** `2048 MB`, `no lease` (a 0-MB step), or `–` before it asks. */
  readonly memory: string;
  /** The target's name, else its id, else `–`. */
  readonly target: string;
  /** How long it ran, or has run so far; `–` before it starts. */
  readonly duration: string;
  /** A sentence for a step that waits for release memory, failed or is owed. */
  readonly note: string | null;
  /** Whether its log holds a stored tail (a failed step). */
  readonly failed: boolean;
}

/** The name of target `id` among `targets`, else the id itself; `–` for none. */
export function targetName(
  id: string | null | undefined,
  targets: readonly TargetName[] | undefined,
): string {
  if (!id) return '–';
  return targets?.find((target) => target.id === id)?.name ?? id;
}

/** `steps` as the panel lists them; `now` is for a step still running. */
export function stepLines(
  steps: readonly MirrorStep[],
  targets: readonly TargetName[] | undefined,
  now: string = new Date().toISOString(),
): readonly StepLine[] {
  return steps.map((step) => {
    const memoryMb = step.memoryMb as number | null | undefined;
    const targetId = step.targetId as string | null | undefined;
    const startedAt = step.startedAt as string | null | undefined;
    const finishedAt = step.finishedAt as string | null | undefined;
    // Asking qits-system for its lease (STARTING), or holding one still queued for a target with
    // room (LEASED with no target yet, qits-3669): either way it waits for its release memory.
    const waitingForMemory =
      typeof memoryMb === 'number' &&
      memoryMb > 0 &&
      !targetId &&
      (step.state === 'STARTING' || step.state === 'LEASED');
    const detail = (step.detail as string | null | undefined)?.trim() || null;
    let note: string | null = null;
    if (waitingForMemory) note = `Waiting for ${memoryMb} MB of release memory.`;
    else if (step.state === 'FAILED' && step.oomKilled === true)
      note = `Stopped for using more than its ${memoryMb ?? 0} MB.`;
    else if (step.state === 'FAILED' || step.state === 'OWED') note = detail;
    return {
      id: step.id,
      name: step.step,
      phase: step.phase,
      badge: { label: step.state.toLowerCase(), tone: STEP_TONES[step.state] ?? 'neutral' },
      memory: typeof memoryMb !== 'number' ? '–' : memoryMb === 0 ? 'no lease' : `${memoryMb} MB`,
      target: targetName(targetId, targets),
      duration: startedAt ? durationBetween(startedAt, finishedAt ?? now) : '–',
      note,
      failed: step.state === 'FAILED',
    };
  });
}

const VOLUME_TONES: Readonly<Record<string, ReleaseBadge['tone']>> = {
  COMMISSIONING: 'waiting',
  HELD: 'ok',
  RELEASING: 'neutral',
  RELEASED: 'neutral',
};

/** The volume as the panel says it; null while the request has none. */
export interface VolumeLine {
  readonly workKey: string;
  readonly badge: ReleaseBadge;
  readonly target: string;
  /**
   * The target's runner: connected, upgrading (online, finishing its leases; qits-3630) or
   * disconnected; null while the volume is not placed or its target not known.
   */
  readonly connection: ConnectionState | null;
  readonly detail: string | null;
}

/** The request's volume, with its target named. */
export function volumeLine(
  answer: MirrorRequest | undefined,
  targets: readonly TargetName[] | undefined,
): VolumeLine | null {
  const volume = answer?.checkout?.volume as
    | {
        workKey?: string;
        state?: string;
        targetId?: string | null;
        attempts?: number;
        detail?: string | null;
      }
    | null
    | undefined;
  if (!volume) return null;
  const state = volume.state ?? 'UNKNOWN';
  const target = volume.targetId
    ? targets?.find((candidate) => candidate.id === volume.targetId)
    : undefined;
  return {
    workKey: volume.workKey ?? '',
    badge: { label: state.toLowerCase(), tone: VOLUME_TONES[state] ?? 'neutral' },
    target: volume.targetId ? (target?.name ?? volume.targetId) : 'not placed yet',
    connection: target ? connectionStateOf(target) : null,
    detail: volume.detail?.trim() || null,
  };
}

const WORKTREE_TONES: Readonly<Record<string, ReleaseBadge['tone']>> = {
  WAITING: 'neutral',
  CHECKOUT: 'waiting',
  DEPENDENCIES: 'waiting',
  BUILD: 'waiting',
  READY: 'ok',
  FAILED: 'failed',
  LEFT: 'neutral',
};

const WORKTREE_KINDS: Readonly<Record<string, string>> = {
  FOLD: 'fold',
  SOURCE: 'source',
  AUTOMATION: 'automation',
};

/** One worktree as the panel lists it. */
export interface WorktreeLine {
  readonly id: number;
  readonly kind: string;
  readonly name: string;
  readonly commit: string;
  readonly badge: ReleaseBadge;
  readonly detail: string | null;
}

/** The request's worktrees: the fold first, then the sources, then the automations. */
export function worktreeLines(answer: MirrorRequest | undefined): readonly WorktreeLine[] {
  const order = ['FOLD', 'SOURCE', 'AUTOMATION'];
  return [...(answer?.checkout?.worktrees ?? [])]
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
    .map((worktree) => {
      const sha = worktree.sha as string | null | undefined;
      return {
        id: worktree.id,
        kind: WORKTREE_KINDS[worktree.kind] ?? worktree.kind.toLowerCase(),
        name: worktree.kind === 'FOLD' ? 'fold' : worktree.branch || worktree.name,
        commit: sha ? sha.slice(0, 8) : '–',
        badge: {
          label: worktree.state.toLowerCase(),
          tone: WORKTREE_TONES[worktree.state] ?? 'neutral',
        },
        detail: (worktree.detail as string | null | undefined)?.trim() || null,
      };
    });
}

const GATE_TONES: Readonly<Record<string, ReleaseBadge['tone']>> = {
  PASSED: 'ok',
  FAILED: 'failed',
  PENDING: 'waiting',
  RUNNING: 'waiting',
};

/** One gate of the fold as the panel lists it. */
export interface GateLine {
  readonly key: string;
  readonly label: string;
  readonly badge: ReleaseBadge;
  readonly detail: string | null;
}

/** The fold's gates, in the service's order. */
export function gateLines(answer: MirrorRequest | undefined): readonly GateLine[] {
  return (answer?.request?.qualityGates ?? []).map((gate, index) => {
    const state = gate.state ?? 'UNKNOWN';
    return {
      key: `${gate.kind ?? ''}#${index}`,
      label: gate.label || gate.kind || 'Gate',
      badge: { label: state.toLowerCase(), tone: GATE_TONES[state] ?? 'neutral' },
      detail: (gate.detail as string | null | undefined)?.trim() || null,
    };
  });
}

/** The verdict word of one side: `green`, `red`, or `no verdict yet`. */
function verdictWord(verdict: string | null | undefined): string {
  return verdict ? verdict.toLowerCase() : 'no verdict yet';
}

/**
 * The comparison of the two flows, one line: the Java verdict and its time, the new service's,
 * and whether they agree.
 */
export function comparisonLine(pair: ShadowPair): string {
  const side = (verdict: string | null | undefined, seconds: number | null | undefined) =>
    verdict ? `${verdictWord(verdict)} after ${formatSeconds(seconds)}` : verdictWord(verdict);
  const java = side(pair.java.verdict, pair.java.secondsToVerdict);
  const release = side(pair.release.verdict, pair.release.secondsToVerdict);
  const same = pair.same as boolean | null | undefined;
  const agreement =
    same === true ? 'The verdicts agree.' : same === false ? 'The verdicts differ.' : '';
  return `Java flow: ${java}. New service: ${release}.${agreement ? ` ${agreement}` : ''}`;
}

/** A list row's chip for its mirror: the mirror's state and verdict. */
export interface ShadowChip {
  readonly label: string;
  readonly tone: ReleaseBadge['tone'];
  /** The chip's tooltip: the mirror request's id and the comparison. */
  readonly title: string;
}

/** The chip a list shows for `pair`; a quiet one when the request is not mirrored. */
export function shadowChip(pair: ShadowPair | undefined): ShadowChip {
  if (!pair) {
    return {
      label: 'not mirrored',
      tone: 'neutral',
      title: 'The new release service has no mirror of this request.',
    };
  }
  const qualifiedId = pair.release.qualifiedId as string | null | undefined;
  if (!qualifiedId) {
    const detail = (pair.detail as string | null | undefined)?.trim();
    return {
      label: 'not mirrored',
      tone: 'neutral',
      title: detail || 'The new release service has no mirror of this request.',
    };
  }
  const verdict = mirrorVerdict(pair, []);
  const state = ((pair.release.state as string | null | undefined) ?? '').toLowerCase();
  return {
    label: `${qualifiedId}: ${verdict.badge.label}`,
    tone: verdict.badge.tone,
    title: `${qualifiedId} is ${state || 'open'}. ${comparisonLine(pair)}`,
  };
}

/** One pair as the Shadow run page lists it. */
export interface PairLine {
  readonly javaId: string;
  readonly javaQualifiedId: string;
  readonly repository: string;
  readonly releaseQualifiedId: string;
  readonly java: ReleaseBadge;
  readonly release: ReleaseBadge;
  readonly javaTime: string;
  readonly releaseTime: string;
  readonly agreement: ReleaseBadge;
  readonly detail: string | null;
}

/** A side's verdict as a chip. */
function verdictBadge(verdict: string | null | undefined): ReleaseBadge {
  if (verdict === 'GREEN') return VERDICT_BADGES.GREEN;
  if (verdict === 'RED') return VERDICT_BADGES.RED;
  return { label: 'no verdict', tone: 'neutral' };
}

/** The pairs as the Shadow run page lists them. */
export function pairLines(pairs: readonly ShadowPair[]): readonly PairLine[] {
  return pairs.map((pair) => {
    const same = pair.same as boolean | null | undefined;
    return {
      javaId: pair.java.id,
      javaQualifiedId: (pair.java.qualifiedId as string | null) ?? pair.java.id,
      repository: (pair.repoName as string | null) ?? pair.repoId,
      releaseQualifiedId: (pair.release.qualifiedId as string | null) ?? '–',
      java: verdictBadge(pair.java.verdict),
      release: verdictBadge(pair.release.verdict),
      javaTime: formatSeconds(pair.java.secondsToVerdict),
      releaseTime: formatSeconds(pair.release.secondsToVerdict),
      agreement:
        same === true
          ? { label: 'agree', tone: 'ok' }
          : same === false
            ? { label: 'differ', tone: 'failed' }
            : { label: 'open', tone: 'neutral' },
      detail: (pair.detail as string | null | undefined)?.trim() || null,
    };
  });
}

/** The shadow run's pairs of one project in sum, as the Shadow run page heads its table. */
export interface PairSums {
  /** Java requests the run saw. */
  readonly pairs: number;
  /** Pairs where both flows reached a verdict. */
  readonly bothVerdicts: number;
  readonly sameVerdict: number;
  readonly differentVerdict: number;
  /** The median time to verdict of each side, over the pairs where that side has one. */
  readonly javaMedian: string;
  readonly releaseMedian: string;
}

/** The middle of `values` (the mean of the two middle ones for an even count); undefined for none. */
function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** `pairs` in sum: how many, how many agree or differ, and each side's median time to verdict. */
export function pairSums(pairs: readonly ShadowPair[]): PairSums {
  const seconds = (side: 'java' | 'release') =>
    pairs
      .map((pair) => pair[side].secondsToVerdict as number | null | undefined)
      .filter((value): value is number => typeof value === 'number');
  const same = pairs.map((pair) => pair.same as boolean | null | undefined);
  return {
    pairs: pairs.length,
    bothVerdicts: same.filter((value) => value !== null && value !== undefined).length,
    sameVerdict: same.filter((value) => value === true).length,
    differentVerdict: same.filter((value) => value === false).length,
    javaMedian: formatSeconds(median(seconds('java'))),
    releaseMedian: formatSeconds(median(seconds('release'))),
  };
}
