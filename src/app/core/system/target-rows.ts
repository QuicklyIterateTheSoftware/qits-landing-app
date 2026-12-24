import { formatBytes } from '$core/artifacts/artifact-listings';
import type { ChipTone } from '$ui/components/chip/chip';
import type { PatchTargetRequest } from '../../api/system';
import { releaseMemoryChange, releaseMemoryDraft, releaseMemoryValid } from './release-memory';
import { HARNESSES, harnessLabel } from './sign-in';
import type { TargetRow } from './targets.consumes';

/** The slot types a target's card lists, in this order (qits-system's `SlotCounts`). */
export const SLOT_TYPES = ['workspace', 'desk'] as const;

/** A slot type a target serves. */
export type SlotType = (typeof SLOT_TYPES)[number];

/** One slot type's line on a target's card: used, reserved, and the ceiling (`—`: none). */
export interface SlotLine {
  readonly type: SlotType;
  readonly used: number;
  readonly reserved: number;
  readonly maximum: string;
}

/** A target's slot types, each with its use, reservation and ceiling (`—` when it has none). */
export function slotLines(row: Pick<TargetRow, 'used' | 'reservations' | 'maximums'>): SlotLine[] {
  return SLOT_TYPES.map((type) => {
    const maximum = row.maximums?.[type];
    return {
      type,
      used: row.used?.[type] ?? 0,
      reserved: row.reservations?.[type] ?? 0,
      maximum: maximum === null || maximum === undefined ? '—' : `${maximum}`,
    };
  });
}

/**
 * `2/6 slots in use`: every type's use against the effective total (qits-2940: the smaller of the
 * operator's setting and what the memory holds, else what the runner reported).
 */
export function slotsInUse(row: Pick<TargetRow, 'used' | 'slotsTotal'>): string {
  const used = SLOT_TYPES.reduce((sum, type) => sum + (row.used?.[type] ?? 0), 0);
  return `${used}/${row.slotsTotal ?? 0} slots in use`;
}

/** A figure of a target's slots total, or `–` while it has none. */
const figure = (value: number | null | undefined): string =>
  typeof value === 'number' ? `${value}` : '–';

/** How each source of the effective total is said (qits-system's `TargetSlots.source`). */
const SLOTS_SOURCES: Readonly<Record<string, string>> = {
  SETTING: 'by the setting',
  MEMORY: 'by memory',
  REPORTED: 'as the runner reports',
};

/**
 * The effective slots total and which figure it is (qits-2940), one line:
 * `3 slots · by memory (setting –, memory 3, runner 6)`. The setting is the operator's ceiling
 * (`qits targets update --slots`), memory what the target's memory holds at the last
 * recalculation, runner what its last hello said; `–` is none. Undefined from a service that does
 * not send `slots` yet.
 */
export function slotsTotalLine(row: Pick<TargetRow, 'slotsTotal' | 'slots'>): string | undefined {
  const slots = row.slots;
  if (!slots) return undefined;
  const total = row.slotsTotal ?? 0;
  const source = slots.source ? SLOTS_SOURCES[slots.source] : undefined;
  const which = source ? ` · ${source}` : '';
  const figures =
    `setting ${figure(slots.setting)}, memory ${figure(slots.byMemory)},` +
    ` runner ${figure(slots.reported)}`;
  return `${total} ${total === 1 ? 'slot' : 'slots'}${which} (${figures})`;
}

/** One harness's sign-in row on a target card, driven by `Target.harnessLogins` (qits-5187). */
export interface HarnessLoginEntry {
  readonly harness: string;
  readonly displayName: string;
  readonly state: string;
  readonly loginCommand: string | undefined;
}

const LOGIN_META_KEYS: ReadonlySet<string> = new Set(['checkedAt', 'readAt', 'unansweredSince']);

/**
 * Every harness a target card shows sign-in state and controls for, in backend order (qits-5187).
 * Uses `row.harnessLogins` when the service sends it; falls back to legacy `row.login` +
 * `*LoginCommand` fields (preserving any extra non-metadata keys on `row.login`) against older
 * services.
 */
