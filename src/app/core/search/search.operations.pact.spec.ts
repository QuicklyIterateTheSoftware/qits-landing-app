import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { addGoldenInteraction, assertPactPart } from '@qits/angular/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as searchClient } from '../../api/search/client.gen';
import { provideHeyApiClient } from '../../api/search/client/client.gen';
import { searchGoldenMasters as masters, heldBy } from '../../../testing/golden-masters';
import { signInAs, stateBearer } from '../../../testing/state-bearer';
import type { InteractionSlug } from '../../interactions';
import { SEARCH_ENTITIES } from './search.operations';

/**
 * qits-landing-app's pact with `qits-search-goservice` (qits-6187, `search.operations.ts`), the
 * whole of `pacts/qits-landing-app_qits-search-goservice.json`.
 *
 * - "indexed platform entities exist": `searchEntities` (`?q=qits`, 6 ranked multi-kind hits).
 * - "indexed platform entities exist, matched by alias": `searchEntities` (`?q=qlana`, alias hit).
 * - "indexed platform entities exist, filtered by kind": `searchEntities` (`?q=@desk&kind=AGENT&limit=5`,
 *   Desk agent hit).
 * - "no indexed entities match the query": `searchEntities` (`?q=nonexistent-xyz`, empty items).
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-search-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS = [SEARCH_ENTITIES.operationId];

const INDEXED = 'indexed platform entities exist';
const ALIAS = 'indexed platform entities exist, matched by alias';
const FILTERED_DESK = 'indexed platform entities exist, filtered by kind';
const NO_MATCH = 'no indexed entities match the query';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-search-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** The interaction for `op` in `state`, triggered by `slug`, binding `consumes` of its answer. */
const given = (
  op: { provider: string; operationId: string; consumes: readonly string[] },
  state: string,
  slug: InteractionSlug,
  consumes: readonly string[] = op.consumes,
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  signInAs(masters, state, op.operationId);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes,
  });
};

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch(), withInterceptors([stateBearer])),
      provideHeyApiClient(searchClient),
    ],
  });
  searchClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-search-goservice pact: logical-ID entity search', () => {
  afterAll(() => {
    searchClient.setConfig({ baseUrl: '' });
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
    expect(SEARCH_ENTITIES.provider).toBe(PROVIDER);
  });

  it('search-entities: returns ranked multi-kind hits for a substring logical-ID query', () =>
    given(SEARCH_ENTITIES, INDEXED, 'search-entities').executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        SEARCH_ENTITIES.fetch({ query: { q: 'qits' } }),
      );
      expect(error).toBeUndefined();
      expect(data?.items.length).toBeGreaterThanOrEqual(5);
      expect(data?.items.map((item) => item.logicalId)).toEqual(
        expect.arrayContaining([
          'qits',
          'qits-1337',
          'qits-i-12',
          'qrels-rr-557',
          'dev-qits-release',
        ]),
      );
      const ticket = data?.items.find((item) => item.logicalId === 'qits-1337');
      expect(ticket?.kind).toBe('WORK_ITEM');
      expect(ticket?.subtype).toBe('TICKET');
      expect(ticket?.state).toBe('IMPLEMENTING');
      expect(ticket?.route).toBe('/work/detail/qits-1337');
    }));

  it('search-entities: returns matchedAlias when the query matches an alias', () =>
    given(
      SEARCH_ENTITIES,
      ALIAS,
      'search-entities',
      heldBy(masters, ALIAS, SEARCH_ENTITIES.operationId, SEARCH_ENTITIES.consumes),
    ).executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        SEARCH_ENTITIES.fetch({ query: { q: 'qlana' } }),
      );
      expect(error).toBeUndefined();
      expect(data?.items).toHaveLength(1);
      expect(data?.items[0]?.logicalId).toBe('qits-landing-app');
      expect(data?.items[0]?.matchedAlias).toBe('qlana');
    }));

  it('search-entities: returns Desk agent hit when filtered by kind', () =>
    given(
      SEARCH_ENTITIES,
      FILTERED_DESK,
      'search-entities',
      heldBy(masters, FILTERED_DESK, SEARCH_ENTITIES.operationId, SEARCH_ENTITIES.consumes),
    ).executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        SEARCH_ENTITIES.fetch({ query: { q: '@desk', kind: ['AGENT'], limit: 5 } }),
      );
      expect(error).toBeUndefined();
      expect(data?.items).toHaveLength(1);
      expect(data?.items[0]?.kind).toBe('AGENT');
      expect(data?.items[0]?.subtype).toBe('DESK');
      expect(data?.items[0]?.route).toBe('/desk');
    }));

  it('search-entities: returns an empty items array when nothing matches', () =>
    given(SEARCH_ENTITIES, NO_MATCH, 'search-entities', ['items']).executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        SEARCH_ENTITIES.fetch({ query: { q: 'nonexistent-xyz' } }),
      );
      expect(error).toBeUndefined();
      expect(data?.items).toEqual([]);
    }));
});
