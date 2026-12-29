import { computed, signal, type Signal } from '@angular/core';
import type { LiveFrame, LiveReader } from '$core/events/live-stream';
import { projectQuery, type ProjectSet } from '$core/projects/project-scope';
import { followSubject, idsOf, LiveChanges, type Followed } from '$core/events/live-subjects';
import type {
  ReleaseRequestAutomationDto,
  ReleaseRequestDto,
  ReleaseStepRunDto,
} from '../../api/release';
import { isLiveStep } from './release-steps';

/** qits-release's live stream (`streamReleaseRequests`), on its own origin. */
export const RELEASE_LIVE_PATH = '/release/api/live';

/** The rows a request's stream has that a page reads, by kind. */
interface LiveRows {
  readonly request: ReleaseRequestDto;
  readonly step: ReleaseStepRunDto;
  readonly automation: ReleaseRequestAutomationDto;
}
type LiveKind = keyof LiveRows;
type RowsById<K extends LiveKind> = ReadonlyMap<string, LiveRows[K]>;

const noRows = (): { [K in LiveKind]: Map<string, LiveRows[K]> } => ({
  request: new Map(),
  step: new Map(),
  automation: new Map(),
});

/**
 * One release request as its live stream tells it (`?request=`, qits-5566): its row, its steps and
 * its fold's automations, each as its read door answers it. A kind the app does not read (the
 * worktrees and the volume of its checkout) or does not know is passed over.
 *
 * On a new connection the rows held stay until `ready`; then those that came take their place, so
 * one that did not come is gone and nothing on the page goes blank meanwhile.
 */
export class RequestLive implements LiveReader {
  private readonly rows = {
    request: signal<RowsById<'request'>>(new Map()),
    step: signal<RowsById<'step'>>(new Map()),
    automation: signal<RowsById<'automation'>>(new Map()),
  };
  private readonly ends = signal(0);
  /** What a new connection brought so far; undefined once it is ready. */
  private arriving: ReturnType<typeof noRows> | undefined;
  private held = false;

  /** The request; undefined until the stream was ready. */
  readonly request = computed(
    (): ReleaseRequestDto | undefined => this.rows.request().values().next().value,
  );
  /** Its step runs, by id. */
  readonly steps = this.rows.step.asReadonly();
  /** Its fold's automations, in the door's order. */
  readonly automations = computed(() => [...this.rows.automation().values()]);
  /** Moves each time a step ended: then its tests, coverage and use may read differently. */
  readonly stepsEnded = this.ends.asReadonly();

  /** Shows `request`, a change's answer, until the stream tells the next one. */
  put(request: { readonly qualifiedId?: string }): void {
    if (!this.held || !request.qualifiedId) return;
    this.rows.request.set(new Map([[request.qualifiedId, request as ReleaseRequestDto]]));
  }

  started(): void {
    this.arriving = noRows();
  }

  frame({ kind, id, row, gone }: LiveFrame): void {
    if (!isLiveKind(kind) || id === undefined || (!gone && !row)) return;
    if (this.arriving) {
      const rows = this.arriving[kind] as Map<string, unknown>;
      if (gone) rows.delete(id);
      else rows.set(id, row);
      return;
    }
    if (kind === 'step' && !gone && this.endedBy(id, row as ReleaseStepRunDto)) {
      this.ends.update((n) => n + 1);
    }
    const held = this.rows[kind];
    const next = new Map<string, unknown>(held());
    if (gone) next.delete(id);
    else next.set(id, row);
    (held as { set(rows: ReadonlyMap<string, unknown>): void }).set(next);
  }

  ready(): void {
    const arrived = this.arriving;
    if (!arrived) return;
    this.arriving = undefined;
    // What ended while the stream was away; at the first connection the page has read nothing yet.
    if (this.held && [...arrived.step].some(([id, step]) => this.endedBy(id, step))) {
      this.ends.update((n) => n + 1);
    }
    this.held = true;
    this.rows.request.set(arrived.request);
    this.rows.step.set(arrived.step);
    this.rows.automation.set(arrived.automation);
  }

  private endedBy(id: string, step: ReleaseStepRunDto): boolean {
    const before = this.rows.step().get(id);
    return !isLiveStep(step.state) && (!before || isLiveStep(before.state));
  }
}

const isLiveKind = (kind: string): kind is LiveKind =>
  kind === 'request' || kind === 'step' || kind === 'automation';

/**
 * Which release requests of some projects changed, as one live stream tells it (`?project=`,
 * repeated; without it, of all): the
 * qualified ids of the requests that changed, or whose place in the queue moved.
 */
export type ProjectLive = LiveChanges<string>;

/**
 * Follows the request `ref` names, while the caller lives. Call it in an injection context. What the
 * stream tells is not on qits-events, or only for as long as an older qits-release may answer: while
 * it is `away` its readers use the events and the read doors instead.
 */
export function followRequest(
  ref: () => string | undefined,
): Signal<Followed<RequestLive> | undefined> {
  return followSubject(ref, (streams, name) =>
    streams.subject(
      'release',
      `${RELEASE_LIVE_PATH}?request=${encodeURIComponent(name)}`,
      () => new RequestLive(),
    ),
  );
}

/**
 * Follows the requests of `projects` (none named: of all) on one stream, as {@link followRequest} does
 * a request. Readers of the same projects share it.
 */
export function followProjects(
  projects: () => ProjectSet | undefined,
): Signal<Followed<ProjectLive> | undefined> {
  const path = () => {
    const named = projects();
    if (!named) return undefined;
    const query = new URLSearchParams(
      (projectQuery(named).project ?? []).map((slug) => ['project', slug]),
    );
    return query.size ? `${RELEASE_LIVE_PATH}?${query}` : RELEASE_LIVE_PATH;
  };
  return followSubject(path, (streams, address) =>
    streams.subject('release', address, () => new LiveChanges(idsOf('requests'))),
  );
}
