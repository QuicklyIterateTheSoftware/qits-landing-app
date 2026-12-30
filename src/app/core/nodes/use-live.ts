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

/**
 * How long after it seemed that nodes-control has no stream it is tried again, up to twice this: it may
 * have been down for longer, or was released since.
 */
export const USE_AGAIN_MS = 3 * 60_000;

/** The frame for a subject that the caller may not see. The connection goes on with the others. */
const USE_REFUSED = 'refused';

/** What the stream says of a subject: its row, or null when nothing of it is known to run. */
export type Told = object | null;

const keyOf = ({ kind, id }: UseSubject) => `${kind}/${id}`;

interface Held {
  readonly subject: UseSubject;
  /** 0 for a while after the last one left: nodes-control does not send again what this tab has. */
  holders: number;
  /** The list that had it first; Infinity while it is in none. */
  since: number;
  /** The first list without it; Infinity while nodes-control was not told that nobody holds it. */
  dropped: number;
  /** The present connection has said what it uses, and that still counts. */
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
  readonly againAfterMs = USE_AGAIN_MS;
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly open = inject(USE_SOURCE);
  private readonly page = inject(PageVisibility);
  private readonly origins = inject(PlatformOrigins);

  private readonly held = new Map<string, Held>();
  private readonly stream = signal<LiveStream | undefined>(undefined);
  private source: UseSource | null = null;
  private list = 0;
  /** The newest list that is complete. */
  private complete = 0;
  /** What the present connection may not tell. */
  private readonly refused = new Set<string>();
  private asking = false;
  private leaving: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.end());
  }

  /** What the stream says of `subject`, undefined while it says nothing or nobody holds it. */
  told(subject: UseSubject): Told | undefined {
    if (this.stream()?.mode() !== 'live') return undefined;
    const entry = this.held.get(keyOf(subject));
    return entry?.holders ? entry.told() : undefined;
  }

  /** Has the stream carry `subject` until the answered function is called. */
  hold(subject: UseSubject): () => void {
    clearTimeout(this.leaving);
    const key = keyOf(subject);
    const entry: Held = this.held.get(key) ?? {
      subject,
      holders: 0,
      since: Infinity,
      dropped: Infinity,
      heard: false,
      told: signal<Told | undefined>(undefined),
    };
    if (entry.holders++ === 0) {
      if (entry.dropped !== Infinity) entry.since = entry.dropped = Infinity;
      // At the end, so that it takes no other's place among the first USE_SUBJECTS.
      this.held.delete(key);
      this.held.set(key, entry);
      this.changed();
    }
    let holds = true;
    return () => {
      if (!holds) return;
      holds = false;
      if (--entry.holders > 0) return;
      if (this.shown().length) this.changed();
      // The next page often shows something as well, on the same connection.
      else this.leaving = setTimeout(() => this.end(), LIVE_LINGER_MS);
    };
  }

  started(): void {}

  frame({ kind, id, row, gone }: LiveFrame): void {
    if (kind === USE_REFUSED) {
      // Its id is the subject's `kind/id`. `ready` tells it from what uses nothing.
      if (gone) this.refused.delete(`${id}`);
      else this.refused.add(`${id}`);
      return;
    }
    const entry = this.held.get(`${kind}/${id}`);
    if (!entry || entry.since === Infinity) return;
    if (!gone && row) {
      entry.heard = true;
      entry.told.set(row as object);
    } else if (entry.dropped !== Infinity) {
      // It ends only because it is not in the list any more.
      entry.heard = false;
      entry.told.set(undefined);
    } else if (entry.since > this.complete) {
      // The end of a list before the one that has it again: what comes until `ready` counts.
      entry.heard = false;
    } else {
      entry.told.set(null);
    }
  }

  /** What was in the list and has no row by now uses nothing that is known, or is refused. */
  ready({ list = 0 }: LiveFrame): void {
    this.complete = list;
    for (const [key, { holders, since, dropped, heard, told }] of this.held) {
      if (!holders && dropped <= list) this.held.delete(key);
      else if (since <= list && !heard) told.set(this.refused.has(key) ? undefined : null);
    }
  }

  private shown(): Held[] {
    return [...this.held.values()].filter(({ holders }) => holders > 0);
  }

  /** Forgets what nobody holds. */
  private forget(): void {
    for (const [key, { holders }] of this.held) if (!holders) this.held.delete(key);
  }

  /** Asks for the list as it is, once for all that changes at the same moment. */
  private changed(): void {
    if (this.asking || !this.browser) return;
    this.asking = true;
    queueMicrotask(() => {
      this.asking = false;
      if (!this.shown().length) return;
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
    this.forget();
    this.refused.clear();
    for (const entry of this.held.values()) {
      entry.heard = false;
      entry.since = Infinity;
    }
    if (this.source) this.ask();
    return this.source;
  }

  private ask(): void {
    const list = ++this.list;
    const shown = this.shown();
    const asked = shown.slice(0, USE_SUBJECTS);
    for (const entry of asked) entry.since = Math.min(entry.since, list);
    for (const entry of shown.slice(USE_SUBJECTS)) {
      entry.since = Infinity;
      entry.heard = false;
      entry.told.set(undefined);
    }
    for (const entry of this.held.values())
      if (!entry.holders) entry.dropped = Math.min(entry.dropped, list);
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
    this.forget();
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
