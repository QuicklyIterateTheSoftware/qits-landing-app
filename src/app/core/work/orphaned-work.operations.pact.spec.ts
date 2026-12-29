import { mergedDoors } from '../../../testing/merged-doors';
import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction } from '@qits/angular/testing';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { projectsGoldenMasters } from '../../../testing/golden-masters';
import { assertPactPart } from '../../../testing/pact-part';
import { ORPHANED_WORK } from './orphaned-work.operations';

const masters = mergedDoors(projectsGoldenMasters);

/**
 * `ORPHANED_WORK`'s part of qits-landing-app's pact with qits-projects-goservice (qits-5036): the
 * `listAllOrphanedWork` interaction, in the same file as the other operations' (see
 * `src/testing/pact-part.ts`). The test runs the operation's own `fetch`, as the Orphaned tab reads
 * it, against a pact mock server that answers with the golden master "a project with orphaned
 * work": a ticket of a removed agent, and one held by a name that is nobody's, whose holder was not
 * seen gone yet.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-projects-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS = ['listAllOrphanedWork'];
const STATE = 'a project with orphaned work';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-orphaned-work-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` against the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(projectsClient),
    ],
  });
  projectsClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-projects-goservice pact: the orphaned work operation', () => {
  afterAll(() => {
    projectsClient.setConfig({ baseUrl: '' });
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
    expect(ORPHANED_WORK.provider).toBe(PROVIDER);
  });

  it('show-orphaned-work: the Orphaned tab lists the work whose holder is gone', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: ORPHANED_WORK.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-orphaned-work' },
      consumes: ORPHANED_WORK.consumes,
    }).executeTest(async (server) => {
      const projectId = masters.operation(STATE, 'listAllOrphanedWork').params['projectId'];
      const { data, error } = await at(server.url, () =>
        ORPHANED_WORK.fetch({ query: { project: [projectId] } }),
      );
      expect(error).toBeUndefined();
      expect(data?.entities.length).toBeGreaterThan(0);
    }));
});
