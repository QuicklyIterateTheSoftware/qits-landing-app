import { mayBeProject } from '$core/events/project-ref';
import { payloadField, payloadIds, type WithPayload } from '$core/events/refresh-on';
import type { ChipTone } from '$ui/components/chip/chip';
import type { ChartPoint, ChartThreshold } from '$ui/components/line-chart/line-chart';
import { formatMetricValue } from './metric-series';
import type { MetricRulePoint } from './observability.consumes';

/**
 * The metric rules' shaping (qits-3215), pure functions over qits-observability's answers. A rule is
 * declared in a repository's `.config/qits/observability.yml`, read at its release, and evaluated by
 * qits-observability into a state:
 *
 * - **The states, worst first**: CRIT, WARN, NO_DATA, INVALID, then OK ({@link RULE_STATES}). The
 *   service already answers the list in that order; {@link byStateOrder} keeps it so when a page
 *   merges or re-reads, and an unknown state sorts last but one, before OK, never hiding as OK.
 * - **A threshold is crossed in the rule's direction**: `above` (the default) is bad when the value
 *   is above it, `below` when it is below. Either threshold may be missing (a rule with `crit`
 *   only), so a threshold line is drawn only for a threshold the rule has.
 * - **No data is not OK.** A rule with no value says so (`—`), and its chart draws a NO_DATA point
 *   as a gap, never as 0.
 */

/** The states, worst first: the order the Rules page lists them in. */
export const RULE_STATES = ['CRIT', 'WARN', 'NO_DATA', 'INVALID', 'OK'] as const;

/** A rule's state. */
export type RuleState = (typeof RULE_STATES)[number];

/** Where a state sorts: its place in {@link RULE_STATES}, an unknown one just before OK. */
export function stateRank(state: string | null | undefined): number {
  const index = RULE_STATES.indexOf((state ?? '') as RuleState);
  return index >= 0 ? index : RULE_STATES.length - 1.5;
}

/**
 * The rules worst state first; within a state, by repository name and rule id, so a re-read does
 * not reshuffle them. A copy: the answer is left as it is.
 */
export function byStateOrder<T extends { state?: string; repoName?: string; ruleId?: string }>(
  rules: readonly T[],
): T[] {
  return [...rules].sort(
    (left, right) =>
      stateRank(left.state) - stateRank(right.state) ||
      (left.repoName ?? '').localeCompare(right.repoName ?? '') ||
      (left.ruleId ?? '').localeCompare(right.ruleId ?? ''),
  );
}

/** A state's chip tone: CRIT failed, WARN waiting, OK ok, NO_DATA and INVALID neutral. */
export function ruleStateTone(state: string | null | undefined): ChipTone {
  switch (state) {
    case 'CRIT':
      return 'failed';
    case 'WARN':
      return 'waiting';
    case 'OK':
      return 'ok';
    default:
      return 'neutral';
  }
}

/** A state's label: NO_DATA reads `no data`, the others as they are. */
export function ruleStateLabel(state: string | null | undefined): string {
  if (!state) return 'unknown';
  return state === 'NO_DATA' ? 'no data' : state;
}

/** Whether the rule is bad below its thresholds (`direction: below`); `above` is the default. */
export function isBelow(direction: string | null | undefined): boolean {
  return direction?.toLowerCase() === 'below';
}

/** The comparison a threshold makes in `direction`: `>` above, `<` below. */
export function comparison(direction: string | null | undefined): string {
  return isBelow(direction) ? '<' : '>';
}

/** What a rule reads, in one line: `p95 of http.server.request.duration over 5m`. */
export function ruleReads(rule: {
  aggregation?: string | null;
  metric?: string | null;
  window?: string | null;
}): string {
  const what = [rule.aggregation, rule.metric && `of ${rule.metric}`].filter(Boolean).join(' ');
  return rule.window ? `${what} over ${rule.window}` : what;
}

/** A rule's value, or `—` when it has none (NO_DATA, INVALID): never 0. */
export function ruleValue(value: number | null | undefined): string {
  return formatMetricValue(value ?? undefined, undefined);
}

/**
 * The thresholds as words, in the rule's direction: `warn > 0.5 · crit > 1`; a missing one is left
 * out, and a rule with neither says `no threshold`.
 */
export function thresholdText(rule: {
  warn?: number | null;
  crit?: number | null;
  direction?: string;
}): string {
  const op = comparison(rule.direction);
  const parts = [
    rule.warn != null ? `warn ${op} ${ruleValue(rule.warn)}` : '',
    rule.crit != null ? `crit ${op} ${ruleValue(rule.crit)}` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'no threshold';
}

/** The rule's thresholds as the chart's lines: WARN and CRIT, each only when the rule has it. */
export function ruleThresholds(rule: {
  warn?: number | null;
  crit?: number | null;
}): ChartThreshold[] {
  const lines: ChartThreshold[] = [];
  if (rule.warn != null) lines.push({ value: rule.warn, label: 'WARN', tone: 'waiting' });
  if (rule.crit != null) lines.push({ value: rule.crit, label: 'CRIT', tone: 'failed' });
  return lines;
}

/** Milliseconds since the epoch of an ISO instant, or NaN. */
function epochMillis(iso: string | undefined): number {
  return iso ? Date.parse(iso) : Number.NaN;
}

/**
 * A rule's points as the chart's: the time, the value (none for a point with no data, which the
 * chart leaves as a gap) and the state as the point's tone, so a CRIT point is marked as such.
 */
export function rulePoints(points: readonly MetricRulePoint[] | undefined): ChartPoint[] {
  return (points ?? []).map((point) => ({
    x: epochMillis(point.at),
    y: point.value ?? null,
    tone: ruleStateTone(point.state),
    label: ruleStateLabel(point.state),
  }));
}

/** Whether a rule's note only repeats its error (an INVALID rule carries the same text in both). */
export function noteRepeatsError(rule: { note?: string | null; error?: string | null }): boolean {
  return !!rule.note && rule.note === rule.error;
}

/**
 * qits-observability's rule event on qits-events (qits-3215): a rule's state changed. Its payload
 * names `repoName` (the repository), `projectId` (the project's slug, or its id when
 * qits-observability does not know the slug) and `ruleId`, `from`, `to`,
 * `value` and `at`.
 */
export const RULE_EVENTS = ['RuleStateChanged'] as const;

/** Whether a rule event is, or may be, about the rules of `project` (its slug; `mayBeProject`). */
export function aboutProjectRules(event: WithPayload, project: string | undefined): boolean {
  return mayBeProject(payloadIds(event).project, project);
}

/**
 * Whether a rule event is about the rule `ruleId` of `project`'s repository named `repository`
 * (`repoName`). The project counts too: a repository's name is unique in its project only.
 */
export function aboutRule(
  event: WithPayload,
  project: string | undefined,
  repository: string,
  ruleId: string,
): boolean {
  return (
    !!repository &&
    payloadField(event, 'repoName') === repository &&
    payloadField(event, 'ruleId') === ruleId &&
    aboutProjectRules(event, project)
  );
}
