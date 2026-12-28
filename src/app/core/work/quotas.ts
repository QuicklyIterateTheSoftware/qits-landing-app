import { harnessName } from '$core/agent-configuration/harness-names';
import { utcMinute } from '$core/projects/release-requests';
import type { WorkerQuota, WorkQueueView } from './workers.consumes';

/** One usage limit in words. */
export interface QuotaLine {
  readonly key: string;
  readonly quota: WorkerQuota;
  /** `Weekly limit`. */
  readonly name: string;
  /** Used now, in whole percent: 0 once the reset has passed. */
  readonly used: number;
  readonly text: string;
  /** It holds its harness back now. */
  readonly held: boolean;
  /** Why and until when, in the service's words; empty when the page says that already. */
  readonly why: string;
}

/** The limits of one harness, of one group of models where it has several. */
export interface QuotaGroup {
  readonly key: string;
  readonly name: string;
  /** Its workers use other models, so its limits hold nobody back. */
  readonly unused: boolean;
  readonly lines: readonly QuotaLine[];
}

const WINDOWS: Readonly<Record<string, string>> = {
  FIVE_HOUR: '5-hour limit',
  WEEKLY: 'Weekly limit',
};
const GROUPS: Readonly<Record<string, string>> = { gemini: 'Gemini models', '3p': 'other models' };

/**
 * How much of each provider's usage limits is used (qits-5726), by harness: the chosen harnesses, those
 * without a value too, and every other one with a value. Undefined with a service from before.
 */
export function quotaGroups(
  queue: Pick<WorkQueueView, 'quotas' | 'settings' | 'nextWorker'>,
  now: number,
): readonly QuotaGroup[] | undefined {
  const quotas = queue.quotas as WorkQueueView['quotas'] | undefined;
  if (!quotas) return undefined;
  const chosen = (queue.settings.harnesses as readonly string[] | undefined) ?? [];
  const passedOver = queue.nextWorker?.passedOver ?? [];
  const harnesses = [...new Set([...chosen, ...quotas.map(({ harness }) => harness)])];
  return harnesses.flatMap((harness): QuotaGroup[] => {
    const own = quotas.filter((quota) => quota.harness === harness);
    if (!own.length)
      return [{ key: harness, name: harnessName(harness), unused: false, lines: [] }];
    return [...new Set(own.map(({ group }) => group ?? ''))].map((group) => {
      const limits = own.filter((quota) => (quota.group ?? '') === group);
      return {
        key: `${harness} ${group}`,
        name: harnessName(harness) + (group ? `, ${GROUPS[group] ?? group}` : ''),
        unused: limits.every(({ counts }) => !counts),
        lines: limits.map((quota) =>
          lineOf(
            quota,
            now,
            passedOver.some(
              (passed) => passed.harness === harness && passed.reason === quota.heldBecause,
            ),
          ),
        ),
      };
    });
  });
}

function lineOf(quota: WorkerQuota, now: number, said: boolean): QuotaLine {
  const { group, window, usedPercent, resetsAt, reportedAt, heldUntil, heldBecause } = quota;
  const passed = !!resetsAt && Date.parse(resetsAt) <= now;
  const used = passed ? 0 : Math.min(100, Math.max(0, Math.floor(usedPercent)));
  const held = !!heldUntil && Date.parse(heldUntil) > now;
  return {
    key: `${group ?? ''} ${window}`,
    quota,
    name: WINDOWS[window] ?? window,
    used,
    text: passed
      ? `not used since the reset at ${utcMinute(resetsAt)}`
      : `${used}% used${resetsAt ? `, resets ${utcMinute(resetsAt)}` : ''}, as of ${utcMinute(reportedAt)}`,
    held,
    why: held && !said ? (heldBecause ?? '') : '',
  };
}
