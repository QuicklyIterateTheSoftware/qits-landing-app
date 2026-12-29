import { projectOfItem } from '$core/work/work-ids';

/**
 * What agents need a person for, and what each of their waits waits on (epic qits-1681).
 * Pure: the caller hands in what the functions would otherwise inject: the open project's slug, its
 * release requests (`ProjectReleaseRequests`) and its work; `OpenProjectWaits` gathers them. A wait's
 * subject may be of any project (qits-5418): then the wait's own fields say all there is to say.
 *
 * The shapes are structural, so any cut of qits-workspaces' `AgentDto` and `WaitView`, and of
 * qits-projects' release requests and work entries, that holds these fields will do.
 */

/** What `attention.code` can be: the one thing an ACTIVE agent needs a person for. */
export type AttentionCode =
  | 'WAIT_SUBJECT_PASSED'
  | 'BLOCKED_NO_DESK'
  | 'IDLE_NO_WAIT'
  | 'WAIT_OVERDUE'
  | 'TARGET_LOGIN_ABSENT'
  | 'MESSAGE_UNHEARD'
  | 'DIALOG_OPEN';

/**
 * What a wait waits on. A `BRANCH` wait (qits-1721) and a `TIMER` (qits-2309) read as their label,
 * as `OTHER` does.
 */
export type SubjectKind =
  'RELEASE_REQUEST' | 'CI_RUN' | 'WORK_ITEM' | 'COMMENTS' | 'BRANCH' | 'TIMER' | 'OTHER';

/** An agent's open wait, as the listing gives it. */
export interface WaitLike {
  readonly id?: string;
  readonly label?: string;
  readonly subjectKind?: SubjectKind | null;
  /** The subject as the wait was opened on it: a qualified id, an id, or a step run's id. */
  readonly subjectRef?: string | null;
  readonly subjectQualifiedId?: string | null;
  /** The slug of the subject's project; null until qits-workspaces looked the subject up. */
  readonly subjectProjectSlug?: string | null;
  readonly subjectState?: string | null;
}

/** What an agent needs a person for, as the listing gives it. */
export interface AttentionLike {
  readonly code?: AttentionCode;
  readonly reason?: string | null;
  readonly since?: string | null;
  readonly waitId?: string | null;
}

/** An agent, cut to what these functions read. */
export interface AttentionAgent {
  /** The agent's work item, by its qualified id (`<slug>-<n>`); null when it is not known. */
  readonly entityId?: string | null;
  readonly waits?: readonly WaitLike[];
  readonly attention?: AttentionLike | null;
}

/** A release request's gate, as qits-projects lists it. */
export interface GateLike {
  readonly kind?: string;
  readonly state?: string;
}

/** A release request of the project, cut to what a wait's line reads. */
export interface ReleaseRequestLike {
  readonly id?: string;
  readonly qualifiedId?: string;
  readonly state?: string;
  readonly gates?: readonly GateLike[];
}

/** A work entity of the open project, cut to what a wait's line reads. */
export interface WorkLike {
  readonly qualifiedId?: string | null;
  readonly title?: string;
  readonly status?: string;
}

/** What `waitSubject` and `attentionAction` need beside the wait: the open project's context. */
export interface WaitContext {
  /**
   * The open project's slug, empty with none open. The functions build no link: the callers pick a
   * declared exit by the subject's `kind`, `project` and `id` (epic qits-2000).
   */
  readonly slug: string;
  /** The project's release requests, matched by `subjectQualifiedId` or `subjectRef`. */
  readonly releaseRequests?: readonly ReleaseRequestLike[];
  /** The open project's work, matched by `subjectQualifiedId` or `subjectRef`. */
  readonly work?: readonly WorkLike[];
}

/** One wait's line: what it waits on, that subject's state, a request's gates, and where it is. */
export interface WaitSubject {
  readonly kind: SubjectKind;
  /** The subject in a few words: a request's or an item's qualified id, a run, or the wait's label. */
  readonly text: string;
  /** The subject's state: the store's when it holds the subject, else the listing's last known one. */
  readonly state?: string;
  /** A release request's gates, from the project's request; absent for any other subject. */
  readonly gates?: readonly GateLike[];
  /**
   * The id the subject's page in this app is addressed by: a release request's qualified id (its
   * page, `projects/:slug/releases/requests/:requestId`), a work item's, for a `WORK_ITEM` or
   * `COMMENTS` wait (`projects/:slug/work/detail/:id`), or a CI_RUN's step run id (the step's page,
   * `projects/:slug/releases/builds/:stepRunId`: a CI run is a qits-release step run since qits-ci
   * was retired, qits-4063). The caller picks
   * the declared exit by `kind` (epic qits-2000). Null for OTHER, or an unresolved subject.
   */
  readonly id: string | null;
  /** The slug of the subject's own project; null while it is not known, and then nothing links. */
  readonly project: string | null;
}

/**
 * The one thing to do about an agent's attention:
 * - `prompt`: Prompt agent (its Chat tab), with the passed wait's subject beside it, when there is one;
 * - `open-item`: Open item (`itemId`, the agent's work item page);
 * - `subject`: go to the overdue wait's subject. qits-workspaces calls a wait overdue only on a
 *   release request or a CI run, a qits-release step run (`AgentAttention.overdue`).
 */
