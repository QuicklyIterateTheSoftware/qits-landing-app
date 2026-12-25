import { ID_WORD, maskCode, scanRefs, type RefKind, type ScanRefsOptions } from './scan-refs';

/** Where a word stands: `alone`, after `<project>/` (`owner`), or `inside` an address or a path. */
export type RefPlace = 'alone' | 'inside' | { readonly owner: string };

/** A word of a text that may name a thing: what the scanner found, or any other hyphenated word. */
export interface RefWord {
  readonly kind: RefKind | 'word';
  readonly text: string;
  readonly start: number;
  readonly end: number;
  /** As the scanner's: an idea's uuid, a mention's name; else the text. */
  readonly value: string;
  readonly place: RefPlace;
}

/**
 * The words of `text` that may name a thing, in text order: the references of `scanRefs`, whose
 * grammar stays as it is, and between them every other word with a hyphen (qits-5272). Whether one
 * names a thing is `RefKinds`' to say.
 *
 * Anyone may write a text, and a reader's page scans it, so the time grows with the length of the
 * text only: each list is walked once, however long a run without a space is.
 */
export function refWords(text: string, options: ScanRefsOptions = {}): RefWord[] {
  const refs = scanRefs(text, options);
  const placeOf = places(text);
  const words: RefWord[] = [];
  let next = 0;
  const addRefs = (until: number) => {
    for (; next < refs.length && refs[next].start < until; next++) {
      const ref = refs[next];
      words.push({ ...ref, place: placeOf(ref.start, ref.end) });
    }
  };
  for (const match of (options.rendered ? text : maskCode(text)).matchAll(ID_WORD)) {
    const word = match[0];
    if (!word.includes('-')) continue;
    const start = match.index;
    const end = start + word.length;
    addRefs(end);
    // The last reference before the word's end is the only one that can overlap it.
    if (next > 0 && refs[next - 1].end > start) continue;
    const place = placeOf(start, end);
    words.push({ kind: 'word', text: word, start, end, value: word, place });
  }
  addRefs(text.length);
  return words;
}

/** A letter, digit or mark that makes what follows a part of a longer path, address or name. */
const JOINED = /[\p{L}\p{Nd}_\-./\\:@%]$/u;

/** The place of a word of `text`, for words asked for in text order. */
function places(text: string): (start: number, end: number) => RefPlace {
  /** The run without a space that the last word asked for is in, and the end of its `://`. */
  const runs = text.matchAll(/\S+/g);
  let runEnd = 0;
  let address = Infinity;
  return (start, end) => {
    while (runEnd <= start) {
      const run = runs.next().value!;
      runEnd = run.index + run[0].length;
      const scheme = run[0].indexOf('://');
      address = scheme < 0 ? Infinity : run.index + scheme + '://'.length;
    }
    if (address <= start) return 'inside';
    // On in a path (`x/src`) or a host or file name (`x.json`); a full stop ends a sentence.
    if (/^(?:[/\\]|\.[\p{L}\p{Nd}_])/u.test(text.slice(end, end + 3))) return 'inside';
    if (text[start - 1] !== '/') return /[\\.@%]/.test(text[start - 1] ?? '') ? 'inside' : 'alone';
    // `<project>/` right before the word, itself not part of anything longer.
    let from = start - 1;
    while (from > 0 && /[A-Za-z0-9-]/.test(text[from - 1])) from--;
    const owner = text.slice(from, start - 1);
    const part =
      !owner || owner.startsWith('-') || JOINED.test(text.slice(Math.max(0, from - 2), from));
    return part ? 'inside' : { owner };
  };
}
