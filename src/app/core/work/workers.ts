import { QitsApiError, QitsOfflineError } from '@qits/angular';
import { HARNESS_NAMES, harnessName } from '$core/agent-configuration/harness-names';
import type { ChipTone } from '$ui/components/chip/chip';
import type { WorkerEntry, WorkQueueView } from './workers.consumes';

/** The queue's mode: off, trial or on. */
export type QueueMode = WorkQueueView['mode'];

/** The modes as the page offers them. */
export const QUEUE_MODES: readonly {
  readonly mode: QueueMode;
  readonly label: string;
  readonly means: string;
}[] = [
  { mode: 'OFF', label: 'Off', means: 'It gives out nothing.' },
  { mode: 'DRY', label: 'Trial', means: 'It only shows what it would do.' },
  {
    mode: 'ON',
    label: 'On',
    means: 'It gives tickets to the workers, and makes and ends workers for that.',
  },
];

/** What each number may be, as qits-projects takes it. */
export const PER_WORKER_RANGE = { min: 1, max: 50 } as const;
export const TARGET_PER_WORKER_RANGE = { min: 1, max: 100 } as const;
export const NEW_WORKER_AT_RANGE = { min: 0, max: 49 } as const;
export const PER_WORKSPACE_RANGE = { min: 1, max: 10 } as const;
export const MAX_WORKER_WORKSPACES_RANGE = { min: 1, max: 50 } as const;

/** When the next worker comes and what it gets: `newWorkerAt`, `perWorker`, and `targetPerWorker` in one sentence. */
export function batchesInWords(
  perWorker: number,
  newWorkerAt: number,
  targetPerWorker?: number,
): string {
  const when =
    newWorkerAt === 0
      ? 'When no ticket is in work'
      : newWorkerAt === 1
        ? 'When 1 ticket or none is in work'
        : `When ${newWorkerAt} tickets or fewer are in work`;
  const initial = perWorker === 1 ? 'one' : String(perWorker);
  if (targetPerWorker !== undefined && targetPerWorker > perWorker) {
    return `${when}, a new worker starts with the next ${initial} and takes up to ${targetPerWorker} in total.`;
  }
  return `${when}, a new worker starts with the next ${initial}.`;
}

/** A harness a worker can run. */
export type Harness = NonNullable<WorkQueueView['nextWorker']['harness']>;

/** The harnesses for new workers as the page offers them. */
export const WORKER_HARNESSES = Object.keys(HARNESS_NAMES) as readonly Harness[];

/** Which harness the new workers get (qits-5618): the chosen ones take turns in their order. */
export function turnsInWords(harnesses: readonly string[]): string {
  const [first, ...others] = harnesses.map((harness) => harnessName(harness));
  return others.length
    ? `New workers take turns: ${[first, ...others].join(', then ')}, and then from the start.`
    : `Every new worker is ${first}.`;
}

/**
 * Which worker comes next and when, or why none does (qits-5618); empty where that is not known: a
 * service from before says nothing of it, nor does the queue before its first pass.
 */
export function nextWorkerInWords(
  queue: Pick<WorkQueueView, 'mode' | 'waiting' | 'nextWorker'>,
): string {
  const next = queue.nextWorker as WorkQueueView['nextWorker'] | undefined;
  if (!next) return '';
  if (queue.mode === 'OFF') return 'Next worker: none by itself, because the queue is off.';
  const why = next.reason ? sentence(inTickets(next.reason)) : '';
  if (!next.harness) {
    // The service repeats why each harness is passed over, and the page has those lines already.
    const said =
      next.passedOver?.length &&
      next.passedOver.every(({ reason }) => next.reason?.includes(reason));
    return why && `Next worker: none. ${said ? 'No chosen harness can be used now.' : why}`;
  }
  const name = `Next worker: ${harnessName(next.harness)}`;
  if (why) return `${name}, but not yet. ${why}`;
  const left = next.itemsLeft;
  if (left > 0) {
    return `${name}, after ${left} more ${left === 1 ? 'ticket is' : 'tickets are'} finished.`;
  }
  return queue.waiting > 0
    ? `${name}, within half a minute.`
    : `${name}, as soon as there is a ticket.`;
}

/**
 * The events after which what a worker holds may have changed. No event tells of a pass of the
 * queue, nor of what still holds an ending worker: the page reads those every {@link WORKERS_POLL_MS}.
 */
export const WORKERS_ITEM_EVENTS: readonly string[] = ['EntityAssigned', 'EntityTransitioned'];

/** {@link WORKERS_ITEM_EVENTS}, and those of the agents, which their live stream tells while there is one. */
export const WORKERS_EVENTS: readonly string[] = [
  ...WORKERS_ITEM_EVENTS,
  'AgentStarted',
  'AgentStartRefused',
  'AgentActivityChanged',
  'AgentHarnessExited',
  'AgentObsolete',
  'AgentRemoved',
];

