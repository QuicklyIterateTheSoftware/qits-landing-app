import { signal } from '@angular/core';
import type { Subscription } from 'rxjs';
import type { LiveSource, LiveSourceFactory } from './live-source';
import type { PageVisibility } from './page-visibility';

/** How long a first connection may take before its readers read the doors themselves. */
export const LIVE_CONNECT_WAIT_MS = 3_000;
/** How long a lost stream may take to come back before its readers follow the events again. */
export const LIVE_GRACE_MS = 10_000;
/** The first and the longest pause before a lost stream is opened again; each is up to 3 times it. */
export const LIVE_RECONNECT_MIN_MS = 1_000;
export const LIVE_RECONNECT_MAX_MS = 10_000;
/** A stream sends a `ping` every 25 s: one that says nothing for this long is dead. */
export const LIVE_SILENCE_MS = 60_000;
/** How long a tab is hidden before its streams are closed. */
export const LIVE_HIDDEN_MS = 30_000;

/** One frame of a live stream. */
export interface LiveFrame {
  readonly kind: string;
  readonly id?: string;
  readonly ids?: readonly string[];
  readonly row?: unknown;
  readonly gone?: boolean;
  /** Of `ready`: the number of the list that is complete, on a stream that takes lists. */
  readonly list?: number;
}

/** What a subject makes of its stream's frames. */
export interface LiveReader {
  /** A connection is opened: what comes until {@link ready} is the present state, all of it. */
  started(): void;
  frame(frame: LiveFrame): void;
  ready(frame: LiveFrame): void;
  /** Whether only another stream has such a frame: the service is from before this one. */
  foreign?(frame: LiveFrame): boolean;
  /**
   * For a door that does not say why it failed: a 404 is tried again after this long, up to twice it,
   * and when a tab that was hidden is shown. Without it a 404 is final.
   */
  readonly againAfterMs?: number;
}

/**
 * Whether a stream tells its subject: `connecting` until the first answer; `live` while it does, a
 * short gap included; `away` when it does not, so its readers use the events and the read doors.
 */
export type LiveMode = 'connecting' | 'live' | 'away';

/** Refusals that a new try does not change; a 404 is one only for a stream that never was live. */
const FINAL: ReadonlySet<number> = new Set([400, 403, 409]);

/**
 * One live stream of a service (qits-5566): server-sent events without a name, each a JSON
 * {@link LiveFrame}, the present state first and then `ready`.
 *
 * - Lost (dropped, ended with its token or a deployment, silent for {@link LIVE_SILENCE_MS}, or
 *   refused with a 401 or a 5xx), it is opened again with a new token after a growing pause.
 *   Its readers keep what they have for {@link LIVE_GRACE_MS}; then the stream is `away` until
 *   it is ready again.
 * - Refused for good, it is `away` and not opened again: a 404 is a service from before the
 *   stream, or a subject that is not there, which the read door then says. A frame that is
 *   {@link LiveReader.foreign} counts as a 404. With {@link LiveReader.againAfterMs} a 404 is not final.
 * - In a tab hidden for {@link LIVE_HIDDEN_MS} it is closed, and opened again when the tab is shown.
 */
export class LiveStream {
  private readonly current = signal<LiveMode>('connecting');
  /** Whether the stream tells its subject now. */
  readonly mode = this.current.asReadonly();

  private source: LiveSource | undefined;
  private readyAt: number | undefined;
  private backoff = LIVE_RECONNECT_MIN_MS;
  /** Closed, or refused for good. */
  private over = false;
  /** Closed for as long as the tab is hidden. */
  private resting = false;
  private everLive = false;

  private patience: ReturnType<typeof setTimeout> | undefined;
  private silence: ReturnType<typeof setTimeout> | undefined;
  private again: ReturnType<typeof setTimeout> | undefined;
  private hiding: ReturnType<typeof setTimeout> | undefined;
  private readonly visibility: readonly Subscription[];
  private waiting: (() => void)[] = [];

  constructor(
    private readonly url: string,
    private readonly reader: LiveReader,
    private readonly open: LiveSourceFactory,
    private readonly page: PageVisibility,
  ) {
    this.visibility = [
      page.hid.subscribe(() => this.hidden()),
      page.shown.subscribe(() => this.shown()),
    ];
    this.giveUpAfter(LIVE_CONNECT_WAIT_MS);
    this.connect();
    if (page.hidden()) this.hidden();
  }

