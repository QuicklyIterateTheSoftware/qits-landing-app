import { qitsOperation } from '@qits/angular';
import {
  cancelTargetSignIn,
  createTarget,
  deleteTarget,
  getTargetCapacity,
  getTargetHealth,
  getTargetInstallScript,
  getTargetSignIn,
  getTargetsUsage,
  greenlightTarget,
  listTargets,
  patchTarget,
  recalculateTargetSlots,
  requestTargetHealthCheck,
  requestTargetLoginCheck,
  resetTargetNodeMirror,
  rotateTargetRegistrationToken,
  startTargetSignIn,
  submitTargetSignInCode,
} from '../../api/system';
import {
  GET_TARGET_HEALTH,
  LIST_TARGET_ROWS,
  LIST_TARGETS,
  RELEASE_QUEUE,
  STATUS_ONLY,
  TARGET_REFUSAL,
  TARGET_REGISTRATION,
  TARGET_ROW,
  TARGET_SIGN_IN,
  TARGETS_USAGE_FIELDS,
} from './targets.consumes';

/**
 * qits-system's execution targets (epic qits-112) declared as operations (qits-2145), read by the
 * lightning menu's runners and slots line (`app-runner-slots`) through its own `qitsResource`
 * (qits-2146; `TargetsStore` read them before); `targets.operations.pact.spec.ts` binds it.
 */
export const TARGET_LIST = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'listTargets',
  method: 'GET',
  call: listTargets,
  consumes: LIST_TARGETS,
});

/**
 * `TARGETS_USAGE` (qits-3963): every node's live CPU, memory and storage use, online state and
 * leases, read by the top bar's nodes menu (`app-nodes-menu`). Any credential may read it.
 */
export const TARGETS_USAGE = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'getTargetsUsage',
  method: 'GET',
  call: getTargetsUsage,
  consumes: TARGETS_USAGE_FIELDS,
});

/*
 * The System section's Targets page (qits-2351, `SystemTargetsPage`) reads and writes the targets
 * through the operations below; `targets.operations.pact.spec.ts` binds each with the same
 * provider, operationId and `consumes`. Reading needs a read role (an agent may); the writes need
 * qits:admin, qits:admin-agent, qits:desk-admin, qits:desk or qits:system, the sign-in doors
 * qits:admin, qits:admin-agent or qits:desk-admin, and a login check qits:admin,
 * qits:admin-agent, qits:desk-admin or qits:desk. Every write reads its refusal's `code` and
 * `message` (`TARGET_REFUSAL`), which `target-refusals.ts` says in the page's words.
 */

/** `TARGET_ROWS`: every target, by name, each as its card shows it. */
export const TARGET_ROWS = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'listTargets',
  method: 'GET',
  call: listTargets,
  consumes: LIST_TARGET_ROWS,
});

/**
 * `RELEASE_CAPACITY` (qits-3532): the RELEASE slot type's capacity, `getTargetCapacity?slotType=
 * RELEASE`, read once by the Targets page for the count of RELEASE leases queued for release
 * memory. A queued lease has no target until it is granted, so the count is the platform's, shown
 * on every card's release row. Its readers are the targets' (an agent and a desk may too).
 */
export const RELEASE_CAPACITY = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'getTargetCapacity',
  method: 'GET',
  call: getTargetCapacity,
  consumes: RELEASE_QUEUE,
});

/** `TARGET_CREATE`: declares a target; 201 with its one-time install line, 409 TARGET_NAME_TAKEN. */
export const TARGET_CREATE = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'createTarget',
  method: 'POST',
  call: createTarget,
  consumes: TARGET_REGISTRATION,
  errorConsumes: TARGET_REFUSAL,
});

/** `TARGET_INSTALL_SCRIPT`: the install script the install line pipes into `sh`, as text. */
export const TARGET_INSTALL_SCRIPT = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'getTargetInstallScript',
  method: 'GET',
  call: getTargetInstallScript,
  consumes: STATUS_ONLY,
});

/**
 * `TARGET_PATCH`: a target's description, reservations, node memory reserve (qits-2939; null
 * clears it), slots setting (qits-2940, the ceiling on its total; null clears it, as
 * `qits targets update --target <t> --slots <n>|none` does), git mirror (qits-3019, `true` or
 * `false`, as `qits targets update --git-mirror on|off` does), artifacts mirror (qits-3004,
 * `artifactsMirror`, `true` or `false`) and image mirror (qits-3005, `imageMirror`, `true` or
 * `false`, as `qits targets update --image-mirror on|off` does; 502 IDP_REFUSED or 503
 * COMMISSIONING_OFF when turning any of the three on cannot be commissioned) and release memory
 * (qits-3532, `releaseMemory` in MB for RELEASE leases; null or 0 offers none); 409
 * RESERVATIONS_EXCEED_TOTAL (above
 * the effective total the patch leaves) or MAXIMUM_BELOW_RESERVATION, 400 SLOTS_EXCEED_MEMORY,
 * RELEASE_MEMORY_EXCEEDS_MEMORY (more than the target's memory less its node memory reserve), a
 * reserve it cannot read or a slots setting outside 0..1024. It publishes no event: the page reads
 * the list again after it.
 */
export const TARGET_PATCH = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'patchTarget',
  method: 'PATCH',
  call: patchTarget,
  consumes: STATUS_ONLY,
  errorConsumes: TARGET_REFUSAL,
});