export function harnessLoginsOf(
  row: Pick<
    TargetRow,
    'harnessLogins' | 'login' | 'loginCommand' | 'kimiLoginCommand' | 'agyLoginCommand'
  >,
): readonly HarnessLoginEntry[] {
  if (row.harnessLogins && row.harnessLogins.length > 0) {
    return row.harnessLogins.map((entry) => ({
      harness: entry.harness,
      displayName: entry.displayName?.trim() || harnessLabel(entry.harness),
      state: entry.state || 'UNKNOWN',
      loginCommand: entry.loginCommand ?? undefined,
    }));
  }
  const login = row.login as Readonly<Record<string, string | null | undefined>> | undefined;
  const keys: string[] = [...HARNESSES];
  for (const key of Object.keys(login ?? {})) {
    if (!LOGIN_META_KEYS.has(key) && !keys.includes(key)) {
      keys.push(key);
    }
  }
  return keys.map((harness) => ({
    harness,
    displayName: harnessLabel(harness),
    state: loginOf(row, harness),
    loginCommand: loginCommandOf(row, harness),
  }));
}

/** A harness's sign-in on the target, as qits-system answers it: PRESENT, ABSENT or UNKNOWN. */
export function loginOf(row: Pick<TargetRow, 'login'>, harness: string): string {
  const login = row.login as Readonly<Record<string, string | undefined>> | undefined;
  return login?.[harness] ?? 'UNKNOWN';
}

/** A sign-in's chip tone: PRESENT ok, ABSENT failed, anything else waiting. */
export function loginTone(login: string): ChipTone {
  if (login === 'PRESENT') return 'ok';
  if (login === 'ABSENT') return 'failed';
  return 'waiting';
}

/**
 * A harness's manual sign-in command: `loginCommand` for claude, `kimiLoginCommand` for kimi,
 * `agyLoginCommand` for agy. Undefined while the service sends none (an older qits-system sends no
 * `agyLoginCommand` at all).
 */
export function loginCommandOf(
  row: Pick<TargetRow, 'loginCommand' | 'kimiLoginCommand' | 'agyLoginCommand'>,
  harness: string,
): string | undefined {
  const command =
    harness === 'kimi'
      ? row.kimiLoginCommand
      : harness === 'agy'
        ? row.agyLoginCommand
        : row.loginCommand;
  return command ?? undefined;
}

/**
 * The node's memory, one line, or undefined while the runner reported nothing
 * (`memory` null, or every figure null): `2 OOM kills on the node · 5 on the host · limit 8.00 GiB`.
 */
