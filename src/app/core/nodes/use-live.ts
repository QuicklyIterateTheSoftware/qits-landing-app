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
  type WritableSignal,
} from '@angular/core';
import { LiveStream, type LiveFrame, type LiveReader } from '$core/events/live-stream';
import { LIVE_LINGER_MS } from '$core/events/live-subjects';
import { PageVisibility } from '$core/events/page-visibility';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { USE_SOURCE, type UseSource, type UseSubject } from './use-source';

/** nodes-control's live stream of what containers and nodes use (nodes-153), on its own origin. */
export const USE_LIVE_PATH = '/nodes/api/use/live';

/** The most subjects that nodes-control takes on one connection. What comes later is only read. */
export const USE_SUBJECTS = 200;

/** The frame for a subject that the caller may not see. The connection goes on with the others. */
const USE_REFUSED = 'refused';

/** What the stream says of a subject: its row, or null when nothing of it is known to run. */
export type Told = object | null;

const keyOf = ({ kind, id }: UseSubject) => `${kind}/${id}`;

interface Held {
  readonly subject: UseSubject;
  holders: number;
  /** The list that had it first. */
  since: number;
  /** The present connection has said something of it. */
  heard: boolean;
  /** Undefined until a connection has. */
  readonly told: WritableSignal<Told | undefined>;
}

/**
 * The one connection of the tab to nodes-control's stream of use (nodes-153). It carries whatever the
 * tab shows: each {@link followUse} adds its subject to the list, and takes it out again when it
 * leaves, without a new connection. Nobody asks for anything: no connection.
 *
 * nodes-control has the agents measure for it only while somebody watches, so a tab that is hidden for
 * a while closes it, as `LiveStream` does.
 */
@Injectable({ providedIn: 'root' })
export class UseLive implements LiveReader {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly open = inject(USE_SOURCE);
  private readonly page = inject(PageVisibility);
  private readonly origins = inject(PlatformOrigins);

  private readonly held = new Map<string, Held>();
  private readonly stream = signal<LiveStream | undefined>(undefined);
  private source: UseSource | null = null;
  private list = 0;
  private asking = false;
  private leaving: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.end());
  }

  /** What the stream says of `subject`, undefined while it says nothing or nobody holds it. */
  told(subject: UseSubject): Told | undefined {
    if (this.stream()?.mode() !== 'live') return undefined;
    return this.held.get(keyOf(subject))?.told();
  }

  /** Has the stream carry `subject` until the answered function is called. */
  hold(subject: UseSubject): () => void {
    clearTimeout(this.leaving);
    const key = keyOf(subject);
    const entry: Held = this.held.get(key) ?? {
      subject,
      holders: 0,
      since: Infinity,
      heard: false,
      told: signal<Told | undefined>(undefined),
    };
    entry.holders++;
    this.held.set(key, entry);
    if (entry.holders === 1) this.changed();
    let holds = true;
    return () => {
      if (!holds) return;
      holds = false;
      if (--entry.holders > 0) return;
      this.held.delete(key);
      if (this.held.size) this.changed();
      // The next page often shows something as well, on the same connection.
      else this.leaving = setTimeout(() => this.end(), LIVE_LINGER_MS);
    };
  }

  started(): void {}

  frame({ kind, id, row, gone }: LiveFrame): void {
    if (kind === USE_REFUSED) {
      // Its id is the subject's `kind/id`. No figures is not the same as nothing that runs.
      const entry = this.held.get(`${id}`);
      if (entry) entry.heard = true;
      entry?.told.set(undefined);
      return;
    }
    const entry = this.held.get(`${kind}/${id}`);
    if (!entry) return;
    entry.heard = true;
    entry.told.set(gone || !row ? null : (row as object));
  }

  /** What was in the list and has no row by now uses nothing that is known. */
  ready({ list = 0 }: LiveFrame): void {
    for (const { since, heard, told } of this.held.values())
      if (since <= list && !heard) told.set(null);
  }

  /** Asks for the list as it is, once for all that changes at the same moment. */
  private changed(): void {
    if (this.asking || !this.browser) return;
    this.asking = true;
    queueMicrotask(() => {
      this.asking = false;
      if (!this.held.size) return;
      if (untracked(this.stream)) this.ask();
      else this.stream.set(new LiveStream(this.url(), this, (url) => this.connect(url), this.page));
    });
  }

  private url(): string {
    return `${this.origins.api('nodes')}${USE_LIVE_PATH}`;
  }

  /** A connection knows nothing of the one before it: all rows come again, and until then the old ones stay. */
  private connect(url: string): UseSource | null {
    this.source = this.open(url);
    for (const entry of this.held.values()) {
      entry.heard = false;
      entry.since = Infinity;
    }
    if (this.source) this.ask();
    return this.source;
  }

  private ask(): void {
    const list = ++this.list;
    const asked = [...this.held.values()].slice(0, USE_SUBJECTS);
    for (const entry of asked) entry.since = Math.min(entry.since, list);
    this.source?.ask(
      asked.map(({ subject }) => subject),
      list,
    );
  }

  private end(): void {
    clearTimeout(this.leaving);
    untracked(this.stream)?.close();
    this.source = null;
    this.stream.set(undefined);
  }
}

/**
 * What the stream says that the subject uses, while the caller lives: its row as it comes, null when
 * nothing of it is known to run, and undefined while no stream tells it, so that the read counts. Call it
 * in an injection context.
 */
export function followUse(subject: () => UseSubject | undefined): Signal<Told | undefined> {
  assertInInjectionContext(followUse);
  const live = inject(UseLive);
  const named = computed(subject, {
    equal: (a, b) => a?.kind === b?.kind && a?.id === b?.id,
  });
  // The hold is written down here, so that the reading starts over with it.
  const held = signal<UseSubject | undefined>(undefined);
  effect((onCleanup) => {
    const now = named();
    if (!now) return;
    const leave = live.hold(now);
    held.set(now);
    onCleanup(() => {
      leave();
      held.set(undefined);
    });
  });
  return computed(() => {
    const now = held();
    return now && live.told(now);
  });
}
