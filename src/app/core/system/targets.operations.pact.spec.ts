import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as systemClient } from '../../api/system/client.gen';
import { provideHeyApiClient } from '../../api/system/client/client.gen';
import { addGoldenInteraction, assertPactPart } from '@qits/angular/testing';
import { isRecorded, systemGoldenMasters as masters } from '../../../testing/golden-masters';
import {
  AWAITING_CODE,
  CONNECTED,
  CONNECTED_WITH_LEASES,
  DECLARED,
  KEEPING_ARTIFACTS_MIRROR,
  KEEPING_IMAGE_MIRROR,
  KEEPING_MIRROR,
  NO_TARGET,
  OWN_RESERVE,
  QUARANTINED,
  REGISTERED_RUNNER,
  REPORTING_USAGE,
  RUNNING_RELEASE_LEASE,
  SIZED_BY_MEMORY,
  SLOTS_SETTING,
  WITHOUT_ARTIFACTS_MIRROR,
  WITHOUT_IMAGE_MIRROR,
  WITHOUT_MIRROR,
  WITH_MAINTENANCE_SCHEDULE,
} from '../../../testing/system-states';
import { signInAs, stateBearer } from '../../../testing/state-bearer';
import type { InteractionSlug } from '../../interactions';
import { isTerminal } from './sign-in';
import { targetHealthOf } from './target-health';
import { targetOf } from './targets';
import { STATUS_ONLY, TARGET_REFUSAL } from './targets.consumes';
import {
  RELEASE_CAPACITY,
  TARGET_CREATE,
  TARGET_DELETE,
  TARGET_GREENLIGHT,
  TARGET_HEALTH,
  TARGET_HEALTH_CHECK,
  TARGET_INSTALL_SCRIPT,
  TARGET_LIST,
  TARGET_LOGIN_CHECK,
  TARGET_MIRROR_RESET,
  TARGET_PATCH,
  TARGET_ROWS,
  TARGET_SIGN_IN_CANCEL,
  TARGET_SIGN_IN_CODE,
  TARGET_SIGN_IN_READ,
  TARGET_SIGN_IN_START,
  TARGET_SLOTS_RECALCULATE,
  TARGET_TOKEN_ROTATE,
  TARGETS_USAGE,
} from './targets.operations';

/**
 * The targets' part of qits-landing-app's pact with qits-system-goservice (epic qits-112), in
 * `pacts/qits-landing-app_qits-system-goservice.json` — the same file `swarm.operations.pact.spec.ts`
 * owns the swarm's operations of (`assertPactPart`, qits-2344).
 *
 * `TARGET_LIST` is the nodes menu's list of execution targets, for each node's slots and the fleet
 * line (`show-node-slots`, qits-4006; the lightning menu's `show-runner-slots` until then), read in
 * "a connected target with leases"; the test runs the operation's own `fetch`.
 *
 * The System section's Targets page (qits-2351) reads and writes the rest, each operation's own
 * `fetch` against the recorded request: `TARGET_ROWS` (`show-targets`) in "a connected target with
 * leases", in "a declared target" (not connected), in "a quarantined target" and, empty, in "no
 * target"; declaring (`createTarget` 201) and the install script in "no target"; the declared
 * target's patch, delete (204) and health in "a declared target", with the two checks' 409
 * TARGET_UNAVAILABLE as refusal rows and their 202s in "a connected target"; greenlight in "a
 * quarantined target"; a token rotation in "a registered runner"; a sign-in started in "a connected
 * target", and followed, given its code and cancelled in "a connected target with a claude sign-in
 * awaiting its code". A node memory reserve (qits-2939): set to `9g` in "a connected target", and
 * a target holding its own listed and cleared (an explicit null) in "a target with its own memory
 * reserve". Ids in a path are the states' params, sent as provider-state expressions.
 *
 * The slots total (qits-2940): a ceiling set in "a target sized by its memory" and cleared in "a
 * target with a slots setting" (`edit-target`), and a recalculation in the first
 * (`recalculate-target-slots`), each skipping itself until the pinned golden masters record it.
 * `TARGET_ROWS` binds `[].slots` only where the state's `listTargets` recording holds it
 * (`rowsBoundIn`): none before that pin, every one from it on.
 *
 * The git mirror (qits-3019): `TARGET_ROWS` binds `[].gitMirror` in every list, and the Edit's
 * switch turns it on in "a target without a node mirror" and off in "a target keeping a node
 * mirror" (`edit-target`, `{"gitMirror":true|false}`). Its Reset cache (qits-3248) resets the
 * git mirror cache in both, off and on (`reset-target-mirror`, `{"mirror":"git"}`, 202).
 *
 * The artifacts mirror (qits-3004): `TARGET_ROWS` binds `[].artifactsMirror` in every list (and
 * `TARGET_SLOTS_RECALCULATE` its `artifactsMirror`), the Edit's switch turns it on in "a target
 * without an artifacts mirror" and off in "a target keeping an artifacts mirror" (`edit-target`,
 * `{"artifactsMirror":true|false}`), and Reset artifacts cache resets it in both
 * (`reset-target-artifacts`, `{"mirror":"artifacts"}`, 202).
 *
 * The image mirror (qits-3005), the same shape: `TARGET_ROWS` binds `[].imageMirror` in every list
 * (and `TARGET_SLOTS_RECALCULATE` its `imageMirror`), the Edit's switch turns it on in "a target
 * without an image mirror" and off in "a target keeping an image mirror" (`edit-target`,
 * `{"imageMirror":true|false}`), and Reset image cache resets it in both (`reset-target-images`,
 * `{"mirror":"images"}`, 202).
 *
 * The connection state (qits-3630): `TARGET_ROWS` and `TARGET_SLOTS_RECALCULATE` read
 * `connectionState`, `upgradingFrom`, `upgradingTo` and `upgradingSince`, late fields like `slots`:
 * bound only where the pinned recording holds them, none yet.
 *
 * The nodes menu (qits-3963): `TARGETS_USAGE` (`show-nodes-usage`) reads every node's live use in
 * "a target reporting its usage".
 *
 * Maintenance (qits-3705): `TARGET_ROWS` (and `TARGET_SLOTS_RECALCULATE`) bind `[].maintenance`
 * and `[].maintenanceWindow` whole in every list, and a target in maintenance is listed in "a
 * target with a maintenance schedule". The maintenance doors are
 * `target-maintenance.operations.pact.spec.ts`'s.
 *
 * Release memory (qits-3532): `TARGET_ROWS` binds `[].releaseMemory` in every list (and
 * `TARGET_SLOTS_RECALCULATE` its `releaseMemory`); every pinned recording holds it null, as no
 * state lists a target offering release memory yet. The queued count (`show-release-queue`,
 * `getTargetCapacity?slotType=RELEASE`) is read in "a running release lease", with that state's
 * bearer (the release tenant's; `signInAs`). No pinned state records `patchTarget` setting or
 * clearing `releaseMemory`, so Save's release memory has no interaction yet.
 */
