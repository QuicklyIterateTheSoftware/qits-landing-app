import { ansiSegments, type AnsiSegment } from './ansi';
import type { ReleaseStepLogPage } from './release-steps.consumes';

/**
 * A step's log as the step page shows it (qits-3953), read page by page from qits-release
 * (`getReleaseRequestStepLog`). Each line comes led by docker's RFC 3339 timestamp; the page shows
 * its time of day apart from the text, and the text in its colours (`ansiSegments`).
 */

/** What has been read of a step's log so far. */
export interface StepLogState {
  /** Every line read, in order. */
  readonly text: string;
  /** Where the next page starts (`after`); null before the first page or when none was named. */
  readonly next: string | null;
  /** The last page said more is there now. */
  readonly truncated: boolean;
  /** `LEASE` while the container lives, `STORED` for the tail kept when the step failed. */
  readonly source: string;
  /** `loading` until the first page answered, `error` when a read failed. */
  readonly status: 'loading' | 'loaded' | 'error';
}

/** Nothing read yet. */
export const NO_LOG: StepLogState = {
  text: '',
  next: null,
  truncated: false,
  source: '',
  status: 'loading',
};

/**
 * `state` with `page` read after it. A stored tail is the whole log the service kept, so it
 * replaces what was read from the container; a live page adds its lines.
 */
export function withPage(state: StepLogState, page: ReleaseStepLogPage): StepLogState {
  const stored = page.source === 'STORED';
  return {
    text: stored ? (page.text ?? '') : state.text + (page.text ?? ''),
    next: page.next || state.next,
    truncated: page.truncated === true,
    source: page.source ?? '',
    status: 'loaded',
  };
}

/** One line of the log: its time of day (UTC), the instant it carried, and its coloured text. */
export interface LogLine {
  readonly key: number;
  /** `HH:MM:SS`; `''` for a line without a timestamp. */
  readonly time: string;
  readonly at: string;
  readonly segments: readonly AnsiSegment[];
}

const STAMP = /^(\d{4}-\d{2}-\d{2}T(\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))(?: |$)/;

/** `text` as lines, each with its time apart. A last empty line (the text's end) is left out. */
export function logLines(text: string): readonly LogLine[] {
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines.map((line, key) => {
    const stamp = STAMP.exec(line);
    const body = stamp ? line.slice(stamp[0].length) : line;
    return {
      key,
      time: stamp ? stamp[2] : '',
      at: stamp ? stamp[1] : '',
      segments: ansiSegments(body),
    };
  });
}
