import type {
  CreateTargetResponses,
  GetTargetSignInResponses,
  GetTargetsUsageResponses,
  ListTargetsResponses,
  RecalculateTargetSlotsResponses,
} from '../../api/system';
import type { Consumed } from '@qits/angular';

/**
 * What the app reads from qits-system's answer (epic qits-112): `TARGET_LIST`
 * (`targets.operations.ts`) declares it as `consumes`, so nothing else can be read, and its pact
 * spec binds the same list. To read another field, add it here.
 */

/**
 * `TARGET_LIST`: every execution target, for the nodes menu's slots (qits-4006; the lightning
 * menu's runners and slots line until then): `id` joins a target to its node's use.
 * `used` and `reservations` are read by slot type (`workspace`, `desk`, `agent`; qits-4010 removed
 * `ci`). `targetOf` maps `reservations` to `reserved`. Release memory is the use's (`TARGETS_USAGE`).
 */
export const LIST_TARGETS = [
  '[].id',
  '[].connected',
  '[].slotsTotal',
  '[].used.workspace',
  '[].used.desk',
  '[].used.agent',
  '[].reservations.workspace',
  '[].reservations.desk',
  '[].reservations.agent',
] as const;

/**
 * `TARGETS_USAGE` (qits-3963): every node's live use, for the top bar's nodes menu. Its CPU busy
 * share and cores, memory and storage used of total (bytes), its release memory (MB, null while it
 * offers none), its running and queued leases, whether its runner is online, and when the runner
 * sent the figures. A figure the runner has not sent is null.
 */
export const TARGETS_USAGE_FIELDS = [
  'targets[].id',
  'targets[].name',
  'targets[].online',
  'targets[].connectionState',
  'targets[].cpu.busyPercent',
  'targets[].cpu.cores',
  'targets[].memory.usedBytes',
  'targets[].memory.totalBytes',
  'targets[].storage.usedBytes',
  'targets[].storage.totalBytes',
  'targets[].releaseMemory.total',
  'targets[].releaseMemory.used',
  'targets[].leases.running',
  'targets[].leases.queued',
  'targets[].sampledAt',
  'unplacedQueued',
] as const;

/** Every node's use, cut to what the nodes menu reads. */
export type TargetsUsage = Consumed<GetTargetsUsageResponses[200], typeof TARGETS_USAGE_FIELDS>;

/** One node's use. */
export type TargetUsage = NonNullable<TargetsUsage['targets']>[number];

/** One target, cut to what the store reads. */
export type TargetEntry = Consumed<ListTargetsResponses[200], typeof LIST_TARGETS>[number];

/**
 * `TARGET_ROWS` (qits-2351): every execution target, for the System section's Targets page, a
 * second read of `listTargets` beside `TARGET_LIST` (the nodes menu's, `show-node-slots`).
 * Everything a target's card shows: who it is (name, description, the runner's hostname), its
 * connection (since when, last seen, the runner's version), its quarantine, its slots (the
 * effective total, and per type the reservation, the ceiling and the use), each harness's
 * sign-in and the manual commands, the last health check and the node's memory. Not
 * `credentialVolume` or `engineId`: nothing shows them.
 *
 * `slots` (qits-2940): the figures the effective `slotsTotal` is chosen from (the operator's
 * setting, what the memory holds, what the runner reported) and which one it is, read whole. The
 * pinned `@qits/system-golden-masters` records no `slots` yet, so the pact spec binds it only in
 * the states whose recording holds it (`rowsBoundIn`); every recording does from the pin that
 * records qits-2940's states on.
 *
 * `gitMirror` (qits-3019): whether the target keeps a git mirror on its node (qits-3003), shown
 * on the card and switched in its Edit; every pinned `listTargets` recording holds it.
 *
 * `artifactsMirror` (qits-3004): whether the node mirror caches artifacts, shown on the card and
 * switched in its Edit; every pinned `listTargets` recording holds it, and so does the
 * recalculated target.
 *
 * `imageMirror` (qits-3005): whether the node mirror caches container images, shown on the card
 * and switched in its Edit; every pinned `listTargets` recording holds it too, and so does the
 * recalculated target.
 *
 * `releaseMemory` (qits-3532): the MB of release memory the target offers to RELEASE leases
 * (qits-3371), what they lease and what is free, read whole; null while it offers none. Shown as
 * the release row of the card's slots and set in its Edit. Every pinned recording holds it, null.
 *
 * `connectionState`, `upgradingFrom`, `upgradingTo`, `upgradingSince` (qits-3630): whether the
 * runner is connected, upgrading (online, finishing its leases before its successor starts) or
 * disconnected, and the versions of an upgrade. `connected` keeps its meaning (takes new leases),
 * and the card falls back to it from a service that does not send `connectionState`. No pinned
 * recording holds them yet, so the pact spec binds them only where one does (`LATE_FIELDS`).
 *
 * `maintenance`, `maintenanceWindow` (qits-3705): whether a maintenance window holds the target
 * now (active, AD_HOC or SCHEDULED, its reason, since and until when, who started it, and whether
 * its leases drain or were ended), and the ad hoc window as set, active or still to start (null
 * when none), each read whole. The card's Maintenance section shows both
 * (`target-maintenance.ts`). The recurring windows are read on their own when the section's
 * Schedules open (`TARGET_MAINTENANCE_SCHEDULES`), so `maintenanceSchedules` is not read here.
 * Every pinned `listTargets` recording holds them (`@qits/system-goservice-golden-masters`).
 *
 * `capabilities` (qits-4171, epic qits-2397): what the runner's hello reported, a free object
 * (`{kvm: true, releaseIsolation: true, arch: 'amd64', slots: 2, ...}`), read whole. The card tags
 * the flags that are `true` (`capabilityFlags`). No pinned recording holds it yet, so the pact
 * spec binds it only where one does (`LATE_FIELDS`).
 */
