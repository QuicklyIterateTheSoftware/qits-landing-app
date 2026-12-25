/**
 * The references a text makes: a TypeScript port of the platform's parser, `refs/refs.go` in
 * qits-integrations-golib (qits-3639, qits-3668, qits-4982). Both run the same cases
 * (`src/testing/refs-scan.json`); change the grammar there first.
 *
 *   release-request  <prefix>-rr-<n>   qits-ci-service-rr-12
 *   idea             <slug>-i-<n>      qits-i-12
 *                    idea:<uuid>       idea:0192f3a4-...
 *   work-item        <slug>-<n>        qits-3639
 *   mention          @name             @desk
 */
export type RefKind = 'release-request' | 'idea' | 'work-item' | 'mention';

/** One reference: `text` is `source.slice(start, end)`, the offsets in string (UTF-16) units. */
export interface ScannedRef {
  readonly kind: RefKind;
  readonly text: string;
  readonly start: number;
  readonly end: number;
  /** The uuid of `idea:<uuid>` and a mention's name, lower-cased, without the prefix; else the text. */
  readonly value: string;
}

export interface ScanRefsOptions {
  /**
   * The text comes from rendered Markdown: its code marks are gone and a backtick left in it is
   * only a character, so no code is masked. The caller knows from the DOM what is code.
   */
  readonly rendered?: boolean;
}

/** Not next to a letter, a digit, `_` or `-`: what Go's `wordBounded` checks around an id. */
const BEFORE = String.raw`(?<![\p{L}\p{Nd}_-])`;
const AFTER = String.raw`(?![\p{L}\p{Nd}_-])`;

const IDEA = new RegExp(
  `${BEFORE}idea:([0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12})${AFTER}`,
  'gu',
);
const MENTION = /(?<![\p{L}\p{Nd}_@.])@([A-Za-z0-9_]+(?:[-.][A-Za-z0-9_]+)*)/gu;
/**
 * A whole word of id characters. Go tries every start and rejects the ones inside a word, so an
 * accepted id is always a whole word; matching words first keeps a long one linear here, where a
 * backtracking `<slug>-<n>` would be quadratic.
 */
export const ID_WORD = new RegExp(`${BEFORE}[A-Za-z0-9][A-Za-z0-9-]*${AFTER}`, 'gu');
const RELEASE_REQUEST_END = /-rr-[0-9]{1,18}$/;
const IDEA_END = /-i-[0-9]{1,18}$/;
const WORK_ITEM_END = /-[0-9]{1,18}$/;

/**
 * The references in `text`, not overlapping, in text order, none inside inline code or a fenced
 * block. Where two overlap, `idea:<uuid>` wins over a release request, over a mention, over
 * `<slug>-i-<n>`, over a work item.
 */
export function scanRefs(text: string, { rendered = false }: ScanRefsOptions = {}): ScannedRef[] {
  if (!text) return [];
  const masked = rendered ? text : maskCode(text);

  const ideas: ScannedRef[] = [];
  for (const match of masked.matchAll(IDEA)) ideas.push(refOf('idea', match, match[1]));
  const mentions: ScannedRef[] = [];
  for (const match of masked.matchAll(MENTION)) mentions.push(refOf('mention', match, match[1]));
  const releaseRequests: ScannedRef[] = [];
  const ideasAndWorkItems: ScannedRef[] = [];
  for (const match of masked.matchAll(ID_WORD)) {
    if (RELEASE_REQUEST_END.test(match[0])) releaseRequests.push(refOf('release-request', match));
    // One kind a word, the one that wins it: whatever overlaps the word overlaps all its readings.
    else if (IDEA_END.test(match[0])) ideasAndWorkItems.push(refOf('idea', match));
    else if (WORK_ITEM_END.test(match[0])) ideasAndWorkItems.push(refOf('work-item', match));
  }

  // By falling priority: each list keeps what the ones before it left free.
  return [releaseRequests, mentions, ideasAndWorkItems].reduce(addFree, ideas);
}

function refOf(kind: RefKind, match: RegExpExecArray, value?: string): ScannedRef {
  const text = match[0];
  return {
    kind,
    text,
    start: match.index,
    end: match.index + text.length,
    value: value === undefined ? text : value.toLowerCase(),
  };
}

/** `taken` and the `candidates` that overlap none of it, in text order; both come in text order. */
function addFree(taken: ScannedRef[], candidates: ScannedRef[]): ScannedRef[] {
  if (!candidates.length) return taken;
  const all: ScannedRef[] = [];
  let next = 0;
  for (const candidate of candidates) {
    while (next < taken.length && taken[next].end <= candidate.start) all.push(taken[next++]);
    if (next >= taken.length || candidate.end <= taken[next].start) all.push(candidate);
  }
  while (next < taken.length) all.push(taken[next++]);
  return all;
}

/**
 * `text` with its code (inline spans and fenced blocks, fences included) replaced by spaces,
 * newlines kept, so offsets stay valid.
 */
export function maskCode(text: string): string {
  if (!/[`~]/.test(text)) return text;
  const code: (readonly [start: number, end: number])[] = [];

  // Fenced blocks, line by line; the text between them is searched for spans.
  let plainStart = 0;
  let fence: { readonly mark: string; readonly length: number; readonly start: number } | undefined;
  for (let start = 0; start < text.length;) {
    const newline = text.indexOf('\n', start);
    const end = newline < 0 ? text.length : newline;
    const next = newline < 0 ? text.length : newline + 1;
    // Up to three spaces of indent, then three or more of one mark.
    const [, marks, rest] = /^ {0,3}(`{3,}|~{3,})(.*)$/su.exec(text.slice(start, end)) ?? [];
    if (marks) {
      if (!fence) {
        if (marks[0] !== '`' || !rest.includes('`')) {
          code.push(...codeSpans(text, plainStart, start));
          fence = { mark: marks[0], length: marks.length, start };
        }
      } else if (
        marks[0] === fence.mark &&
        marks.length >= fence.length &&
        /^\p{White_Space}*$/u.test(rest)
      ) {
        code.push([fence.start, end]);
        fence = undefined;
        plainStart = next;
      }
    }
    start = next;
  }
  if (fence) code.push([fence.start, text.length]);
  else code.push(...codeSpans(text, plainStart, text.length));

  let masked = '';
  let from = 0;
  for (const [start, end] of code) {
    masked += text.slice(from, start) + text.slice(start, end).replace(/[^\n]/g, ' ');
    from = end;
  }
  return masked + text.slice(from);
}

/** The inline code spans in `text` from `start` to `end`: a run of backticks to the next as long. */
function codeSpans(text: string, start: number, end: number): [number, number][] {
  const ticks = [...text.slice(start, end).matchAll(/`+/g)];
  const spans: [number, number][] = [];
  for (let open = 0; open < ticks.length; open++) {
    const length = ticks[open][0].length;
    let close = open + 1;
    while (close < ticks.length && ticks[close][0].length !== length) close++;
    if (close === ticks.length) continue;
    spans.push([start + ticks[open].index, start + ticks[close].index + length]);
    open = close;
  }
  return spans;
}
