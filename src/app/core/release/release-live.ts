import { isPlatformBrowser } from '@angular/common';
import {
  assertInInjectionContext,
  computed,
  DestroyRef,
  effect,
  inject,
  Injectable,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { Subject } from 'rxjs';
import { LIVE_SOURCE } from '$core/events/live-source';
import {
  LiveStream,
  type LiveFrame,
  type LiveMode,
  type LiveReader,
} from '$core/events/live-stream';
import { PageVisibility } from '$core/events/page-visibility';
import { PlatformOrigins } from '$core/platform/platform-origins';
import type {
  ReleaseRequestAutomationDto,
  ReleaseRequestDto,
  ReleaseStepRunDto,
} from '../../api/release';
import { isLiveStep } from './release-steps';

/** qits-release's live stream (`streamReleaseRequests`), on its own origin. */
export const RELEASE_LIVE_PATH = '/release/api/live';

/** How long a subject nobody follows keeps its stream: the next page often follows the same one. */
export const LIVE_LINGER_MS = 2_000;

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

/** Which of a project's release requests changed, as its live stream tells it (`?project=`). */
export class ProjectLive implements LiveReader {
  private readonly connections = signal(0);
  private readonly told = new Subject<readonly string[]>();

  /** Moves each time the stream is ready: what is read from then on misses no change. */
  readonly readies = this.connections.asReadonly();
  /** The qualified ids of the requests that changed, or whose place in the queue moved. */
  readonly changed = this.told.asObservable();

  started(): void {}

  frame({ kind, ids }: LiveFrame): void {
    if (kind === 'requests' && ids?.length) this.told.next(ids);
  }

  ready(): void {
    this.connections.update((n) => n + 1);
  }
}

/** A subject with its stream, shared by everything in the tab that follows it. */
export interface Followed<T> {
  readonly live: T;
  readonly mode: Signal<LiveMode>;
  /** Resolves once {@link mode} is no longer `connecting`. */
  settled(): Promise<void>;
}

interface Shared<T> extends Followed<T> {
  readonly stream: LiveStream;
  followers: number;
  lingering: ReturnType<typeof setTimeout> | undefined;
}

/**
 * qits-release's live streams (qits-5566): one for each release request and each project somebody
 * in the tab follows, closed shortly after the last one left. What it tells is not on qits-events,
 * or only for as long as an older qits-release may answer: while a stream is `away` its readers use
 * the events and the read doors instead. Follow one with {@link followRequest} or
 * {@link followProject}.
 */
@Injectable({ providedIn: 'root' })
export class ReleaseLive {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly open = inject(LIVE_SOURCE);
  private readonly page = inject(PageVisibility);
  private readonly origins = inject(PlatformOrigins);
  private readonly shared = new Map<string, Shared<unknown>>();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      for (const entry of this.shared.values()) {
        clearTimeout(entry.lingering);
        entry.stream.close();
      }
    });
  }

  request(ref: string): Followed<RequestLive> {
    return this.subject(`request=${encodeURIComponent(ref)}`, () => new RequestLive());
  }

  project(slug: string): Followed<ProjectLive> {
    return this.subject(`project=${encodeURIComponent(slug)}`, () => new ProjectLive());
  }

  /** Keeps the subject's stream open until the answered function is called. */
  hold(followed: Followed<unknown>): () => void {
    const entry = followed as Shared<unknown>;
    entry.followers++;
    clearTimeout(entry.lingering);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      if (--entry.followers === 0) this.linger(entry);
    };
  }

  private subject<T extends LiveReader>(query: string, reader: () => T): Followed<T> {
    const known = this.shared.get(query);
    if (known) return known as Shared<T>;
    const live = reader();
    const stream = new LiveStream(
      `${this.origins.api('release')}${RELEASE_LIVE_PATH}?${query}`,
      live,
      this.browser ? this.open : () => null,
      this.page,
    );
    const entry: Shared<T> = {
      live,
      stream,
      mode: stream.mode,
      settled: () => stream.settled(),
      followers: 0,
      lingering: undefined,
    };
    this.shared.set(query, entry);
    this.linger(entry);
    return entry;
  }

  private linger(entry: Shared<unknown>): void {
    clearTimeout(entry.lingering);
    entry.lingering = setTimeout(() => {
      for (const [query, held] of this.shared) if (held === entry) this.shared.delete(query);
      entry.stream.close();
    }, LIVE_LINGER_MS);
  }
}

/** Follows the request `ref` names, while the caller lives. Call it in an injection context. */
export function followRequest(
  ref: () => string | undefined,
): Signal<Followed<RequestLive> | undefined> {
  assertInInjectionContext(followRequest);
  const streams = inject(ReleaseLive);
  return follow(streams, ref, (name) => streams.request(name));
}

/** Follows the project `slug` names, while the caller lives. Call it in an injection context. */
export function followProject(
  slug: () => string | undefined,
): Signal<Followed<ProjectLive> | undefined> {
  assertInInjectionContext(followProject);
  const streams = inject(ReleaseLive);
  return follow(streams, slug, (name) => streams.project(name));
}

function follow<T>(
  streams: ReleaseLive,
  name: () => string | undefined,
  open: (name: string) => Followed<T>,
): Signal<Followed<T> | undefined> {
  const named = computed(name);
  const followed = computed(() => {
    const subject = named();
    return subject ? untracked(() => open(subject)) : undefined;
  });
  effect((onCleanup) => {
    const subject = followed();
    if (subject) onCleanup(streams.hold(subject));
  });
  return followed;
}

/** Whether the subject's readers use the events and the read doors: no stream tells it. */
export function isAway(followed: Followed<unknown> | undefined): boolean {
  return !followed || followed.mode() === 'away';
}
