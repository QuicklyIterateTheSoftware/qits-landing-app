import type { CallDto } from '../../api/maintenance';
import { INTERACTIONS } from '../../interactions';
import type { UserflowTrace } from './maintenance.consumes';

/**
 * The Traces page's pure part (qits-3318): what it derives from qits-maintenance's userflow traces
 * (`listUserflowTraces`), apart from the page so a plain spec pins it.
 */

/** This app's own repository: the one whose interactions `INTERACTIONS` titles. */
export const LANDING_APP = 'qits-landing-app';

/**
 * The title `INTERACTIONS` gives `interaction` when the traced consumer is this app itself;
 * undefined for any other consumer (its slugs are its own) or a slug the catalog does not hold.
 */
export function interactionTitle(consumer: string, interaction: string): string | undefined {
  if (consumer !== LANDING_APP) return undefined;
  return Object.hasOwn(INTERACTIONS, interaction)
    ? INTERACTIONS[interaction as keyof typeof INTERACTIONS]
    : undefined;
}

/**
 * A provider state's slug as the golden-master index names it, the contract state page's address
 * segment (`contracts/<slug>`): lower case, every run of other characters one `-`, none at either
 * end. `a refined ticket` is `a-refined-ticket`.
 */
export function stateSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** What a trace reaches, counted over its whole tree: calls, events, and the nodes that stop. */
export interface TraceCounts {
  readonly calls: number;
  readonly events: number;
  readonly unresolved: number;
}

/**
 * The calls, events and unresolved nodes under `calls`, every level (nested calls and the calls
 * reacting to an event alike). A node marked `cycle` counts once and is not followed, as the
 * service does not expand it.
 */
export function countTrace(calls: readonly CallDto[] | undefined): TraceCounts {
  let counts = { calls: 0, events: 0, unresolved: 0 };
  for (const call of calls ?? []) {
    counts = add(counts, { calls: 1, events: 0, unresolved: call.unresolved ? 1 : 0 });
    if (call.cycle) continue;
    counts = add(counts, countTrace(call.calls));
    for (const event of call.publishes ?? []) {
      counts = add(counts, { calls: 0, events: 1, unresolved: 0 });
      if (!event.cycle) counts = add(counts, countTrace(event.reactions));
    }
  }
  return counts;
}

function add(a: TraceCounts, b: TraceCounts): TraceCounts {
  return {
    calls: a.calls + b.calls,
    events: a.events + b.events,
    unresolved: a.unresolved + b.unresolved,
  };
}

/** `3 calls · 1 event · 1 unresolved`, the last part only when something stops. */
export function traceSummary(trace: UserflowTrace): string {
  const { calls, events, unresolved } = countTrace(trace.calls);
  const parts = [plural(calls, 'call'), plural(events, 'event')];
  if (unresolved) parts.push(`${unresolved} unresolved`);
  return parts.join(' · ');
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}