const CONSUMER = 'qits-landing-app';
/**
 * The one-time install line qits-system answers on declaring a target and on rotating its token:
 * the public onboarding script piped into `sudo env QITS_ONBOARDING_TOKEN=… … sh`, the token and
 * the runner's registration riding as env (qits-system-golden-masters 2026.1220.202238 on).
 */
const ONBOARDING_INSTALL_LINE =
  /^curl -fsSL https:\/\/\S+\/onboarding \| sudo env QITS_ONBOARDING_TOKEN='[^']+' .*QITS_SYSTEM_RUNNER_REGISTRATION_TOKEN='[^']+' .* sh$/;

const PROVIDER = 'qits-system-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

/** The operations this spec owns in that file. */
const OPERATIONS = [
  'listTargets',
  'createTarget',
  'getTargetInstallScript',
  'patchTarget',
  'deleteTarget',
  'rotateTargetRegistrationToken',
  'greenlightTarget',
  'getTargetHealth',
  'requestTargetHealthCheck',
  'requestTargetLoginCheck',
  'startTargetSignIn',
  'getTargetSignIn',
  'submitTargetSignInCode',
  'cancelTargetSignIn',
  'recalculateTargetSlots',
  'resetTargetNodeMirror',
  'getTargetCapacity',
  'getTargetsUsage',
];

/** A state's param, as the recording names it. */
const param = (state: string, operationId: string, name: string): string =>
  masters.operation(state, operationId).params[name];

/** The interaction `slug` in `state`, binding `consumes` of `operationId`'s recorded answer. */
const given = (
  state: string,
  operationId: string,
  slug: InteractionSlug,
  consumes: readonly string[],
) =>
  addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes,
  });

/** The target fields a pinned recording may not hold yet, bound only where it does. */
const LATE_FIELDS = [
  // qits-2940: every recording holds it from the pin that records qits-2940's states on.
  'slots',
  // qits-3630: the runner's connection state and its upgrade. qits-system releases them before
  // this app; they bind once the pinned recordings hold them, so an older provider still verifies.
  'connectionState',
  'upgradingFrom',
  'upgradingTo',
  'upgradingSince',
  // qits-4171: what the runner's hello reported; binds once a pinned recording holds it.
  'capabilities',
] as const;

/** Whether `target`, one recorded target, holds `field`. */
const holds = (target: unknown, field: string): boolean =>
  target !== null && typeof target === 'object' && field in target;

