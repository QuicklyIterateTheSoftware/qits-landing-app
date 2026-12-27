/**
 * A line diff of two texts as a unified patch, for `ui-diff-viewer` (qits-5501): what git answers
 * for a file it holds, for a frozen page whose bytes git does not hold.
 */

/** Above this many changed lines the middle is shown as replaced: a longer search takes seconds. */
const MAX_EDITS = 2000;

/** The unchanged lines kept around a change, as git keeps them. */
const CONTEXT = 3;

interface Edit {
  readonly sign: ' ' | '-' | '+';
  readonly text: string;
}

/** `html` with a line per tag: a frozen page's body is one line, which would differ as a whole. */
export const htmlLines = (html: string): readonly string[] =>
  html.replace(/></g, '>\n<').split('\n');

/** The unified patch from `before` to `after`; empty when they are the same. */
export function linePatch(before: readonly string[], after: readonly string[]): string {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore--;
    endAfter--;
  }
  if (start === endBefore && start === endAfter) return '';
  const same = (lines: readonly string[]) => lines.map((text): Edit => ({ sign: ' ', text }));
  return hunks([
    ...same(before.slice(0, start)),
    ...edits(before.slice(start, endBefore), after.slice(start, endAfter)),
    ...same(before.slice(endBefore)),
  ]);
}

/** The shortest edits from `a` to `b` (Myers), or all of `a` replaced past {@link MAX_EDITS}. */
function edits(a: readonly string[], b: readonly string[]): readonly Edit[] {
  const reached: Int32Array[] = [];
  const max = Math.min(a.length + b.length, MAX_EDITS);
  // `at[k + max + 1]`: how far into `a` the diagonal `k` (x - y) got.
  const at = new Int32Array(2 * max + 3);
  const mid = max + 1;
  for (let d = 0; d <= max; d++) {
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && at[mid + k - 1] < at[mid + k + 1]);
      let x = down ? at[mid + k + 1] : at[mid + k - 1] + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      at[mid + k] = x;
      if (x >= a.length && x - k >= b.length) return walkBack(a, b, reached, d);
    }
    // Only the diagonals -d..d are set; the walk back reads them at `k + d`.
    reached.push(at.slice(mid - d, mid + d + 1));
  }
  return [
    ...a.map((text): Edit => ({ sign: '-', text })),
    ...b.map((text): Edit => ({ sign: '+', text })),
  ];
}

function walkBack(
  a: readonly string[],
  b: readonly string[],
  reached: readonly Int32Array[],
  steps: number,
): readonly Edit[] {
  const found: Edit[] = [];
  let x = a.length;
  let y = b.length;
  for (let d = steps; d > 0; d--) {
    const last = reached[d - 1];
    const far = (k: number) => (Math.abs(k) < d ? last[k + d - 1] : -1);
    const k = x - y;
    const down = k === -d || (k !== d && far(k - 1) < far(k + 1));
    const from = down ? far(k + 1) : far(k - 1);
    const fromY = from - (down ? k + 1 : k - 1);
    while (x > from && y > fromY && x > 0 && y > 0 && a[x - 1] === b[y - 1]) {
      found.push({ sign: ' ', text: a[--x] });
      y--;
    }
    found.push(down ? { sign: '+', text: b[--y] } : { sign: '-', text: a[--x] });
  }
  while (x > 0) found.push({ sign: ' ', text: a[--x] });
  return found.reverse();
}

/** The edits as hunks with their headers, the unchanged stretches between them left out. */
function hunks(all: readonly Edit[]): string {
  const out: string[] = [];
  let oldLine = 1;
  let newLine = 1;
  let i = 0;
  while (i < all.length) {
    let next = i;
    while (next < all.length && all[next].sign === ' ') next++;
    if (next === all.length) break;
    const start = Math.max(i, next - CONTEXT);
    oldLine += start - i;
    newLine += start - i;
    // The hunk ends where more unchanged lines follow than two contexts, or at the end.
    let last = next;
    for (let at = next; at < all.length && at - last <= 2 * CONTEXT; at++) {
      if (all[at].sign !== ' ') last = at;
    }
    const lines = all.slice(start, Math.min(all.length, last + CONTEXT + 1));
    const olds = lines.filter(({ sign }) => sign !== '+').length;
    const news = lines.filter(({ sign }) => sign !== '-').length;
    // git counts an empty side from the line before it.
    out.push(`@@ -${oldLine - (olds ? 0 : 1)},${olds} +${newLine - (news ? 0 : 1)},${news} @@`);
    for (const { sign, text } of lines) out.push(sign + text);
    oldLine += olds;
    newLine += news;
    i = start + lines.length;
  }
  return out.join('\n');
}
