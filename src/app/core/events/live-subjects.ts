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
import { PlatformOrigins, type PlatformApp } from '$core/platform/platform-origins';
import { LIVE_SOURCE } from './live-source';
import { LiveStream, type LiveFrame, type LiveMode, type LiveReader } from './live-stream';
import { PageVisibility } from './page-visibility';

/** How long a subject nobody follows keeps its stream: the next page often follows the same one. */
export const LIVE_LINGER_MS = 2_000;

/**
 * The reader of a stream that only says what changed (qits-5566, qits-5603): `pick` takes from a
 * frame what it names, nothing of a frame that is not meant. What it was before, the read door says.
 * `foreign` knows the frames that only another stream has ({@link LiveReader.foreign}).
 */
export class LiveChanges<T> implements LiveReader {
  private readonly connections = signal(0);
  private readonly told = new Subject<readonly T[]>();

  /** Moves each time the stream is ready: what is read from then on misses no change. */
  readonly readies = this.connections.asReadonly();
  /** What changed, by frame. */
  readonly changed = this.told.asObservable();

  constructor(
    private readonly pick: (frame: LiveFrame) => readonly T[] | undefined,
    readonly foreign: (frame: LiveFrame) => boolean = () => false,
  ) {}

  started(): void {}

  frame(frame: LiveFrame): void {
    const changed = this.pick(frame);
    if (changed?.length) this.told.next(changed);
  }

  ready(): void {
    this.connections.update((n) => n + 1);
  }
}

/** The ids of the frames of `kind`, for {@link LiveChanges}. */
export const idsOf =
  (kind: string) =>
  (frame: LiveFrame): readonly string[] | undefined =>
    frame.kind === kind ? frame.ids : undefined;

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
 * The live streams of the services (qits-5566, qits-5603): one for each subject that somebody in the
 * tab follows ({@link followSubject}), closed shortly after the last one left. What a stream tells
 * is not on qits-events, or only for as long as an older service may answer: while it is `away` its
 * readers use the events and the read doors instead ({@link isAway}).
 */
@Injectable({ providedIn: 'root' })
export class LiveSubjects {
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

  /** The subject at `path` (its query included) of `service`, with the reader `reader` makes for it. */
  subject<T extends LiveReader>(service: PlatformApp, path: string, reader: () => T): Followed<T> {
    const url = `${this.origins.api(service)}${path}`;
    const known = this.shared.get(url);
    if (known) return known as Shared<T>;
    const live = reader();
    const stream = new LiveStream(url, live, this.browser ? this.open : () => null, this.page);
    const entry: Shared<T> = {
      live,
      stream,
      mode: stream.mode,
      settled: () => stream.settled(),
      followers: 0,
      lingering: undefined,
    };
    this.shared.set(url, entry);
    this.linger(entry);
    return entry;
  }

  private linger(entry: Shared<unknown>): void {
    clearTimeout(entry.lingering);
    entry.lingering = setTimeout(() => {
      for (const [url, held] of this.shared) if (held === entry) this.shared.delete(url);
      entry.stream.close();
    }, LIVE_LINGER_MS);
  }
}

/**
 * Follows the subject that `open` makes of `name`, while the caller lives; none while `name` is
 * undefined. Call it in an injection context.
 */
export function followSubject<T>(
  name: () => string | undefined,
  open: (streams: LiveSubjects, name: string) => Followed<T>,
): Signal<Followed<T> | undefined> {
  assertInInjectionContext(followSubject);
  const streams = inject(LiveSubjects);
  const named = computed(name);
  const followed = computed(() => {
    const subject = named();
    return subject ? untracked(() => open(streams, subject)) : undefined;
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
