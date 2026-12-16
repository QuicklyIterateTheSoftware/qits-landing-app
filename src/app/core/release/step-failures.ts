/**
 * What failed in a failed release step (qits-4026): qits-release-service reads it from the step's
 * log as the step ends (the failing tests with their first error lines, or the compiler errors) and
 * serves it as `failures` on the step run, the request's build gate and its build verdict. An
 * older service answers none, and a log no known runner wrote names none: the page then shows the
 * step's detail, which ends with the log's last lines.
 */

/** One failing test or compiler error. */
export interface StepFailure {
  /** `TEST`, `COMPILE` or `ERROR` (a tool's own error line). */
  readonly kind: string;
  /** The test, with its package or file; or the file, line and column of a compiler error. */
  readonly name: string;
  /** Its first error lines. */
  readonly lines: readonly string[];
}

/** The failures of an answer that may name none. */
export function stepFailures(
  failures: readonly Partial<StepFailure>[] | null | undefined,
): readonly StepFailure[] {
  return (failures ?? [])
    .filter((failure) => !!failure.name)
    .map((failure) => ({
      kind: failure.kind ?? 'TEST',
      name: failure.name ?? '',
      lines: failure.lines ?? [],
    }));
}

/**
 * The first line of a detail whose failures are listed apart: the service ends a failed step's
 * detail with the same list as text, which the page draws as a list instead.
 */
export function headline(detail: string | null | undefined): string | null {
  const first = (detail ?? '').split('\n')[0].trim();
  return first || null;
}

/** The kind as the list's chip says it. */
export function failureWord(kind: string): string {
  switch (kind) {
    case 'COMPILE':
      return 'compiler';
    case 'ERROR':
      return 'error';
    default:
      return 'test';
  }
}