export type AttentionAction =
  | { readonly kind: 'prompt'; readonly label: string; readonly subject?: WaitSubject }
  | {
      readonly kind: 'open-item';
      readonly label: string;
      /** The agent's work item, by its qualified id; null when the agent names none. */
      readonly itemId: string | null;
    }
  | { readonly kind: 'subject'; readonly label: string; readonly subject: WaitSubject };

/** Whether the agent needs a person: it carries an attention. */
export function needsAttention(agent: { readonly attention?: AttentionLike | null }): boolean {
  return agent.attention != null;
}

/** How many of `agents` need a person. */
export function attentionCount(
  agents: readonly { readonly attention?: AttentionLike | null }[],
): number {
  return agents.filter(needsAttention).length;
}

/**
 * Whether `entry` is the subject the wait names: by its qualified id (qits-4912), or as the wait was
 * opened on it (`subjectRef`, which may be either id; a work item is given without its UUID).
 */
export function namesSubject(
  wait: WaitLike,
  entry: { readonly id?: string; readonly qualifiedId?: string | null },
): boolean {
  const { subjectQualifiedId, subjectRef } = wait;
  return (
    (!!entry.qualifiedId &&
      (entry.qualifiedId === subjectQualifiedId || entry.qualifiedId === subjectRef)) ||
    (!!entry.id && entry.id === subjectRef)
  );
}

/** What the wait `wait` waits on, as one line (see {@link WaitSubject}). */
export function waitSubject(wait: WaitLike, ctx: WaitContext): WaitSubject {
  const label = wait.label ?? '';
  switch (wait.subjectKind) {
    case 'RELEASE_REQUEST': {
      const request = ctx.releaseRequests?.find((r) => namesSubject(wait, r));
      const qualifiedId = request?.qualifiedId ?? wait.subjectQualifiedId;
      return {
        kind: 'RELEASE_REQUEST',
        text: qualifiedId ?? (label || (wait.subjectRef ?? '')),
        state: request?.state ?? wait.subjectState ?? undefined,
        gates: request?.gates ?? [],
        id: qualifiedId ?? null,
        // Its id does not name its project: only the wait does, or the open project's own list.
        project: wait.subjectProjectSlug ?? ((request && ctx.slug) || null),
      };
    }
    case 'CI_RUN': {
      // A qits-release step run, named by its whole id: a number, which a cut would turn into
      // another step's (qits-4063).
      const stepRunId = wait.subjectRef;
      return {
        kind: 'CI_RUN',
        text: stepRunId ? `Step run ${stepRunId}` : label,
        state: wait.subjectState ?? undefined,
        id: stepRunId ?? null,
        project: wait.subjectProjectSlug ?? null,
      };
    }
    case 'WORK_ITEM':
    case 'COMMENTS': {
      const item = ctx.work?.find((w) => namesSubject(wait, w));
      const qualifiedId = wait.subjectQualifiedId ?? item?.qualifiedId;
      const itemText = qualifiedId ?? (label || (wait.subjectRef ?? ''));
      const target = {
        id: qualifiedId ?? null,
        project: wait.subjectProjectSlug ?? projectOfItem(qualifiedId) ?? null,
      };
      return wait.subjectKind === 'WORK_ITEM'
        ? {
            kind: 'WORK_ITEM',
            text: itemText,
            state: item?.status ?? wait.subjectState ?? undefined,
            ...target,
          }
        : {
            kind: 'COMMENTS',
            text: qualifiedId ? `Comments on ${qualifiedId}` : label,
            state: wait.subjectState ?? undefined,
            ...target,
          };
    }
    default:
      return {
        kind: 'OTHER',
        text: label,
        state: wait.subjectState ?? undefined,
        id: null,
        project: null,
      };
  }
}

/** The wait the agent's attention is about, if it names one the agent still has. */
function attentionWait(agent: AttentionAgent): WaitLike | undefined {
  const waitId = agent.attention?.waitId;
  return waitId ? agent.waits?.find((wait) => wait.id === waitId) : undefined;
}

/**
 * The one thing to do about what `agent` needs a person for (see {@link AttentionAction}); undefined
 * when it needs nothing. An unknown code, or a wait the agent no longer lists, falls back to
 * Prompt agent.
 */
export function attentionAction(
  agent: AttentionAgent,
  ctx: WaitContext,
): AttentionAction | undefined {
  const attention = agent.attention;
  if (attention == null) return undefined;
  const wait = attentionWait(agent);
  const subject = wait ? waitSubject(wait, ctx) : undefined;
  switch (attention.code) {
    case 'BLOCKED_NO_DESK':
      return {
        kind: 'open-item',
        label: 'Open item',
        itemId: agent.entityId ?? null,
      };
    case 'WAIT_OVERDUE':
      if (subject) return { kind: 'subject', label: subject.text, subject };
      return { kind: 'prompt', label: 'Prompt agent' };
    case 'WAIT_SUBJECT_PASSED':
      return subject
        ? { kind: 'prompt', label: 'Prompt agent', subject }
        : { kind: 'prompt', label: 'Prompt agent' };
    default:
      return { kind: 'prompt', label: 'Prompt agent' };
  }
}
