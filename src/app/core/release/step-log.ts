import { ansiSegments, stripAnsi, type AnsiSegment } from './ansi';
import type { ReleaseStepLogPage } from './release-steps.consumes';

/**
 * A step's log as the step page and the request page show it (qits-3953, qits-4008), read page by
 * page from qits-release (`getReleaseRequestStepLog`). A line may come led by docker's RFC 3339
 * timestamp (a lease's own log); the page shows its time of day apart from the text, and the text
 * in its colours (`ansiSegments`).
 *
 * The lines are parsed as the pages come (`withPage`): a page adds its whole lines to the ones
 * read, and the text after its last newline waits as `partial` for the rest of its line. So a log
 * followed for minutes is never parsed again from its start.
 */

/** One line of the log: its time of day (UTC), the instant it carried, and its coloured text. */
export interface LogLine {
  readonly key: number;
  /** `HH:MM:SS`; `''` for a line without a timestamp. */
  readonly time: string;
  readonly at: string;
  readonly segments: readonly AnsiSegment[];
}

/** What has been read of a step's log so far. */
export interface StepLogState {
  /** Every whole line read, in order. */
  readonly lines: readonly LogLine[];
  /** The text after the last newline read: the start of a line still being written. */
  readonly partial: string;
  /** Where the next page starts (`after`); null before the first page or when none was named. */
  readonly next: string | null;
  /** The last page said more is there now. */
  readonly truncated: boolean;
  /** `LEASE` while the container lives, `STORED` for the log kept when the step ended. */
  readonly source: string;
  /** The stored log had lines left out, each place marked by a line of its own. */
  readonly cut: boolean;
  /** `loading` until the first page answered, `error` when a read failed. */
  readonly status: 'loading' | 'loaded' | 'error';
}

/** Nothing read yet. */
export const NO_LOG: StepLogState = {
  lines: [],
  partial: '',
  next: null,
  truncated: false,
  source: '',
  cut: false,
  status: 'loading',
};

const STAMP = /^(\d{4}-\d{2}-\d{2}T(\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))(?: |$)/;

/** One line's text as a {@link LogLine} with the key `key`. */
export function logLine(line: string, key: number): LogLine {
  const stamp = STAMP.exec(line);
  const body = stamp ? line.slice(stamp[0].length) : line;
  return {
    key,
    time: stamp ? stamp[2] : '',
    at: stamp ? stamp[1] : '',
    segments: ansiSegments(body),
  };
}

/** `text` as lines, each with its time apart. A last empty line (the text's end) is left out. */
export function logLines(text: string): readonly LogLine[] {
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines.map(logLine);
}

/** `lines` with `text` added after `partial`: the whole lines parsed, the rest the new partial. */
function appended(
  lines: readonly LogLine[],
  partial: string,
  text: string,
): { readonly lines: readonly LogLine[]; readonly partial: string } {
  if (!text) return { lines, partial };
  const parts = (partial + text).split('\n');
  const rest = parts.pop() ?? '';
  if (!parts.length) return { lines, partial: rest };
  return {
    lines: [...lines, ...parts.map((line, i) => logLine(line, lines.length + i))],
    partial: rest,
  };
}

/**
 * `state` with `page` read after it. The first STORED page after live (or no) pages is the log the
 * service kept, from its start, so it takes the place of what was read from the container; every
 * other page adds its lines.
 */
export function withPage(state: StepLogState, page: ReleaseStepLogPage): StepLogState {
  const stored = page.source === 'STORED';
  const restart = stored && state.source !== 'STORED';
  const base = restart ? { lines: [], partial: '' } : state;
  const { lines, partial } = appended(base.lines, base.partial, page.text ?? '');
  return {
    lines,
    partial,
    next: page.next || (restart ? null : state.next),
    truncated: page.truncated === true,
    source: page.source ?? '',
    cut: stored && page.cut === true,
    status: 'loaded',
  };
}

/** Every line to draw: the whole ones and, last, the one still being written. */
export function shownLines(state: StepLogState): readonly LogLine[] {
  return state.partial ? [...state.lines, logLine(state.partial, state.lines.length)] : state.lines;
}

/** The log as plain text, its colours stripped: what "Download log" saves. */
export function plainLog(state: StepLogState): string {
  const line = (l: LogLine) => (l.at ? `${l.at} ` : '') + l.segments.map((s) => s.text).join('');
  const whole = state.lines.map((l) => `${line(l)}\n`).join('');
  return state.partial ? whole + stripAnsi(state.partial) : whole;
}