/** How often the page reads again while it is visible: a pass comes every half minute. */
export const WORKERS_POLL_MS = 15_000;

/** How long New worker rests after an answer, so that a click too many makes no second worker. */
export const NEW_WORKER_REST_MS = 1_000;

/** After this long without a pass, the queue's lists are called old. */
const PASS_OLD_MS = 5 * 60_000;

/** Whether the queue should have made a pass again long ago. */
export function passIsOld(queue: Pick<WorkQueueView, 'mode' | 'passedAt'>, now: number): boolean {
  return queue.mode !== 'OFF' && !!queue.passedAt && now - Date.parse(queue.passedAt) > PASS_OLD_MS;
}

/** Whether the settings changed after the pass that the lists are from. */
export function changedSincePass(queue: Pick<WorkQueueView, 'passedAt' | 'settings'>): boolean {
  const { changedAt } = queue.settings;
  return !!changedAt && !!queue.passedAt && Date.parse(changedAt) > Date.parse(queue.passedAt);
}

/** What a worker is doing, in a word or two, and how that looks. */
export function workerState(
  worker: Pick<WorkerEntry, 'state' | 'runState' | 'activity' | 'startRefusal'> &
    Partial<Pick<WorkerEntry, 'waitsForQuota' | 'transitionStatus'>>,
): { readonly label: string; readonly tone: ChipTone } {
  if (worker.state === 'ENDED') return { label: 'ended', tone: 'neutral' };
  if (worker.transitionStatus) return { label: 'switching harness', tone: 'waiting' };
  if (worker.state === 'ENDING') return { label: 'ending', tone: 'waiting' };
  if (worker.startRefusal) return { label: 'does not start', tone: 'failed' };
  if (worker.runState === 'STOPPED') return { label: 'stopped', tone: 'failed' };
  if (worker.waitsForQuota) return { label: 'waits for quota', tone: 'waiting' };
  if (worker.runState === 'QUEUED' || worker.state === 'STARTED') {
    return { label: 'starting', tone: 'waiting' };
  }
  switch (worker.activity) {
    case 'BUSY':
      return { label: 'working', tone: 'ok' };
    case 'WAITING':
      return { label: 'waiting', tone: 'waiting' };
    case 'IDLE':
      return { label: 'idle', tone: 'neutral' };
    case 'ENDED':
      return { label: 'session ended', tone: 'failed' };
    default:
      return { label: 'running', tone: 'neutral' };
  }
}

/**
 * Whether the end by force is offered: the worker was asked to end and has not yet, or it does not
 * run, so it cannot hand over. Any other one is asked first.
 */
export function mayForce(
  worker: Pick<WorkerEntry, 'state' | 'runState' | 'startRefusal'>,
): boolean {
  return worker.state === 'ENDING' || worker.runState === 'STOPPED' || !!worker.startRefusal;
}

/** A container memory limit in MiB as shown on the Workers page: `8 GB`, `1.5 GB`, or `512 MiB`. */
export function formatWorkerMemoryMb(mb: number): string {
  return mb >= 1024 ? `${Number((mb / 1024).toFixed(1))} GB` : `${mb} MiB`;
}

/**
 * The worker's present memory size (qits-5866), with its target when a live resize is pending
 * (e.g. `8 GB`, or `8 GB (target 6 GB)`). Empty while no limit is known.
 */
export function workerMemory(
  worker: Partial<Pick<WorkerEntry, 'memoryMb' | 'memoryTargetMb'>>,
): string {
  if (worker.memoryMb == null || worker.memoryMb <= 0) return '';
  const current = formatWorkerMemoryMb(worker.memoryMb);
  if (
    worker.memoryTargetMb != null &&
    worker.memoryTargetMb > 0 &&
    worker.memoryTargetMb !== worker.memoryMb
  ) {
    return `${current} (target ${formatWorkerMemoryMb(worker.memoryTargetMb)})`;
  }
  return current;
}

/**
 * Observed OOM kills on the worker's workspace, with the memory limit in force at the last kill
 * (e.g. `1 OOM kill at 4 GB`). Empty when none occurred.
 */
export function workerOomKills(
  worker: Partial<Pick<WorkerEntry, 'oomKills' | 'lastOomMemoryMb'>>,
): string {
  if (worker.oomKills == null || worker.oomKills <= 0) return '';
  const count = worker.oomKills === 1 ? '1 OOM kill' : `${worker.oomKills} OOM kills`;
  if (worker.lastOomMemoryMb != null && worker.lastOomMemoryMb > 0) {
    return `${count} at ${formatWorkerMemoryMb(worker.lastOomMemoryMb)}`;
  }
  return count;
}

