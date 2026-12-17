/**
 * The qits-system provider states the Targets page's specs read (qits-2351), named once so the
 * pact specs and the browser spec cannot drift apart, and so a state qits-system renames is
 * switched in one place.
 */

/** No target is declared: `createTarget` 201, `getTargetInstallScript`, and an empty `listTargets`. */
export const NO_TARGET = 'no target';

/** One connected target holding slot leases: `listTargets`, `listLeases?targetId=`. */
export const CONNECTED_WITH_LEASES = 'a connected target with leases';

/** One declared, disconnected target: its reads and writes, and the two checks' 409s. */
export const DECLARED = 'a declared target';

/**
 * One connected target: `startTargetSignIn` 202, the two checks' 202s, and `patchTarget` setting
 * its node memory reserve to `9g` (qits-2939).
 */
export const CONNECTED = 'a connected target';

/** A connected target whose claude sign-in waits for its code: get, submit, cancel. */
export const AWAITING_CODE = 'a connected target with a claude sign-in awaiting its code';

/**
 * `lab` with 9 GiB of its own node memory reserve (qits-2939): `listTargets`, and `patchTarget`
 * clearing it back to the global default.
 */
export const OWN_RESERVE = 'a target with its own memory reserve';

/**
 * `lab` sized by its memory (qits-2940): no slots setting, its memory holds 3, its runner said 6,
 * so its total is 3 (`MEMORY`). `getTarget`, `recalculateTargetSlots`, and `patchTarget` setting
 * a ceiling of 2 (`{"slots":2}`, answered `SETTING`). No pinned `@qits/system-golden-masters`
 * records it yet, so the tests reading it skip themselves until the pin moves.
 */
export const SIZED_BY_MEMORY = 'a target sized by its memory';

/**
 * `lab` with a slots setting (qits-2940): `patchTarget` clearing it (`{"slots":null}`), answered
 * with the runner's 6 (`REPORTED`). It records no `listTargets`, so no card opens with a setting
 * from a recording. Not pinned yet either.
 */
export const SLOTS_SETTING = 'a target with a slots setting';

/**
 * `lab` keeping no git mirror (qits-3003): `patchTarget` turning it on (`{"gitMirror":true}`),
 * answered with `gitMirror` true (qits-3019's switch).
 */
export const WITHOUT_MIRROR = 'a target without a node mirror';

/**
 * `lab` keeping a git mirror (qits-3003): `getTarget` with `gitMirror` true, and `patchTarget`
 * turning it off (`{"gitMirror":false}`). It records no `listTargets`, so a card that opens with the
 * mirror on is derived from another state's list.
 */
export const KEEPING_MIRROR = 'a target keeping a node mirror';

/**
 * `lab` whose node mirror caches no artifacts (qits-3004): `patchTarget` turning it on
 * (`{"artifactsMirror":true}`), and `resetTargetNodeMirror` resetting the artifacts cache
 * (`{"mirror":"artifacts"}`, 202). Recorded from the `@qits/system-golden-masters` pin that carries
 * qits-3004's states on; the specs reading it skip themselves before that.
 */
export const WITHOUT_ARTIFACTS_MIRROR = 'a target without an artifacts mirror';

/**
 * `lab` whose node mirror caches artifacts (qits-3004): `getTarget` with `artifactsMirror` true,
 * `patchTarget` turning it off (`{"artifactsMirror":false}`), and `resetTargetNodeMirror` resetting
 * the artifacts cache (`{"mirror":"artifacts"}`, 202). It records no `listTargets`.
 */
export const KEEPING_ARTIFACTS_MIRROR = 'a target keeping an artifacts mirror';

/**
 * `lab` whose node mirror caches no container images (qits-3005): `patchTarget` turning it on
 * (`{"imageMirror":true}`), and `resetTargetNodeMirror` resetting the image cache
 * (`{"mirror":"images"}`, 202). Recorded from the `@qits/system-golden-masters` pin that carries
 * qits-3005's states on; the specs reading it skip themselves before that.
 */
export const WITHOUT_IMAGE_MIRROR = 'a target without an image mirror';

/**
 * `lab` whose node mirror caches container images (qits-3005): `getTarget` with `imageMirror`
 * true, `patchTarget` turning it off (`{"imageMirror":false}`), and `resetTargetNodeMirror`
 * resetting the image cache (`{"mirror":"images"}`, 202). It records no `listTargets`.
 */
export const KEEPING_IMAGE_MIRROR = 'a target keeping an image mirror';

/**
 * A RELEASE lease running on `lab` (qits-3371): 4000 MB of release memory held, work key
 * `rel-rr-1`, step `rr-1-build`. Its `getTargetCapacity?slotType=RELEASE` (held 4000 MB, 0 queued)
 * is the Targets page's queued count (qits-3532), asked with the release tenant's bearer.
 */
export const RUNNING_RELEASE_LEASE = 'a running release lease';

/** A registered runner: `rotateTargetRegistrationToken` with a slots total. */
export const REGISTERED_RUNNER = 'a registered runner';

/**
 * A quarantined target in the list: no `@qits/system-golden-masters` recording holds one yet, so
 * the Greenlight test skips itself until qits-system records `listTargets` in this state.
 */
export const QUARANTINED = 'a quarantined target';

/**
 * The terminals' states (qits-2356): no terminal is open (`openTerminal` 201; `getTerminal` 404
 * from the pin that records qits-2356's states).
 */
export const NO_TERMINAL = 'no terminal';

/** One open exec terminal, `sh` in `dev-qits-ci.1.…`: `getTerminal` 200 and `closeTerminal` 204. */
export const AN_OPEN_EXEC_TERMINAL = 'an open exec terminal';

/**
 * A stopped container, `a-stopped-one`: `openTerminal` 409 (`container a-stopped-one is not
 * running`), from the pin that records qits-2356's states.
 */
export const A_STOPPED_CONTAINER = 'a stopped container';

/**
 * `lab` whose runner sent its live use (qits-3963): 42.5 % of 16 cores, 12 of 32 GiB memory, 200
 * of 512 GiB storage, 4000 of 8000 MB release memory, one running lease, and one queued lease any
 * target may take. `getTargetsUsage`, the nodes menu's read.
 */
export const REPORTING_USAGE = 'a target reporting its usage';

/**
 * `lab` in maintenance (qits-3705): an ad hoc window without an end ("kernel upgrade", set by
 * `an-operator`, leases DRAIN). `getTarget`, `clearTargetMaintenance` (200, the target out of
 * maintenance), an empty `listTargetMaintenanceSchedules`, and `addTargetMaintenanceSchedule`
 * (201: Saturday and Sunday, 22:00–06:00 Europe/Berlin, "nightly backups"). It records no
 * `listTargets`. `a connected target` records `setTargetMaintenance` (until 2099, "kernel
 * upgrade", DRAIN).
 */
export const IN_MAINTENANCE = 'a target in maintenance';

/**
 * `lab` in the same ad hoc maintenance holding one recurring window (qits-3705): Saturday,
 * 22:00–06:00 Europe/Berlin, "nightly backups". `listTargets`, `getTarget`,
 * `listTargetMaintenanceSchedules` and `removeTargetMaintenanceSchedule` (204).
 */
export const WITH_MAINTENANCE_SCHEDULE = 'a target with a maintenance schedule';