export function memoryLine(row: Pick<TargetRow, 'memory'>): string | undefined {
  const memory = row.memory;
  if (!memory) return undefined;
  const parts: string[] = [];
  const kills = (count: number) => (count === 1 ? '1 OOM kill' : `${count} OOM kills`);
  if (typeof memory.nodeOomKills === 'number')
    parts.push(`${kills(memory.nodeOomKills)} on the node`);
  if (typeof memory.kernelOomKills === 'number') {
    parts.push(`${kills(memory.kernelOomKills)} on the host`);
  }
  if (typeof memory.memoryMaxBytes === 'number') {
    parts.push(`limit ${formatBytes(memory.memoryMaxBytes)}`);
  }
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * The host's memory as the runner reads it (qits-2939), one line, or undefined while it reported
 * none of it: `16.0 GiB total · 9.20 GiB available · swap 1.00 GiB of 4.00 GiB · pressure 0.4%`.
 * Each part only when its figure is a number; swap is used of total (`no swap` when there is
 * none), pressure the share of the last five minutes every task stalled on memory.
 */
export function nodeMemoryLine(row: Pick<TargetRow, 'memory'>): string | undefined {
  const memory = row.memory;
  if (!memory) return undefined;
  const parts: string[] = [];
  if (typeof memory.memoryTotalBytes === 'number') {
    parts.push(`${formatBytes(memory.memoryTotalBytes)} total`);
  }
  if (typeof memory.memoryAvailableBytes === 'number') {
    parts.push(`${formatBytes(memory.memoryAvailableBytes)} available`);
  }
  if (memory.swapTotalBytes === 0) parts.push('no swap');
  else if (typeof memory.swapTotalBytes === 'number' && typeof memory.swapFreeBytes === 'number') {
    const used = formatBytes(memory.swapTotalBytes - memory.swapFreeBytes);
    parts.push(`swap ${used} of ${formatBytes(memory.swapTotalBytes)}`);
  }
  if (typeof memory.memoryPressureFullAvg300 === 'number') {
    parts.push(`pressure ${memory.memoryPressureFullAvg300.toFixed(1)}%`);
  }
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * The memory placement holds back on the node for its own processes (qits-2939), and whose it is:
 * `Node memory reserve 9.00 GiB (this target's own)` or `… (global default)`; with no marking from
 * a service that does not say yet. Undefined only while the target has no memory at all.
 */
export function reserveLine(row: Pick<TargetRow, 'memory'>): string | undefined {
  const memory = row.memory;
  if (!memory || typeof memory.nodeMemoryReserveBytes !== 'number') return undefined;
  const whose =
    memory.nodeMemoryReserveSource === 'TARGET'
      ? ' (this target’s own)'
      : memory.nodeMemoryReserveSource === 'GLOBAL'
        ? ' (global default)'
        : '';
  return `Node memory reserve ${formatBytes(memory.nodeMemoryReserveBytes)}${whose}`;
}

/**
 * Whether the target keeps a git mirror on its node (qits-3003, shown since qits-3019), one line:
 * `Git mirror: on · leases clone and fetch from the node’s mirror`, or `Git mirror: off · leases
 * clone from qits-githost`. Undefined from a service that does not send `gitMirror`.
 */
export function gitMirrorLine(row: Pick<TargetRow, 'gitMirror'>): string | undefined {
  if (typeof row.gitMirror !== 'boolean') return undefined;
  return row.gitMirror
    ? 'Git mirror: on · leases clone and fetch from the node’s mirror'
    : 'Git mirror: off · leases clone from qits-githost';
}

/**
 * Whether the target's node mirror caches artifacts (qits-3004), one line: `Artifacts mirror: on ·
 * builds, workspaces and CI here read maven and npm through the node's cache`, or `Artifacts
 * mirror: off · packages are read from qits-artifacts`. Undefined from a service that does not send
 * `artifactsMirror`.
 */
export function artifactsMirrorLine(row: Pick<TargetRow, 'artifactsMirror'>): string | undefined {
  if (typeof row.artifactsMirror !== 'boolean') return undefined;
  return row.artifactsMirror
    ? 'Artifacts mirror: on · builds, workspaces and CI here read maven and npm through the node’s cache'
    : 'Artifacts mirror: off · packages are read from qits-artifacts';
}

/**
 * Whether the target's node mirror caches container images (qits-3005), one line: `Image mirror:
 * on · the builder here pulls base images through the node's cache`, or `Image mirror: off · base
 * images are pulled from the platform`. Undefined from a service that does not send `imageMirror`.
 */
export function imageMirrorLine(row: Pick<TargetRow, 'imageMirror'>): string | undefined {
  if (typeof row.imageMirror !== 'boolean') return undefined;
  return row.imageMirror
    ? 'Image mirror: on · the builder here pulls base images through the node’s cache'
    : 'Image mirror: off · base images are pulled from the platform';
}

/** Docker's memory size grammar (go-units' `RAMInBytes`), as qits-system reads it. */
const DOCKER_SIZE = /^(\d+(?:\.\d+)?) ?([kmgtp])?(?:i?b)?$/i;

/**
 * A node memory reserve typed into a form (qits-2939), in bytes: a docker size (`9g`, `512MiB`,
 * binary multiples, any case) or plain bytes. Undefined for an empty field or one qits-system
 * would not read (the form says so and sends nothing).
 */
export function reserveBytes(value: string): number | undefined {
  const size = DOCKER_SIZE.exec(value.trim());
  if (!size) return undefined;
  const bytes = Math.floor(
    Number(size[1]) * 1024 ** 'bkmgtp'.indexOf((size[2] ?? 'b').toLowerCase()),
  );
  return Number.isSafeInteger(bytes) ? bytes : undefined;
}

/** Whether a typed node memory reserve can be sent: empty (the global default) or readable. */
export const reserveValid = (value: string): boolean =>
  value.trim() === '' || reserveBytes(value) !== undefined;

/** Bytes as the shortest exact docker size: `9g`, `512m`, `4k`, else plain bytes. */
export function dockerSize(bytes: number): string {
  for (const [unit, size] of [
    ['g', 1024 ** 3],
    ['m', 1024 ** 2],
    ['k', 1024],
  ] as const) {
    if (bytes > 0 && bytes % size === 0) return `${bytes / size}${unit}`;
  }
  return `${bytes}`;
}

/**
 * A reservation typed into a form: a whole number from 0 to 1024, else undefined (the form says
 * so and sends nothing). An empty field is 0.
 */
export function slotCount(value: string): number | undefined {
  const trimmed = value.trim();
  if (trimmed === '') return 0;
  if (!/^\d+$/.test(trimmed)) return undefined;
  const count = Number(trimmed);
  return count <= 1024 ? count : undefined;
}

/**
 * An optional slots total typed into a form: undefined for an empty field (the service decides),
 * the number when it is a whole number from 0 to 1024, else `false` (the form says so).
 */
export function optionalSlots(value: string): number | undefined | false {
  if (value.trim() === '') return undefined;
  return slotCount(value) ?? false;
}

/**
 * What a target's Edit holds: its description, each type's reservation, its slots ceiling
 * (qits-2940; empty: none, the memory's figure decides), its node memory reserve (empty: the
 * global default), as typed, whether it keeps a git mirror (qits-3019), whether that mirror
 * caches artifacts (qits-3004) or container images (qits-3005), and its release memory in MB
 * (qits-3532; empty: it offers none).
 */
export interface TargetDraft {
  readonly description: string;
  readonly reservations: Readonly<Record<SlotType, string>>;
  readonly slots: string;
  readonly nodeMemoryReserve: string;
  readonly gitMirror: boolean;
  readonly artifactsMirror: boolean;
  readonly imageMirror: boolean;
  readonly releaseMemory: string;
}

/** A target's row as its Edit reads it. */
type EditedRow = Pick<TargetRow, 'description' | 'reservations'> &
  Partial<
    Pick<
      TargetRow,
      'memory' | 'slots' | 'gitMirror' | 'artifactsMirror' | 'imageMirror' | 'releaseMemory'
    >
  >;

/**
 * The Edit a target opens with: what it has now. The slots ceiling is the operator's setting, empty
 * while there is none. The node memory reserve is the target's own as a docker size, and empty
 * while it follows the global default (or the service does not say whose).
 */
export function draftOf(row: EditedRow): TargetDraft {
  const memory = row.memory;
  const own =
    memory?.nodeMemoryReserveSource === 'TARGET' &&
    typeof memory.nodeMemoryReserveBytes === 'number'
      ? dockerSize(memory.nodeMemoryReserveBytes)
      : '';
  return {
    description: row.description ?? '',
    reservations: Object.fromEntries(
      SLOT_TYPES.map((type) => [type, `${row.reservations?.[type] ?? 0}`]),
    ) as Record<SlotType, string>,
    slots: typeof row.slots?.setting === 'number' ? `${row.slots.setting}` : '',
    nodeMemoryReserve: own,
    gitMirror: row.gitMirror === true,
    artifactsMirror: row.artifactsMirror === true,
    imageMirror: row.imageMirror === true,
    releaseMemory: releaseMemoryDraft(row),
  };
}

/**
 * A `patchTarget` body: only what changed (absent fields and members leave theirs). A null slots
 * setting clears the ceiling; a null node memory reserve clears the target's own back to the global
 * default.
 */
export interface TargetPatch {
  readonly description?: string;
  readonly reservations?: Partial<Record<SlotType, number>>;
  readonly slots?: number | null;
  readonly nodeMemoryReserve?: string | null;
  readonly gitMirror?: boolean;
  readonly artifactsMirror?: boolean;
  readonly imageMirror?: boolean;
  readonly releaseMemory?: number | null;
}

/**
 * What Save sends (qits-2351): the description when it changed, and only the reservations that
 * changed, as qits-system reads a patch (an absent field or member leaves its value). The node
 * memory reserve (qits-2939) as typed when it differs from what the Edit opened with, null when
 * the target's own was emptied (back to the global default), absent otherwise. The slots ceiling
 * (qits-2940) the same way: the typed number when it differs, null when the setting was emptied
 * (no ceiling), absent otherwise. The git mirror (qits-3019) when the switch differs from what the
 * target keeps, absent otherwise, and the artifacts mirror (qits-3004) and the image mirror
 * (qits-3005) the same way. The release memory (qits-3532) as typed, in MB, when it differs, null
 * when it was emptied (the target offers none), absent otherwise. `false` when a reservation or the
 * ceiling is not a whole number from 0 to 1024, the reserve is no docker size or the release
 * memory no whole number of MB (the card says so and sends nothing), undefined when nothing
 * changed.
 */
export function targetPatch(row: EditedRow, draft: TargetDraft): TargetPatch | undefined | false {
  const reservations: Partial<Record<SlotType, number>> = {};
  for (const type of SLOT_TYPES) {
    const count = slotCount(draft.reservations[type]);
    if (count === undefined) return false;
    if (count !== (row.reservations?.[type] ?? 0)) reservations[type] = count;
  }
  if (!reserveValid(draft.nodeMemoryReserve)) return false;
  if (!releaseMemoryValid(draft.releaseMemory)) return false;
  const ceiling = optionalSlots(draft.slots);
  if (ceiling === false) return false;
  const description = draft.description !== (row.description ?? '') ? draft.description : undefined;
  const changed = Object.keys(reservations).length > 0;
  const slots = slotsChange(row.slots?.setting, ceiling);
  const reserve = reserveChange(draftOf(row).nodeMemoryReserve, draft.nodeMemoryReserve.trim());
  const gitMirror = draft.gitMirror !== (row.gitMirror === true) ? draft.gitMirror : undefined;
  const artifactsMirror =
    draft.artifactsMirror !== (row.artifactsMirror === true) ? draft.artifactsMirror : undefined;
  const imageMirror =
    draft.imageMirror !== (row.imageMirror === true) ? draft.imageMirror : undefined;
  const releaseMemory = releaseMemoryChange(releaseMemoryDraft(row), draft.releaseMemory);
  if (
    description === undefined &&
    !changed &&
    slots === undefined &&
    reserve === undefined &&
    gitMirror === undefined &&
    artifactsMirror === undefined &&
    imageMirror === undefined &&
    releaseMemory === undefined
  ) {
    return undefined;
  }
  return {
    ...(description === undefined ? {} : { description }),
    ...(changed ? { reservations } : {}),
    ...(slots === undefined ? {} : { slots }),
    ...(reserve === undefined ? {} : { nodeMemoryReserve: reserve }),
    ...(gitMirror === undefined ? {} : { gitMirror }),
    ...(artifactsMirror === undefined ? {} : { artifactsMirror }),
    ...(imageMirror === undefined ? {} : { imageMirror }),
    ...(releaseMemory === undefined ? {} : { releaseMemory }),
  };
}

/** The slots setting to send: the typed ceiling when it changed, null when the setting was emptied. */
function slotsChange(
  setting: number | null | undefined,
  typed: number | undefined,
): number | null | undefined {
  const opened = typeof setting === 'number' ? setting : undefined;
  if (typed === opened) return undefined;
  return typed ?? null;
}

/** Whether a typed slots ceiling can be sent: empty (none) or a whole number from 0 to 1024. */
export const ceilingValid = (value: string): boolean => optionalSlots(value) !== false;

/** The reserve to send: the typed size when it changed, null when the own one was emptied. */
function reserveChange(opened: string, typed: string): string | null | undefined {
  if (typed === opened) return undefined;
  if (typed !== '') return typed;
  return opened === '' ? undefined : null;
}

/**
 * A patch as `patchTarget`'s body. The OpenAPI document types `nodeMemoryReserve` a string and
 * `slots` and `releaseMemory` integers, but qits-system reads an explicit null as "back to the
 * global default" (qits-2939), "no ceiling" (qits-2940) and "offers no release memory" (qits-3532).
 */
export const patchBody = (patch: TargetPatch): PatchTargetRequest => patch as PatchTargetRequest;

/**
 * The capability flags a target's runner reported as `true` (qits-4171), sorted: `buildkit`,
 * `docker`, `kvm`, `releaseIsolation`. Reported values that are not boolean `true` (`arch`,
 * `slots`, `labels`, a `false` flag) are not tags.
 */
export function capabilityFlags(row: Pick<TargetRow, 'capabilities'>): string[] {
  const reported = row.capabilities;
  if (reported === null || typeof reported !== 'object') return [];
  return Object.entries(reported)
    .filter(([, value]) => value === true)
    .map(([name]) => name)
    .sort();
}
