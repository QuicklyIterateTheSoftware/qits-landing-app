import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import { addGoldenInteraction } from '@qits/angular/testing';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import {
  JAVA_REQUEST_ID,
  MIRROR_ID,
  PROJECT_ID,
  releaseGoldenMasters as masters,
  REPO_ID,
  SHADOW_RUN_EMPTY,
  SHADOW_RUN_GREEN,
} from '../../../testing/golden-masters';
import type { InteractionSlug } from '../../interactions';
import type { MirrorRequest, ShadowPair } from './shadow-release.consumes';
import { lastRelease } from './last-release';
import { foldSteps, mirrorVerdict, pairOf, shadowChip, volumeLine } from './shadow-release';
import {
  MIRROR_REQUEST,
  MIRROR_STEP_LOG,
  PROJECT_RELEASES,
  SHADOW_PAIRS,
  SHADOW_SUMMARY,
} from './shadow-release.operations';

/**
 * qits-landing-app's pact with qits-release-service (epic qits-3367, feature qits-3380), in
 * `pacts/qits-landing-app_qits-release-service.json`: the shadow run's reads, every one.
 *
 * The answers are the service's golden masters (`@qits/release-golden-masters`, qits-3669). Every
 * state records the repository's pairs (`?repoId=`); the whole run's are recorded in states of
 * their own, `SHADOW_RUN_GREEN` and `SHADOW_RUN_EMPTY`.
 *
 * The panel on a release request (`show-shadow-release`) reads the repository's pairs and the
 * mirror request: no mirror, one the shadow run could not open (its `detail`), a volume still
 * commissioning, a build running, a build waiting for release memory, a red build, a blocked one
 * and a green one. A failed step's log (`show-shadow-release-step-log`) is its stored tail. The
 * lists (`show-shadow-release-chips`) read the repository's pairs, or the whole run's; the Shadow
 * run page (`show-shadow-run`) the whole run's pairs and the summary. The Components page
 * (`show-component-facts`, qits-3653) reads the project's requests, all states, for each
 * repository's last release and its release time.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS: readonly OwnedOperation[] = [
  'listShadowPairs',
  'getShadowSummary',
  'getReleaseRequestStepLog',
  { operationId: 'getReleaseRequest', interactions: ['show-shadow-release'] },
  { operationId: 'listProjectReleaseRequests', interactions: ['show-component-facts'] },
];

const NONE = 'no mirrored release request';
const UNMIRRORED = 'a release request the shadow run could not mirror';
const COMMISSIONING = 'a mirrored release request waiting for its volume';
const BUILDING = 'a mirrored release request building on release memory';
const MEMORY = 'a mirrored release request waiting for release memory';
const RED = 'a mirrored release request whose build failed';
const BLOCKED = 'a mirrored release request blocked by a step it cannot run';
const GREEN = 'a mirrored release request with a green build';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** The interaction `slug` in `state`, binding `consumes` of `operationId`'s answer. */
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

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(releaseClient),
    ],
  });
  releaseClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

/** What a state's mirror request and pair must show. */
type Check = (answer: MirrorRequest | undefined, pair: ShadowPair | undefined) => void;

const PAIRS_QUERY = { query: { repoId: REPO_ID } };
const MIRROR_PATH = { path: { repoId: REPO_ID, requestId: MIRROR_ID } };

/** The repository's pairs and the mirror request in `state`, as the panel reads them. */
async function panelIn(url: string) {
  const pairs = await at(url, () => SHADOW_PAIRS.fetch(PAIRS_QUERY));
  expect(pairs.error).toBeUndefined();
  return pairOf(pairs.data?.pairs, JAVA_REQUEST_ID);
}