/**
 * `TARGET_ROWS.consumes` as `state`'s `listTargets` recording can bind them: `[].slots`
 * (qits-2940) only when every recorded target holds it, which no pinned recording does before the
 * pin that records that ticket's states. Once it does, every row binds the whole list again.
 */
const rowsBoundIn = (
  state: string,
  consumes: readonly string[] = TARGET_ROWS.consumes,
): readonly string[] => {
  const body = masters.body(state, 'listTargets');
  const missing = LATE_FIELDS.filter(
    (field) => !Array.isArray(body) || !body.every((target) => holds(target, field)),
  ).map((field) => `[].${field}`);
  return consumes.filter((path) => !missing.includes(path));
};

/** `consumes` of one recorded target (`TARGET_ROW`), without the late fields it does not hold. */
const rowBoundIn = (
  state: string,
  operationId: string,
  consumes: readonly string[],
): readonly string[] => {
  const body = masters.body(state, operationId);
  return consumes.filter(
    (path) => !(LATE_FIELDS as readonly string[]).includes(path) || holds(body, path),
  );
};

/** A recorded request body, as the provider replays it. */
const sent = <T>(state: string, operationId: string): T =>
  masters.operation(state, operationId).body as T;

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch(), withInterceptors([stateBearer])),
      provideHeyApiClient(systemClient),
    ],
  });
  systemClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-system-goservice pact: the targets', () => {
  afterAll(() => {
    systemClient.setConfig({ baseUrl: '' });
    try {
      assertPactPart(
        join(dir, `${CONSUMER}-${PROVIDER}.json`),
        COMMITTED,
        OPERATIONS,
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('declares the provider this spec binds', () => {
    expect(TARGET_LIST.provider).toBe(PROVIDER);
  });

  it('show-node-slots: the nodes menu reads the targets’ slots', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: 'a connected target with leases',
      operationId: TARGET_LIST.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-node-slots' },
      consumes: TARGET_LIST.consumes,
    }).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => TARGET_LIST.fetch({}));
      expect(error).toBeUndefined();
      const targets = (data ?? []).map(targetOf);
      expect(targets.length).toBe(1);
      expect(targets[0].id).toBe('00000000-0000-4000-8000-000000000001');
      expect(targets[0].slotsTotal).toBeGreaterThan(0);
      expect(Object.keys(targets[0].used ?? {}).sort()).toEqual(['desk', 'workspace']);
    }));

  it('show-nodes-usage: the nodes menu reads every node’s live use', () =>
    given(
      REPORTING_USAGE,
      'getTargetsUsage',
      'show-nodes-usage',
      TARGETS_USAGE.consumes,
    ).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => TARGETS_USAGE.fetch({}));
      expect(error).toBeUndefined();
      const [node] = data?.targets ?? [];
      expect(data?.targets).toHaveLength(1);
      expect(node.name).toBe('lab');
      expect(node.online).toBe(true);
      expect(node.cpu?.busyPercent).toBe(42.5);
      expect(node.cpu?.cores).toBe(16);
      expect(node.releaseMemory?.total).toBe(8000);
      expect(node.leases?.running).toBe(1);
      expect(data?.unplacedQueued).toBe(1);
    }));

  it('declares the Targets page’s operations on the same provider', () => {
    for (const operation of [
      RELEASE_CAPACITY,
      TARGET_ROWS,
      TARGET_CREATE,
      TARGET_INSTALL_SCRIPT,
      TARGET_PATCH,
      TARGET_DELETE,
      TARGET_TOKEN_ROTATE,
      TARGET_GREENLIGHT,
      TARGET_HEALTH,
      TARGET_HEALTH_CHECK,
      TARGET_LOGIN_CHECK,
      TARGET_SIGN_IN_START,
      TARGET_SIGN_IN_READ,
      TARGET_SIGN_IN_CODE,
      TARGET_SIGN_IN_CANCEL,
      TARGET_SLOTS_RECALCULATE,
    ]) {
      expect(operation.provider).toBe(PROVIDER);
    }
  });

  it('show-targets: the Targets page lists the targets, each as its card shows it', () =>
    given(
      CONNECTED_WITH_LEASES,
      'listTargets',
      'show-targets',
      rowsBoundIn(CONNECTED_WITH_LEASES),
    ).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => TARGET_ROWS.fetch({}));
      expect(error).toBeUndefined();
      const [target] = data ?? [];
      expect(data).toHaveLength(1);
      expect(target.name).toBe('lab');
      expect(target.connected).toBe(true);
      expect(target.hostname).toBe('node-1');
      expect(target.login?.claude).toBe('PRESENT');
      expect(target.maximums?.workspace).toBeNull();
      expect(target.gitMirror).toBe(false);
    }));

  it('show-release-queue: the Targets page counts the RELEASE leases queued for release memory', () => {
    signInAs(masters, RUNNING_RELEASE_LEASE, 'getTargetCapacity');
    return given(
      RUNNING_RELEASE_LEASE,
      'getTargetCapacity',
      'show-release-queue',
      RELEASE_CAPACITY.consumes,
    ).executeTest(async (server) => {
      const query = masters.operation(RUNNING_RELEASE_LEASE, 'getTargetCapacity').query;
      expect(query).toEqual({ slotType: 'RELEASE' });
      try {
        const { data, error } = await at(server.url, () =>
          RELEASE_CAPACITY.fetch({ query: { slotType: 'RELEASE' } }),
        );
        expect(error).toBeUndefined();
        expect(data?.queued).toBe(0);
      } finally {
        // The calls after it carry no bearer, as their states hand out none.
        signInAs(masters, CONNECTED_WITH_LEASES, 'listTargets');
      }
    });
  });

  it('show-targets: a declared target that is not connected', () =>
    given(DECLARED, 'listTargets', 'show-targets', rowsBoundIn(DECLARED)).executeTest(
      async (server) => {
        const { data, error } = await at(server.url, () => TARGET_ROWS.fetch({}));
        expect(error).toBeUndefined();
        const [target] = data ?? [];
        expect(data).toHaveLength(1);
        expect(target.connected).toBe(false);
        expect(target.connectedSince).toBeNull();
        expect(target.hostname).toBe('lab-host');
      },
    ));

  it.skipIf(!isRecorded(WITH_MAINTENANCE_SCHEDULE, 'listTargets', masters))(
    'show-targets: a target in maintenance, its window and why (qits-3705)',
    () =>
      given(
        WITH_MAINTENANCE_SCHEDULE,
        'listTargets',
        'show-targets',
        rowsBoundIn(WITH_MAINTENANCE_SCHEDULE),
      ).executeTest(async (server) => {
        const { data, error } = await at(server.url, () => TARGET_ROWS.fetch({}));
        expect(error).toBeUndefined();
        const [target] = data ?? [];
        expect(data).toHaveLength(1);
        expect(target.maintenance?.active).toBe(true);
        expect(target.maintenance?.kind).toBe('AD_HOC');
        expect(target.maintenance?.reason).toBe('kernel upgrade');
        expect(target.maintenance?.startedBy).toBe('an-operator');
        expect(target.maintenance?.leases).toBe('DRAIN');
        expect(target.maintenanceWindow?.active).toBe(true);
      }),
  );

  it.skipIf(!isRecorded(NO_TARGET, 'listTargets', masters))(
    'show-targets: with no target declared the page lists none',
    () =>
      given(NO_TARGET, 'listTargets', 'show-targets', rowsBoundIn(NO_TARGET)).executeTest(
        async (server) => {
          const { data, error } = await at(server.url, () => TARGET_ROWS.fetch({}));
          expect(error).toBeUndefined();
          expect(data).toEqual([]);
        },
      ),
  );

  it('declare-target: a declared target answers its one-time install line', () =>
    given(NO_TARGET, 'createTarget', 'declare-target', TARGET_CREATE.consumes).executeTest(
      async (server) => {
        const body = sent<Parameters<typeof TARGET_CREATE.fetch>[0]['body']>(
          NO_TARGET,
          'createTarget',
        );
        const { data, error } = await at(server.url, () => TARGET_CREATE.fetch({ body }));
        expect(error).toBeUndefined();
        expect(data?.installLine).toMatch(ONBOARDING_INSTALL_LINE);
      },
    ));

  it('show-target-install-script: the install script, as text', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: NO_TARGET,
      operationId: 'getTargetInstallScript',
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-target-install-script' },
      consumes: TARGET_INSTALL_SCRIPT.consumes,
      response: { contentType: 'text/plain' },
    }).executeTest(async (server) => {
      const { response, error } = await at(server.url, () => TARGET_INSTALL_SCRIPT.fetch({}));
      expect(error).toBeUndefined();
      expect(response?.status).toBe(200);
    }));

  it('edit-target: Save sends what changed', () =>
    given(DECLARED, 'patchTarget', 'edit-target', STATUS_ONLY).executeTest(async (server) => {
      const id = param(DECLARED, 'patchTarget', 'targetId');
      const body = sent<Parameters<typeof TARGET_PATCH.fetch>[0]['body']>(DECLARED, 'patchTarget');
      const { response, error } = await at(server.url, () =>
        TARGET_PATCH.fetch({ path: { id }, body }),
      );
      expect(error).toBeUndefined();
      expect(response?.status).toBe(200);
    }));

  for (const [state, on] of [
    [WITHOUT_MIRROR, true],
    [KEEPING_MIRROR, false],
  ] as const) {
    it.skipIf(!isRecorded(state, 'patchTarget', masters))(
      `edit-target: Save turns the git mirror ${on ? 'on' : 'off'} (qits-3019)`,
      () =>
        given(state, 'patchTarget', 'edit-target', STATUS_ONLY).executeTest(async (server) => {
          const id = param(state, 'patchTarget', 'targetId');
          const body = sent<Parameters<typeof TARGET_PATCH.fetch>[0]['body']>(state, 'patchTarget');
          expect(body).toEqual({ gitMirror: on });
          const { response, error } = await at(server.url, () =>
            TARGET_PATCH.fetch({ path: { id }, body }),
          );
          expect(error).toBeUndefined();
          expect(response?.status).toBe(200);
        }),
    );
  }

  for (const [state, on] of [
    [WITHOUT_MIRROR, false],
    [KEEPING_MIRROR, true],
  ] as const) {
    it.skipIf(!isRecorded(state, 'resetTargetNodeMirror', masters))(
      `reset-target-mirror: Reset cache resets the git mirror cache, the mirror ${on ? 'on' : 'off'} (qits-3248)`,
      () =>
        given(state, 'resetTargetNodeMirror', 'reset-target-mirror', STATUS_ONLY).executeTest(
          async (server) => {
            const id = param(state, 'resetTargetNodeMirror', 'targetId');
            const body = sent<Parameters<typeof TARGET_MIRROR_RESET.fetch>[0]['body']>(
              state,
              'resetTargetNodeMirror',
            );
            expect(body).toEqual({ mirror: 'git' });
            const { response, error } = await at(server.url, () =>
              TARGET_MIRROR_RESET.fetch({ path: { id }, body }),
            );
            expect(error).toBeUndefined();
            expect(response?.status).toBe(202);
          },
        ),
    );
  }

  /*
   * The artifacts mirror (qits-3004), recorded in "a target without an artifacts mirror" and "a
   * target keeping an artifacts mirror" from qits-system-goservice's qits-3004 release on.
   */
  for (const [state, on] of [
    [WITHOUT_ARTIFACTS_MIRROR, true],
    [KEEPING_ARTIFACTS_MIRROR, false],
  ] as const) {
    it(`edit-target: Save turns the artifacts mirror ${on ? 'on' : 'off'} (qits-3004)`, () =>
      given(state, 'patchTarget', 'edit-target', STATUS_ONLY).executeTest(async (server) => {
        const id = param(state, 'patchTarget', 'targetId');
        const body = sent<Parameters<typeof TARGET_PATCH.fetch>[0]['body']>(state, 'patchTarget');
        expect(body).toEqual({ artifactsMirror: on });
        const { response, error } = await at(server.url, () =>
          TARGET_PATCH.fetch({ path: { id }, body }),
        );
        expect(error).toBeUndefined();
        expect(response?.status).toBe(200);
      }));

    it(`reset-target-artifacts: Reset artifacts cache resets it, the mirror ${on ? 'off' : 'on'} (qits-3004)`, () =>
      given(state, 'resetTargetNodeMirror', 'reset-target-artifacts', STATUS_ONLY).executeTest(
        async (server) => {
          const id = param(state, 'resetTargetNodeMirror', 'targetId');
          const body = sent<Parameters<typeof TARGET_MIRROR_RESET.fetch>[0]['body']>(
            state,
            'resetTargetNodeMirror',
          );
          expect(body).toEqual({ mirror: 'artifacts' });
          const { response, error } = await at(server.url, () =>
            TARGET_MIRROR_RESET.fetch({ path: { id }, body }),
          );
          expect(error).toBeUndefined();
          expect(response?.status).toBe(202);
        },
      ));
  }

  /*
   * The image mirror (qits-3005), recorded in "a target without an image mirror" and "a target
   * keeping an image mirror" from qits-system-goservice's qits-3005 release on.
   */
  for (const [state, on] of [
    [WITHOUT_IMAGE_MIRROR, true],
    [KEEPING_IMAGE_MIRROR, false],
  ] as const) {
    it(`edit-target: Save turns the image mirror ${on ? 'on' : 'off'} (qits-3005)`, () =>
      given(state, 'patchTarget', 'edit-target', STATUS_ONLY).executeTest(async (server) => {
        const id = param(state, 'patchTarget', 'targetId');
        const body = sent<Parameters<typeof TARGET_PATCH.fetch>[0]['body']>(state, 'patchTarget');
        expect(body).toEqual({ imageMirror: on });
        const { response, error } = await at(server.url, () =>
          TARGET_PATCH.fetch({ path: { id }, body }),
        );
        expect(error).toBeUndefined();
        expect(response?.status).toBe(200);
      }));

    it(`reset-target-images: Reset image cache resets it, the mirror ${on ? 'off' : 'on'} (qits-3005)`, () =>
      given(state, 'resetTargetNodeMirror', 'reset-target-images', STATUS_ONLY).executeTest(
        async (server) => {
          const id = param(state, 'resetTargetNodeMirror', 'targetId');
          const body = sent<Parameters<typeof TARGET_MIRROR_RESET.fetch>[0]['body']>(
            state,
            'resetTargetNodeMirror',
          );
          expect(body).toEqual({ mirror: 'images' });
          const { response, error } = await at(server.url, () =>
            TARGET_MIRROR_RESET.fetch({ path: { id }, body }),
          );
          expect(error).toBeUndefined();
          expect(response?.status).toBe(202);
        },
      ));
  }

  it.skipIf(!isRecorded(SIZED_BY_MEMORY, 'patchTarget', masters))(
    'edit-target: Save sets a slots ceiling (qits-2940)',
    () =>
      given(SIZED_BY_MEMORY, 'patchTarget', 'edit-target', STATUS_ONLY).executeTest(
        async (server) => {
          const id = param(SIZED_BY_MEMORY, 'patchTarget', 'targetId');
          const body = sent<Parameters<typeof TARGET_PATCH.fetch>[0]['body']>(
            SIZED_BY_MEMORY,
            'patchTarget',
          );
          expect(body).toEqual({ slots: 2 });
          const { response, error } = await at(server.url, () =>
            TARGET_PATCH.fetch({ path: { id }, body }),
          );
          expect(error).toBeUndefined();
          expect(response?.status).toBe(200);
        },
      ),
  );

  it.skipIf(!isRecorded(SLOTS_SETTING, 'patchTarget', masters))(
    'edit-target: Save clears the slots ceiling with an explicit null (qits-2940)',
    () =>
      given(SLOTS_SETTING, 'patchTarget', 'edit-target', STATUS_ONLY).executeTest(
        async (server) => {
          const id = param(SLOTS_SETTING, 'patchTarget', 'targetId');
          const body = sent<Parameters<typeof TARGET_PATCH.fetch>[0]['body']>(
            SLOTS_SETTING,
            'patchTarget',
          );
          // The OpenAPI document types `slots` an integer; the recording sends null.
          expect(body).toEqual({ slots: null });
          const { response, error } = await at(server.url, () =>
            TARGET_PATCH.fetch({ path: { id }, body }),
          );
          expect(error).toBeUndefined();
          expect(response?.status).toBe(200);
        },
      ),
  );

  it.skipIf(!isRecorded(SIZED_BY_MEMORY, 'recalculateTargetSlots', masters))(
    'recalculate-target-slots: the target answers its total, by memory (qits-2940)',
    () =>
      given(
        SIZED_BY_MEMORY,
        'recalculateTargetSlots',
        'recalculate-target-slots',
        rowBoundIn(SIZED_BY_MEMORY, 'recalculateTargetSlots', TARGET_SLOTS_RECALCULATE.consumes),
      ).executeTest(async (server) => {
        const id = param(SIZED_BY_MEMORY, 'recalculateTargetSlots', 'targetId');
        const { data, error } = await at(server.url, () =>
          TARGET_SLOTS_RECALCULATE.fetch({ path: { id } }),
        );
        expect(error).toBeUndefined();
        expect(data?.name).toBe('lab');
        expect(data?.slotsTotal).toBe(5);
        expect(data?.slots).toEqual({ setting: null, byMemory: 5, reported: 6, source: 'MEMORY' });
      }),
  );

  it('show-targets: a target with its own node memory reserve, marked as its own', () =>
    given(OWN_RESERVE, 'listTargets', 'show-targets', rowsBoundIn(OWN_RESERVE)).executeTest(
      async (server) => {
        const { data, error } = await at(server.url, () => TARGET_ROWS.fetch({}));
        expect(error).toBeUndefined();
        const [target] = data ?? [];
        expect(data).toHaveLength(1);
        expect(target.memory?.nodeMemoryReserveBytes).toBe(9 * 1024 ** 3);
        expect(target.memory?.nodeMemoryReserveSource).toBe('TARGET');
      },
    ));

  it('edit-target: Save sets a node memory reserve', () =>
    given(CONNECTED, 'patchTarget', 'edit-target', STATUS_ONLY).executeTest(async (server) => {
      const id = param(CONNECTED, 'patchTarget', 'targetId');
      const body = sent<Parameters<typeof TARGET_PATCH.fetch>[0]['body']>(CONNECTED, 'patchTarget');
      expect(body).toEqual({ nodeMemoryReserve: '9g' });
      const { response, error } = await at(server.url, () =>
        TARGET_PATCH.fetch({ path: { id }, body }),
      );
      expect(error).toBeUndefined();
      expect(response?.status).toBe(200);
    }));

  it('edit-target: Use global default clears the target’s own reserve with an explicit null', () =>
    given(OWN_RESERVE, 'patchTarget', 'edit-target', STATUS_ONLY).executeTest(async (server) => {
      const id = param(OWN_RESERVE, 'patchTarget', 'targetId');
      const body = sent<Parameters<typeof TARGET_PATCH.fetch>[0]['body']>(
        OWN_RESERVE,
        'patchTarget',
      );
      expect(body).toEqual({ nodeMemoryReserve: null });
      const { response, error } = await at(server.url, () =>
        TARGET_PATCH.fetch({ path: { id }, body }),
      );
      expect(error).toBeUndefined();
      expect(response?.status).toBe(200);
    }));

  it('show-targets: a quarantined target, with its reason and since when', () =>
    given(QUARANTINED, 'listTargets', 'show-targets', rowsBoundIn(QUARANTINED)).executeTest(
      async (server) => {
        const { data, error } = await at(server.url, () => TARGET_ROWS.fetch({}));
        expect(error).toBeUndefined();
        const [target] = data ?? [];
        expect(data).toHaveLength(1);
        expect(target.quarantined).toBe(true);
        expect(target.quarantineReason).toBeTruthy();
        expect(target.quarantinedAt).toBeTruthy();
      },
    ));

  it('greenlight-target: Greenlight lifts the quarantine', () =>
    given(QUARANTINED, 'greenlightTarget', 'greenlight-target', STATUS_ONLY).executeTest(
      async (server) => {
        const id = param(QUARANTINED, 'greenlightTarget', 'targetId');
        const { response, error } = await at(server.url, () =>
          TARGET_GREENLIGHT.fetch({ path: { id } }),
        );
        expect(error).toBeUndefined();
        expect(response?.status).toBe(200);
      },
    ));

  it('delete-target: the second press deletes the target', () =>
    given(DECLARED, 'deleteTarget', 'delete-target', STATUS_ONLY).executeTest(async (server) => {
      const id = param(DECLARED, 'deleteTarget', 'targetId');
      const { response, error } = await at(server.url, () => TARGET_DELETE.fetch({ path: { id } }));
      expect(error).toBeUndefined();
      expect(response?.status).toBe(204);
    }));

  it('rotate-target-token: a rotation answers a new install line', () =>
    given(
      REGISTERED_RUNNER,
      'rotateTargetRegistrationToken',
      'rotate-target-token',
      TARGET_TOKEN_ROTATE.consumes,
    ).executeTest(async (server) => {
      const id = param(REGISTERED_RUNNER, 'rotateTargetRegistrationToken', 'runnerId');
      const body = sent<{ slots?: number }>(REGISTERED_RUNNER, 'rotateTargetRegistrationToken');
      const { data, error } = await at(server.url, () =>
        TARGET_TOKEN_ROTATE.fetch({ path: { id }, body }),
      );
      expect(error).toBeUndefined();
      expect(data?.installLine).toMatch(ONBOARDING_INSTALL_LINE);
    }));

  it('show-target-health: the last settled health check, each check with its verdict', () =>
    given(DECLARED, 'getTargetHealth', 'show-target-health', TARGET_HEALTH.consumes).executeTest(
      async (server) => {
        const id = param(DECLARED, 'getTargetHealth', 'targetId');
        const { data, error } = await at(server.url, () => TARGET_HEALTH.fetch({ path: { id } }));
        expect(error).toBeUndefined();
        const health = targetHealthOf(data);
        expect(health?.ok).toBe(true);
        // The mock answers each check with the recording's first by type: three, passed.
        expect(health?.checks).toHaveLength(3);
        expect(health?.checks.every((check) => check.ok)).toBe(true);
      },
    ));

  it('request-target-health-check: a disconnected target refuses, TARGET_UNAVAILABLE', () =>
    given(
      DECLARED,
      'requestTargetHealthCheck',
      'request-target-health-check',
      TARGET_REFUSAL,
    ).executeTest(async (server) => {
      const id = param(DECLARED, 'requestTargetHealthCheck', 'targetId');
      const { error, response } = await at(server.url, () =>
        TARGET_HEALTH_CHECK.fetch({ path: { id } }),
      );
      expect(response?.status).toBe(409);
      expect((error as { code?: string } | undefined)?.code).toBe('TARGET_UNAVAILABLE');
    }));

  it('request-target-login-check: a disconnected target refuses, TARGET_UNAVAILABLE', () =>
    given(
      DECLARED,
      'requestTargetLoginCheck',
      'request-target-login-check',
      TARGET_REFUSAL,
    ).executeTest(async (server) => {
      const id = param(DECLARED, 'requestTargetLoginCheck', 'targetId');
      const { error, response } = await at(server.url, () =>
        TARGET_LOGIN_CHECK.fetch({ path: { id } }),
      );
      expect(response?.status).toBe(409);
      expect((error as { code?: string } | undefined)?.code).toBe('TARGET_UNAVAILABLE');
    }));

  it.skipIf(!isRecorded(CONNECTED, 'requestTargetHealthCheck', masters))(
    'request-target-health-check: a connected target takes it',
    () =>
      given(
        CONNECTED,
        'requestTargetHealthCheck',
        'request-target-health-check',
        STATUS_ONLY,
      ).executeTest(async (server) => {
        const id = param(CONNECTED, 'requestTargetHealthCheck', 'targetId');
        const { error, response } = await at(server.url, () =>
          TARGET_HEALTH_CHECK.fetch({ path: { id } }),
        );
        expect(error).toBeUndefined();
        expect(response?.status).toBe(202);
      }),
  );

  it.skipIf(!isRecorded(CONNECTED, 'requestTargetLoginCheck', masters))(
    'request-target-login-check: a connected target takes it',
    () =>
      given(
        CONNECTED,
        'requestTargetLoginCheck',
        'request-target-login-check',
        STATUS_ONLY,
      ).executeTest(async (server) => {
        const id = param(CONNECTED, 'requestTargetLoginCheck', 'targetId');
        const { error, response } = await at(server.url, () =>
          TARGET_LOGIN_CHECK.fetch({ path: { id } }),
        );
        expect(error).toBeUndefined();
        expect(response?.status).toBe(202);
      }),
  );

  it('start-target-sign-in: a sign-in starts, STARTING', () =>
    given(
      CONNECTED,
      'startTargetSignIn',
      'start-target-sign-in',
      TARGET_SIGN_IN_START.consumes,
    ).executeTest(async (server) => {
      const id = param(CONNECTED, 'startTargetSignIn', 'targetId');
      const body = sent<{ harness: string }>(CONNECTED, 'startTargetSignIn');
      const { data, error } = await at(server.url, () =>
        TARGET_SIGN_IN_START.fetch({ path: { id }, body }),
      );
      expect(error).toBeUndefined();
      expect(data?.state).toBe('STARTING');
      expect(data?.harness).toBe('claude');
      expect(data?.signInId).toBeTruthy();
    }));

  it('follow-target-sign-in: a running sign-in reads as awaiting its code, with its link', () =>
    given(
      AWAITING_CODE,
      'getTargetSignIn',
      'follow-target-sign-in',
      TARGET_SIGN_IN_READ.consumes,
    ).executeTest(async (server) => {
      const id = param(AWAITING_CODE, 'getTargetSignIn', 'targetId');
      const signInId = param(AWAITING_CODE, 'getTargetSignIn', 'signInId');
      const { data, error } = await at(server.url, () =>
        TARGET_SIGN_IN_READ.fetch({ path: { id, signInId } }),
      );
      expect(error).toBeUndefined();
      expect(data?.state).toBe('AWAITING_CODE');
      expect(data?.url).toMatch(/^https:/);
      expect(isTerminal(data?.state)).toBe(false);
    }));

  it('submit-target-sign-in-code: the code is handed over', () =>
    given(
      AWAITING_CODE,
      'submitTargetSignInCode',
      'submit-target-sign-in-code',
      TARGET_SIGN_IN_CODE.consumes,
    ).executeTest(async (server) => {
      const id = param(AWAITING_CODE, 'submitTargetSignInCode', 'targetId');
      const signInId = param(AWAITING_CODE, 'submitTargetSignInCode', 'signInId');
      const body = sent<{ code: string }>(AWAITING_CODE, 'submitTargetSignInCode');
      const { data, error } = await at(server.url, () =>
        TARGET_SIGN_IN_CODE.fetch({ path: { id, signInId }, body }),
      );
      expect(error).toBeUndefined();
      expect(data?.state).toBe('AWAITING_CODE');
    }));

  it('cancel-target-sign-in: Cancel ends the sign-in, CANCELLED', () =>
    given(
      AWAITING_CODE,
      'cancelTargetSignIn',
      'cancel-target-sign-in',
      TARGET_SIGN_IN_CANCEL.consumes,
    ).executeTest(async (server) => {
      const id = param(AWAITING_CODE, 'cancelTargetSignIn', 'targetId');
      const signInId = param(AWAITING_CODE, 'cancelTargetSignIn', 'signInId');
      const { data, error } = await at(server.url, () =>
        TARGET_SIGN_IN_CANCEL.fetch({ path: { id, signInId } }),
      );
      expect(error).toBeUndefined();
      expect(data?.state).toBe('CANCELLED');
      expect(isTerminal(data?.state)).toBe(true);
    }));
});