/** Who `name` is; "an agent" for the name of a token, which nobody can read (qits-5552). */
export function readableName(name: string): string {
  return name.startsWith('tok-') ? 'an agent' : name;
}

/** Who has a ticket: a worker by its name, and any other agent as one, as `developer` alone is no name. */
export function holderInWords(holder: string): string {
  const name = readableName(holder);
  return name !== holder || /^worker-\d+$/.test(holder) || holder === 'the new worker'
    ? name
    : `the agent ${holder}`;
}

/**
 * A sentence of the services in the page's one word: they say "items" for tickets and epics. A line
 * about one ticket (`shop-41 (its title) is …`) stays, as its title may hold the word, and so does a
 * path or a name with it.
 */
export function inTickets(text: string): string {
  return /^\S+-\d+ \(/.test(text)
    ? text
    : text.replace(/(?<![\w/.-])item(s?)(?![\w/-])/g, 'ticket$1');
}

/** `text` with a full stop, when it has no end of its own. */
export function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** Said instead of the controls to somebody without the right. */
export const WORKERS_READ_ONLY =
  'You can see this page but not change it. That takes the role qits:admin or qits:admin-agent, or the platform’s desk.';

/** Why a write did not go through, for a person. */
export interface WorkersRefusal {
  readonly text: string;
  /** The service's own words, where the page's do not say all. */
  readonly detail?: string;
  /** The caller may not change anything here. */
  readonly forbidden?: boolean;
  /** Nobody knows whether it was done, so it is sent again as the same request. */
  readonly unknown?: boolean;
}

/** What was tried. */
export type WorkersWrite = 'create' | 'end' | 'settings' | 'transition';

const UNKNOWN: Readonly<Record<WorkersWrite, string>> = {
  create:
    'No answer, so it is not known whether the worker was made. Try again: that makes no second one.',
  end: 'No answer, so it is not known whether the worker ends. You can send it again.',
  settings: 'No answer, so it is not known whether the settings were saved. You can save again.',
  transition:
    'No answer, so it is not known whether the worker switches harness. You can send it again.',
};

const NOT_DONE: Readonly<Record<WorkersWrite, string>> = {
  create: 'No worker was made.',
  end: 'The worker was not ended.',
  settings: 'The settings were not saved.',
  transition: 'The worker did not switch harness.',
};

/** The refusals of a worker write that have a name. */
const NAMED: Readonly<Record<string, string>> = {
  WORKERS_OFF: 'Workers are switched off on this platform.',
  NO_SPACE_AVAILABLE: 'No node has room for another workspace.',
  WORKER_NOT_FILLED: 'No node could put the files into its workspace.',
  NO_HARNESS_USABLE: 'That harness cannot be used now.',
  CAPACITY_UNKNOWN: 'It is not known now whether a node has room. Try again in a moment.',
  SAME_HARNESS: 'This worker already runs that harness.',
  WORKER_ALREADY_ENDING: 'This worker is already ending.',
  WORKER_TRANSITION_ACTIVE: 'This worker is already switching harness.',
};

/** {@link WorkersRefusal} of what the failed run of a write threw. */
export function workersRefusal(write: WorkersWrite, failure: unknown): WorkersRefusal {
  if (failure instanceof QitsOfflineError) {
    return { text: `${NOT_DONE[write]} This browser is offline.` };
  }
  const status = failure instanceof QitsApiError ? (failure.status ?? 0) : 0;
  const body = (failure instanceof QitsApiError ? failure.error : undefined) as
    { readonly message?: unknown; readonly error?: unknown } | null | undefined;
  const detail =
    typeof body?.message === 'string' && body.message.trim() ? body.message : undefined;
  if (status === 403) return { text: `${NOT_DONE[write]} ${WORKERS_READ_ONLY}`, forbidden: true };
  if (status === 404 && (write === 'end' || write === 'transition')) {
    return { text: 'This worker is gone already.' };
  }
  const named = typeof body?.error === 'string' ? NAMED[body.error] : undefined;
  if (named) return { text: `${NOT_DONE[write]} ${named}`, detail };
  if (status === 0 || status >= 500) return { text: UNKNOWN[write], detail, unknown: true };
  return { text: NOT_DONE[write], detail };
}

/** Why a read failed: a 503 has the words of the service, which name what does not answer. */
export function workersReadFailure(what: string, error: unknown): string {
  if (error instanceof QitsApiError && error.status === 403) {
    return `${what} could not be read: your roles do not allow it.`;
  }
  const body = error instanceof QitsApiError ? error.error : undefined;
  const message = (body as { readonly message?: unknown } | null | undefined)?.message;
  return typeof message === 'string' && message.trim()
    ? `${what} could not be read: ${message}`
    : `${what} could not be read.`;
}
