import { mergedDoors } from '../../../testing/merged-doors';
import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { addGoldenInteraction } from '@qits/angular/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import {
  heldBy,
  isRecorded,
  releaseGoldenMasters,
  singleQueryValue,
} from '../../../testing/golden-masters';
import { assertPactPart } from '../../../testing/pact-part';
import { RELEASE_REQUEST_PLACES } from './release-places.operations';

const masters = mergedDoors(releaseGoldenMasters);

/**
 * The places' part of `pacts/qits-landing-app_qits-release-service.json` (qits-5566,
 * `assertPactPart`): the open lists of requests read them. It skips itself until the pinned
 * `@qits/release-golden-masters` records the door with its `query`: the first recording
 * (2026.1227.223441) holds it in the `path`, which no pact can be made of.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const STATE = 'a project with steps running, next and waiting';
const { operationId, consumes } = RELEASE_REQUEST_PLACES;
/** The ids the recording asks for, or undefined where it holds none. */
const requests = isRecorded(STATE, operationId, masters)
  ? masters.operation(STATE, operationId).query['requests']
  : undefined;

it('binds the provider the operation declares', () => {
  expect(RELEASE_REQUEST_PLACES.provider).toBe(PROVIDER);
});

describe.skipIf(!requests)(
  'qits-landing-app → qits-release-service pact: the places of requests',
  () => {
    let dir: string;
    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), 'qits-landing-places-pact-'));
    });
    afterAll(() => {
      releaseClient.setConfig({ baseUrl: '' });
      try {
        assertPactPart(
          join(dir, `${CONSUMER}-${PROVIDER}.json`),
          resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`),
          [operationId],
          'QITS_GOLDEN_UPDATE',
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('show-project-release-requests: the places of three requests', () => {
      const recorded = masters.operation(STATE, operationId);
      return addGoldenInteraction(
        new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' }),
        masters,
        {
          provider: PROVIDER,
          state: STATE,
          operationId,
          trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-project-release-requests' },
          consumes: heldBy(masters, STATE, operationId, consumes),
        },
      ).executeTest(async (server) => {
        TestBed.configureTestingModule({
          providers: [
            { provide: PLATFORM_ID, useValue: 'server' },
            provideHttpClient(withFetch()),
            provideHeyApiClient(releaseClient),
          ],
        });
        releaseClient.setConfig({ baseUrl: server.url });
        const { data, error } = await TestBed.runInInjectionContext(() =>
          RELEASE_REQUEST_PLACES.fetch({
            query: {
              project: [recorded.params['projectId']],
              requests: singleQueryValue(requests),
            },
          }),
        );
        expect(error).toBeUndefined();
        expect(data?.requests?.map(({ queue }) => queue?.group)).toContain('NEXT');
      });
    });
  },
);
