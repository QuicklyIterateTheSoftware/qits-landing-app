import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { addGoldenInteraction, type GoldenMasters } from '@qits/angular/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import { heldBy, releaseGoldenMasters } from '../../../testing/golden-masters';
import { assertPactPart } from '../../../testing/pact-part';
import { BUSY_PREPARER, IDLE_PREPARER } from '../../../testing/preparer-states';
import { RELEASE_PREPARERS } from './preparers.operations';

/**
 * The preparers' part of `pacts/qits-landing-app_qits-release-service.json` (qits-4253,
 * `assertPactPart`): a target's card reads them (`show-target-preparer`) busy and idle. The idle
 * state also holds a preparer whose target is gone, whose name, limit and last step are null. The
 * 503 is no recorded state, so no interaction holds it.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

/** The lease the pact shows for a preparer whose target is gone. */
const GONE_LEASE = '00000000-0000-4000-8000-000000000043';

/**
 * The recordings, with that lease as the pact has it: the recorded one is a placeholder numbered by
 * its place in the answer, which moved when the answer lost its `targetId`s (qits-4928).
 */
const masters: GoldenMasters = {
  operation: (state, operationId) => releaseGoldenMasters.operation(state, operationId),
  body(state, operationId) {
    const answer = releaseGoldenMasters.body(state, operationId);
    for (const preparer of answer.preparers) {
      if (preparer.targetName === null) preparer.leaseId = GONE_LEASE;
    }
    return answer;
  },
  text: (state, operationId) => releaseGoldenMasters.text(state, operationId),
};

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-preparers-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

const given = (state: string) =>
  addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: RELEASE_PREPARERS.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-target-preparer' },
    consumes: heldBy(masters, state, RELEASE_PREPARERS.operationId, RELEASE_PREPARERS.consumes),
  });

/** Reads the preparers with the client pointed at the mock server at `url`. */
function read(url: string) {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(releaseClient),
    ],
  });
  releaseClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(() => RELEASE_PREPARERS.fetch({}));
}

describe('qits-landing-app → qits-release-service pact: the preparers', () => {
  afterAll(() => {
    releaseClient.setConfig({ baseUrl: '' });
    try {
      assertPactPart(
        join(dir, `${CONSUMER}-${PROVIDER}.json`),
        COMMITTED,
        [RELEASE_PREPARERS.operationId],
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('declares the provider this spec binds', () => {
    expect(RELEASE_PREPARERS.provider).toBe(PROVIDER);
  });

  it('show-target-preparer: a preparer with a step running and one waiting for memory', () =>
    given(BUSY_PREPARER).executeTest(async (server) => {
      const { data, error } = await read(server.url);
      expect(error).toBeUndefined();
      const [busy] = data?.preparers ?? [];
      expect(busy.commands?.map((command) => command.state)).toEqual(['RUNNING', 'WAITING']);
      expect(busy.memoryHeldMb).toBe(1000);
    }));

  it('show-target-preparer: an idle preparer, told by its last step', () =>
    given(IDLE_PREPARER).executeTest(async (server) => {
      const { data, error } = await read(server.url);
      expect(error).toBeUndefined();
      const [idle, gone] = data?.preparers ?? [];
      expect(idle.targetName).toBeTruthy();
      expect(idle.commands).toEqual([]);
      expect(idle.lastCommand?.state).toBe('SUCCEEDED');
      expect(gone.targetName).toBeNull();
      expect(gone.lastCommand).toBeNull();
    }));
});