  /** Resolves once the stream is `live` or `away`. */
  settled(): Promise<void> {
    if (this.current() !== 'connecting') return Promise.resolve();
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  /** Ends the stream; it is not opened again. */
  close(): void {
    this.over = true;
    this.disconnect();
    clearTimeout(this.patience);
    clearTimeout(this.hiding);
    this.visibility.forEach((subscription) => subscription.unsubscribe());
    if (this.current() === 'connecting') this.become('away');
  }

  private become(mode: LiveMode): void {
    this.current.set(mode);
    const waiting = this.waiting;
    this.waiting = [];
    waiting.forEach((resolve) => resolve());
  }

  private giveUpAfter(ms: number): void {
    clearTimeout(this.patience);
    this.patience = setTimeout(() => {
      this.patience = undefined;
      this.become('away');
    }, ms);
  }

  private connect(): void {
    this.disconnect();
    const source = this.open(this.url);
    if (!source) {
      this.refuse();
      return;
    }
    this.source = source;
    this.reader.started();
    this.heard();
    source.onmessage = (message) => {
      if (this.source !== source) return;
      this.heard();
      const frame = parse(message.data);
      if (frame) this.told(frame);
    };
    source.onerror = () => {
      if (this.source === source) this.lost(source.refused);
    };
  }

  private told(frame: LiveFrame): void {
    if (frame.kind === 'ping') return;
    if (frame.kind !== 'ready') {
      // An older service ignores the query it does not know: the same as its 404 for a path.
      if (this.reader.foreign?.(frame)) this.lost(404);
      else this.reader.frame(frame);
      return;
    }
    this.readyAt = Date.now();
    this.everLive = true;
    clearTimeout(this.patience);
    this.patience = undefined;
    this.reader.ready(frame);
    this.become('live');
  }

  /** The stream said something, or was opened: it has {@link LIVE_SILENCE_MS} for the next frame. */
  private heard(): void {
    clearTimeout(this.silence);
    this.silence = setTimeout(() => this.lost(undefined), LIVE_SILENCE_MS);
  }

  /** The connection ended, or was refused with the status `refused`. */
  private lost(refused: number | undefined): void {
    // Only a connection that lasted starts the pauses over: one that ends at once is no better.
    const lasted = this.readyAt !== undefined && Date.now() - this.readyAt >= LIVE_GRACE_MS;
    if (lasted) this.backoff = LIVE_RECONNECT_MIN_MS;
    this.disconnect();
    if (refused !== undefined && (FINAL.has(refused) || (refused === 404 && !this.everLive))) {
      const wait = refused === 404 ? this.reader.againAfterMs : undefined;
      this.refuse(wait === undefined);
      if (wait) this.again = setTimeout(() => this.connect(), wait * (1 + Math.random()));
      return;
    }
    if (this.current() === 'connecting') {
      clearTimeout(this.patience);
      this.patience = undefined;
      this.become('away');
    } else if (this.current() === 'live' && this.patience === undefined) {
      this.giveUpAfter(LIVE_GRACE_MS);
    }
    // Spread, so that a deployment does not bring every open tab back in the same second.
    const pause = this.backoff * (1 + 2 * Math.random());
    this.backoff = Math.min(this.backoff * 2, LIVE_RECONNECT_MAX_MS);
    this.again = setTimeout(() => this.connect(), pause);
  }

  private refuse(final = true): void {
    this.over = final;
    clearTimeout(this.patience);
    this.patience = undefined;
    this.become('away');
  }

  private disconnect(): void {
    clearTimeout(this.silence);
    clearTimeout(this.again);
    this.readyAt = undefined;
    const source = this.source;
    this.source = undefined;
    source?.close();
  }

  private hidden(): void {
    if (this.over) return;
    clearTimeout(this.hiding);
    this.hiding = setTimeout(() => {
      if (this.over || !this.page.hidden()) return;
      this.resting = true;
      this.disconnect();
      clearTimeout(this.patience);
      this.patience = undefined;
    }, LIVE_HIDDEN_MS);
  }

  private shown(): void {
    clearTimeout(this.hiding);
    if (!this.resting || this.over) return;
    this.resting = false;
    this.backoff = LIVE_RECONNECT_MIN_MS;
    if (this.current() !== 'away') this.giveUpAfter(LIVE_GRACE_MS);
    this.connect();
  }
}

/** A frame's JSON, or undefined when it is not a {@link LiveFrame}. */
function parse(data: string): LiveFrame | undefined {
  try {
    const value: unknown = JSON.parse(data);
    return value && typeof (value as LiveFrame).kind === 'string'
      ? (value as LiveFrame)
      : undefined;
  } catch {
    return undefined;
  }
}
