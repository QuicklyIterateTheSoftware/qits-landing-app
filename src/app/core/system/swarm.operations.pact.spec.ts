import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction, assertPactPart } from '@qits/angular/testing';
import { client as systemClient } from '../../api/system/client.gen';
import { provideHeyApiClient } from '../../api/system/client/client.gen';
import { systemGoldenMasters as masters } from '../../../testing/golden-masters';
import { swarmServiceState } from './swarm-service-state';
import { SWARM_SERVICE_STATES } from './swarm.operations';

/**
 * The swarm services state part of qits-landing-app's pact with qits-system-goservice (qits-3653,
 * kept until qits-5346), in `pacts/qits-landing-app_qits-system-goservice.json`.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-system-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

/** The operation this spec owns in that file. */
const OPERATIONS = ['listSwarmServices'];

const SWARM = 'a single-node swarm';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-swarm-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(systemClient),
    ],
  });
  systemClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-system-goservice pact: swarm service states', () => {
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
    expect(SWARM_SERVICE_STATES.provider).toBe(PROVIDER);
  });

  it('show-component-facts: each service’s name and replicas, for a tile’s deployment state', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: SWARM,
      operationId: SWARM_SERVICE_STATES.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-component-facts' },
      consumes: SWARM_SERVICE_STATES.consumes,
    }).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => SWARM_SERVICE_STATES.fetch({}));
      expect(error).toBeUndefined();
      const services = data ?? [];
      expect(services.every((service) => !!service.name)).toBe(true);
      expect(services.map((service) => swarmServiceState(service.replicas).label)).toContain(
        'Running',
      );
    }));
});
