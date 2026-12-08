/**
 * Epic qits-2909: a screen names things by their logical id, never by a UUID. Its publishers now
 * carry a readable twin beside each UUID field (`repoName`, `releaseRequestQualifiedId`,
 * `qualifiedId`, `workQualifiedId`, `environmentName`, `targetName`, `changedByName`, …), and the
 * things that have no logical id (runs, deployments, leases, sessions, commands, agents, waits,
 * comments, ideas, peers, events) keep a UUID that no screen shows (the owner's answer to the
 * epic's first question, qits-2981). Events stored before the twins keep their UUIDs unmigrated
 * (qits-2966), so the same rule hides them there: a value that is a UUID is never drawn.
 *
 * Only a value that IS a UUID counts. Text that merely contains one, such as a branch named
 * `maintenance/automations/dependency-bump/<id>` or a commit message, is that thing's own name and
 * is drawn as it is.
 */

/** A value shaped like a UUID, the whole string. */
export const UUID_SHAPED = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `value` is a string that is wholly a UUID. */
export function isUuid(value: unknown): boolean {
  return typeof value === 'string' && UUID_SHAPED.test(value.trim());
}

/** A value with its UUIDs left out, and how many were. */
export interface WithoutIds {
  readonly value: unknown;
  /** How many UUID values were left out, at any depth. */
  readonly hidden: number;
}

/**
 * `value` as a screen may draw it: every UUID left out at any depth. An object loses each key whose
 * value is a UUID, an array each element that is one, and an array that only held UUIDs is left
 * out with them. Anything else is kept as it is.
 */
export function withoutIds(value: unknown): WithoutIds {
  let hidden = 0;
  const DROP = Symbol('drop');
  const walk = (node: unknown): unknown => {
    if (isUuid(node)) {
      hidden++;
      return DROP;
    }
    if (Array.isArray(node)) {
      const kept = node.map(walk).filter((item) => item !== DROP);
      return node.length > 0 && kept.length === 0 ? DROP : kept;
    }
    if (typeof node === 'object' && node !== null) {
      const kept: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(node)) {
        const shown = walk(item);
        if (shown !== DROP) kept[key] = shown;
      }
      return kept;
    }
    return node;
  };
  const shown = walk(value);
  return { value: shown === DROP ? undefined : shown, hidden };
}