/**
 * `TARGET_SLOTS_RECALCULATE` (qits-2940): works the target's slots total out again from its
 * memory, its setting and its runner's hello, as `qits targets recalculate --target <t>` does; 200
 * with the target as it now is, which its card shows in place of its row.
 */
export const TARGET_SLOTS_RECALCULATE = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'recalculateTargetSlots',
  method: 'POST',
  call: recalculateTargetSlots,
  consumes: TARGET_ROW,
  errorConsumes: TARGET_REFUSAL,
});

/** `TARGET_DELETE`: 204, or 409 TARGET_BUSY while it holds a lease that has not ended. */
export const TARGET_DELETE = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'deleteTarget',
  method: 'DELETE',
  call: deleteTarget,
  consumes: STATUS_ONLY,
  errorConsumes: TARGET_REFUSAL,
});

/** `TARGET_TOKEN_ROTATE`: a new registration token, and the install line carrying it. */
export const TARGET_TOKEN_ROTATE = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'rotateTargetRegistrationToken',
  method: 'POST',
  call: rotateTargetRegistrationToken,
  consumes: TARGET_REGISTRATION,
  errorConsumes: TARGET_REFUSAL,
});

/** `TARGET_GREENLIGHT`: lifts a target's quarantine. The page reads the list again after it. */
export const TARGET_GREENLIGHT = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'greenlightTarget',
  method: 'POST',
  call: greenlightTarget,
  consumes: STATUS_ONLY,
  errorConsumes: TARGET_REFUSAL,
});

/**
 * `TARGET_MIRROR_RESET` (qits-3248): resets the target's node mirror cache (qits-3021,
 * `{"mirror":"git"}`, as `qits targets reset-mirror` does): its runner drops the cache, so the next
 * clone starts from scratch. 202 with the target, its `mirrorResets` raised; 400 UNKNOWN_MIRROR, 404.
 * Asked whether the mirror is on or off. The artifacts cache's reset is the same door with
 * `{"mirror":"artifacts"}` (qits-3004): the node's artifacts cache is deleted, so the next builds
 * there fetch everything again. The image cache's reset is the same door with
 * `{"mirror":"images"}` (qits-3005): the node's image cache is deleted, so the next build there
 * pulls its base images from the platform again. The page reads the list again after it.
 */
export const TARGET_MIRROR_RESET = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'resetTargetNodeMirror',
  method: 'POST',
  call: resetTargetNodeMirror,
  consumes: STATUS_ONLY,
  errorConsumes: TARGET_REFUSAL,
});

/** `TARGET_HEALTH`: the last settled health check (200), or none yet (204). */
export const TARGET_HEALTH = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'getTargetHealth',
  method: 'GET',
  call: getTargetHealth,
  consumes: GET_TARGET_HEALTH,
});

/**
 * `TARGET_HEALTH_CHECK`: asks the runner for a health check (202); 409 TARGET_UNAVAILABLE while it
 * is not connected. Its result publishes no event: the page reads the list again after it, and
 * Refresh later.
 */
export const TARGET_HEALTH_CHECK = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'requestTargetHealthCheck',
  method: 'POST',
  call: requestTargetHealthCheck,
  consumes: STATUS_ONLY,
  errorConsumes: TARGET_REFUSAL,
});

/**
 * `TARGET_LOGIN_CHECK`: asks the runner to check each harness's sign-in (202); 409
 * TARGET_UNAVAILABLE. Its answer arrives as `TargetLoginChanged`, which reads the list again.
 */
export const TARGET_LOGIN_CHECK = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'requestTargetLoginCheck',
  method: 'POST',
  call: requestTargetLoginCheck,
  consumes: STATUS_ONLY,
  errorConsumes: TARGET_REFUSAL,
});

/** `TARGET_SIGN_IN_START`: starts a harness's sign-in (202 STARTING); 409 SIGN_IN_RUNNING. */
export const TARGET_SIGN_IN_START = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'startTargetSignIn',
  method: 'POST',
  call: startTargetSignIn,
  consumes: TARGET_SIGN_IN,
  errorConsumes: TARGET_REFUSAL,
});

/** `TARGET_SIGN_IN_READ`: one sign-in, followed while it has not settled; 404 SIGN_IN_NOT_FOUND. */
export const TARGET_SIGN_IN_READ = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'getTargetSignIn',
  method: 'GET',
  call: getTargetSignIn,
  consumes: TARGET_SIGN_IN,
});

/** `TARGET_SIGN_IN_CODE`: relays the browser's code (202); 409 SIGN_IN_NOT_AWAITING_CODE. */
export const TARGET_SIGN_IN_CODE = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'submitTargetSignInCode',
  method: 'POST',
  call: submitTargetSignInCode,
  consumes: TARGET_SIGN_IN,
  errorConsumes: TARGET_REFUSAL,
});

/** `TARGET_SIGN_IN_CANCEL`: ends a sign-in (202 CANCELLED, or as it settled). */
export const TARGET_SIGN_IN_CANCEL = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'cancelTargetSignIn',
  method: 'DELETE',
  call: cancelTargetSignIn,
  consumes: TARGET_SIGN_IN,
  errorConsumes: TARGET_REFUSAL,
});
