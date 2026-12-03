/**
 * The Code page's `?lines=` grammar (qits-3051, ported from qits-githost-frontend, which shared it
 * with the workspaces file browser): `12` for one line, `12-20` for a range.
 */

/** A range of lines, one-based and inclusive at both ends. */
export interface LineRange {
  readonly startLine: number;
  readonly endLine: number;
}

/**
 * Reads a `lines` parameter. Anything unreadable is no range, never an error: the parameter is
 * hand-editable, and a bad one should cost the highlight, not the file.
 */
export function parseRange(value: string | null | undefined): LineRange | null {
  if (!value) return null;
  const match = /^(\d+)(?:-(\d+))?$/.exec(value.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = match[2] === undefined ? start : Number(match[2]);
  if (start < 1 || end < start) return null;
  return { startLine: start, endLine: end };
}