export const LIST_TARGET_ROWS = [
  '[].id',
  '[].name',
  '[].description',
  '[].hostname',
  '[].slotsTotal',
  '[].slots',
  '[].reservations.workspace',
  '[].reservations.desk',
  '[].reservations.agent',
  '[].maximums.workspace',
  '[].maximums.desk',
  '[].maximums.agent',
  '[].used.workspace',
  '[].used.desk',
  '[].used.agent',
  '[].login',
  '[].loginCommand',
  '[].kimiLoginCommand',
  '[].connected',
  '[].connectionState',
  '[].upgradingFrom',
  '[].upgradingTo',
  '[].upgradingSince',
  '[].connectedSince',
  '[].lastSeenAt',
  '[].runnerVersion',
  '[].quarantined',
  '[].quarantineReason',
  '[].quarantinedAt',
  '[].lastHealthCheckAt',
  '[].lastHealthCheckOk',
  '[].memory',
  '[].gitMirror',
  '[].artifactsMirror',
  '[].imageMirror',
  '[].releaseMemory',
  '[].maintenance',
  '[].maintenanceWindow',
  '[].capabilities',
] as const;

/** One target, cut to what the Targets page reads. */
export type TargetRow = Consumed<ListTargetsResponses[200], typeof LIST_TARGET_ROWS>[number];

/**
 * `TARGET_SLOTS_RECALCULATE` (qits-2940): the target as the recalculation left it, cut to what its
 * card shows (`LIST_TARGET_ROWS`, one target): the card puts it in place of its row, so the new
 * total and which figure it is show without reading the list again.
 */
export const TARGET_ROW = [
  'id',
  'name',
  'description',
  'hostname',
  'slotsTotal',
  'slots',
  'reservations.workspace',
  'reservations.desk',
  'reservations.agent',
  'maximums.workspace',
  'maximums.desk',
  'maximums.agent',
  'used.workspace',
  'used.desk',
  'used.agent',
  'login',
  'loginCommand',
  'kimiLoginCommand',
  'connected',
  'connectionState',
  'upgradingFrom',
  'upgradingTo',
  'upgradingSince',
  'connectedSince',
  'lastSeenAt',
  'runnerVersion',
  'quarantined',
  'quarantineReason',
  'quarantinedAt',
  'lastHealthCheckAt',
  'lastHealthCheckOk',
  'memory',
  'gitMirror',
  'artifactsMirror',
  'imageMirror',
  'releaseMemory',
  'maintenance',
  'maintenanceWindow',
  'capabilities',
] as const;

/** A recalculated target, cut to what its card shows: a {@link TargetRow}. */
export type TargetAnswer = Consumed<RecalculateTargetSlotsResponses[200], typeof TARGET_ROW>;

/**
 * What every target write's refusal says (qits-2351): qits-system's `ErrorBody`, its `code`
 * (`TARGET_NAME_TAKEN`, `TARGET_BUSY`, `SIGN_IN_RUNNING`, …) and its `message`, which
 * `target-refusals.ts` turns into the page's words. Each write declares it as its `errorConsumes`.
 */
export const TARGET_REFUSAL = ['code', 'message'] as const;

/**
 * `TARGET_CREATE` and `TARGET_TOKEN_ROTATE` (qits-2351): the one-time install line the answer
 * carries, shown once and never again (the registration token rides inside it). The rest of the
 * answer is the target, which the page reads again from the list instead.
 */
export const TARGET_REGISTRATION = ['installLine'] as const;

/** A registration, cut to what the page reads: its install line. */
export type TargetRegistrationLine = Consumed<
  CreateTargetResponses[201],
  typeof TARGET_REGISTRATION
>;

/**
 * `TARGET_HEALTH` (qits-2351): the last settled health check, read when its Details open: when it
 * ran, whether it passed, why not, and each check's name, verdict and detail. The OpenAPI document
 * types the body `unknown`, so `targetHealthOf` (`target-health.ts`) reads it; a 204 is none yet.
 */
export const GET_TARGET_HEALTH = [
  'at',
  'ok',
  'detail',
  'checks[].name',
  'checks[].ok',
  'checks[].detail',
] as const;

/**
 * The sign-in doors (qits-2351: `TARGET_SIGN_IN_START`, `TARGET_SIGN_IN`, `TARGET_SIGN_IN_CODE`,
 * `TARGET_SIGN_IN_CANCEL`): the sign-in by its id, its harness and state, the browser url and the
 * kimi device code while it waits for a person, and why on a terminal state.
 */
export const TARGET_SIGN_IN = [
  'signInId',
  'harness',
  'state',
  'url',
  'userCode',
  'detail',
] as const;

/** A sign-in, cut to what the page reads. */
export type TargetSignInState = Consumed<GetTargetSignInResponses[200], typeof TARGET_SIGN_IN>;

/**
 * `RELEASE_CAPACITY` (qits-3532): how many RELEASE leases are queued for release memory on the
 * platform. A queued lease has no target until it is granted, so the Targets page reads the count
 * once for every card (`getTargetCapacity?slotType=RELEASE`).
 */
export const RELEASE_QUEUE = ['queued'] as const;

/** The writes whose answer the page does not read (it reads the list again): the status only. */
export const STATUS_ONLY = [] as const;