describe('qits-landing-app → qits-release-service pact', () => {
  afterAll(() => {
    releaseClient.setConfig({ baseUrl: '' });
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
    for (const operation of [
      SHADOW_PAIRS,
      SHADOW_SUMMARY,
      MIRROR_REQUEST,
      MIRROR_STEP_LOG,
      PROJECT_RELEASES,
    ]) {
      expect(operation.provider).toBe(PROVIDER);
    }
  });

  it('show-shadow-release: a request the new service does not mirror', () =>
    given(NONE, 'listShadowPairs', 'show-shadow-release', SHADOW_PAIRS.consumes).executeTest(
      async (server) => {
        expect(await panelIn(server.url)).toBeUndefined();
      },
    ));

  it('show-shadow-release: a request the shadow run could not mirror says why', () =>
    given(UNMIRRORED, 'listShadowPairs', 'show-shadow-release', SHADOW_PAIRS.consumes).executeTest(
      async (server) => {
        const pair = await panelIn(server.url);
        expect(pair?.release.id).toBeNull();
        expect(shadowChip(pair).title).toContain('has no short slug yet');
      },
    ));

  const checks: readonly (readonly [string, Check])[] = [
    [
      COMMISSIONING,
      (answer, pair) => {
        expect(volumeLine(answer, [])?.badge.label).toBe('commissioning');
        expect(mirrorVerdict(pair, foldSteps(answer)).kind).toBe('PENDING');
      },
    ],
    [
      BUILDING,
      (answer) => {
        // Steps of different shapes are bound "one of each", so the mock answers one per shape.
        expect(foldSteps(answer).map((step) => step.state)).toEqual(
          expect.arrayContaining(['SUCCEEDED', 'RUNNING', 'QUEUED']),
        );
      },
    ],
    [
      MEMORY,
      (answer) => {
        // Its lease is queued for a target with room: LEASED, with no target and no start yet.
        const waiting = foldSteps(answer).at(-1);
        expect(waiting?.state).toBe('LEASED');
        expect(waiting?.memoryMb).toBe(4096);
        expect(waiting?.targetId).toBeNull();
        expect(waiting?.startedAt).toBeNull();
      },
    ],
    [
      RED,
      (answer, pair) => {
        expect(mirrorVerdict(pair, foldSteps(answer)).kind).toBe('RED');
      },
    ],
    [
      BLOCKED,
      (answer, pair) => {
        expect(mirrorVerdict(pair, foldSteps(answer)).kind).toBe('BLOCKED');
      },
    ],
    [
      GREEN,
      (answer, pair) => {
        expect(mirrorVerdict(pair, foldSteps(answer)).kind).toBe('GREEN');
        expect(pair?.same).toBe(true);
      },
    ],
  ];
  for (const [state, check] of checks) {
    it(`show-shadow-release: the pair in "${state}"`, () =>
      given(state, 'listShadowPairs', 'show-shadow-release', SHADOW_PAIRS.consumes).executeTest(
        async (server) => {
          const pair = await panelIn(server.url);
          expect(pair?.release.id).toBe(MIRROR_ID);
        },
      ));

    it(`show-shadow-release: the mirror request in "${state}"`, () =>
      given(state, 'getReleaseRequest', 'show-shadow-release', MIRROR_REQUEST.consumes).executeTest(
        async (server) => {
          const { data, error } = await at(server.url, () => MIRROR_REQUEST.fetch(MIRROR_PATH));
          expect(error).toBeUndefined();
          expect(data?.request?.qualifiedId).toBe('csa-rr-1');
          check(data, pairOf(masters.body(state, 'listShadowPairs').pairs, JAVA_REQUEST_ID));
        },
      ));
  }

  it('show-shadow-release-step-log: a failed step’s stored tail', () =>
    given(
      RED,
      'getReleaseRequestStepLog',
      'show-shadow-release-step-log',
      MIRROR_STEP_LOG.consumes,
    ).executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        MIRROR_STEP_LOG.fetch({ path: { ...MIRROR_PATH.path, stepRunId: 104 } }),
      );
      expect(error).toBeUndefined();
      expect(data?.source).toBe('STORED');
      expect(data?.text).toContain('Killed');
    }));

  it('show-shadow-release-chips: a repository’s list reads its pairs once', () =>
    given(GREEN, 'listShadowPairs', 'show-shadow-release-chips', SHADOW_PAIRS.consumes).executeTest(
      async (server) => {
        const pair = await panelIn(server.url);
        expect(shadowChip(pair).label).toBe('csa-rr-1: green');
      },
    ));

  it('show-project-shadow-release-chips: the project’s list reads the whole run once', () =>
    given(
      SHADOW_RUN_GREEN,
      'listShadowPairs',
      'show-project-shadow-release-chips',
      SHADOW_PAIRS.consumes,
    ).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => SHADOW_PAIRS.fetch({}));
      expect(error).toBeUndefined();
      expect(data?.pairs).toHaveLength(1);
    }));

  it('show-project-shadow-release-chips: a run with no mirror yet', () =>
    given(
      SHADOW_RUN_EMPTY,
      'listShadowPairs',
      'show-project-shadow-release-chips',
      SHADOW_PAIRS.consumes,
    ).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => SHADOW_PAIRS.fetch({}));
      expect(error).toBeUndefined();
      expect(data?.pairs).toEqual([]);
    }));

  it('show-shadow-run: the Shadow run page reads the whole run’s pairs', () =>
    given(
      SHADOW_RUN_GREEN,
      'listShadowPairs',
      'show-shadow-run',
      SHADOW_PAIRS.consumes,
    ).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => SHADOW_PAIRS.fetch({}));
      expect(error).toBeUndefined();
      expect(data?.pairs[0].same).toBe(true);
    }));

  it('show-shadow-run: the Shadow run page reads the summary', () =>
    given(GREEN, 'getShadowSummary', 'show-shadow-run', SHADOW_SUMMARY.consumes).executeTest(
      async (server) => {
        const { data, error } = await at(server.url, () => SHADOW_SUMMARY.fetch({}));
        expect(error).toBeUndefined();
        expect(data?.sameVerdict).toBe(1);
        expect(data?.release.medianSecondsToVerdict).toBe(310);
      },
    ));

  it('show-component-facts: the project’s requests give a repository’s last release', () =>
    given(
      'a project with a finalized release request',
      'listProjectReleaseRequests',
      'show-component-facts',
      PROJECT_RELEASES.consumes,
    ).executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        PROJECT_RELEASES.fetch({ path: { projectId: PROJECT_ID }, query: { state: 'all' } }),
      );
      expect(error).toBeUndefined();
      // The mock answers each row with the recorded first one's types; the FINALIZED row's values
      // are checked against the recording in `last-release.spec.ts`.
      expect(data?.requests?.length).toBe(2);
      expect(lastRelease(data?.requests ?? [], 'no-such-repository')).toBeUndefined();
    }));
});
