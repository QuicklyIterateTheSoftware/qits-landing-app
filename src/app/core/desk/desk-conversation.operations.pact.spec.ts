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
import { heldBy, projectsGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart } from '../../../testing/pact-part';
import {
  DESK_CONVERSATION,
  DESK_CONVERSATION_KEEP,
  DESK_CONVERSATION_NEW,
  DESK_HARNESS_CHOOSE,
} from './desk.operations';

/**
 * The part of qits-landing-app's pact with qits-projects-goservice about the desk itself (qits-5859),
 * in the same file as the other operations' (see `src/testing/pact-part.ts`): what it runs, the
 * harness of the next one, a new one asked for, at once and taken back, and the refusals. Each test
 * runs the operation's own `fetch` against a mock server that answers with a golden master.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-projects-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS = [
  'getFrontDeskConversation',
  'requestNewFrontDeskConversation',
  'cancelNewFrontDeskConversation',
  'chooseFrontDeskHarness',
];
const RUNS = 'a desk in a conversation';
const WAITS = 'a desk whose conversation is to be replaced';
const FORCED = 'a desk whose conversation is to end at once';
const SIGNED_OUT = 'a desk whose chosen harness is not signed in';
const NONE = 'a desk without a conversation';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-desk-pact-'));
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

/** What the page reads of the recording: with no request in it, that there is none. */
const held = (
  state: string,
  {
    operationId,
    consumes,
  }: typeof DESK_CONVERSATION | typeof DESK_CONVERSATION_KEEP | typeof DESK_HARNESS_CHOOSE,
) => [
  ...heldBy(masters, state, operationId, consumes),
  ...(masters.body<{ request: unknown }>(state, operationId).request === null ? ['request'] : []),
];

const pathOf = (state: string, operationId: string) => ({
  projectId: masters.operation(state, operationId).params['projectId'],
});

describe('qits-landing-app → qits-projects-goservice pact: the desk', () => {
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
    for (const operation of [
      DESK_CONVERSATION,
      DESK_CONVERSATION_NEW,
      DESK_CONVERSATION_KEEP,
      DESK_HARNESS_CHOOSE,
    ]) {
      expect(operation.provider).toBe(PROVIDER);
    }
  });

  it.each([
    [RUNS, undefined, true],
    [WAITS, false, true],
    [FORCED, true, true],
    [SIGNED_OUT, undefined, false],
  ])('show-desk-conversation: %s', (state, forced, usable) =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state,
      operationId: DESK_CONVERSATION.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-desk-conversation' },
      consumes: held(state, DESK_CONVERSATION),
    }).executeTest(async (server) => {
      const path = pathOf(state, DESK_CONVERSATION.operationId);
      const { data } = await at(server.url, () => DESK_CONVERSATION.fetch({ path }));
      expect(data?.harness).toBe('CLAUDE');
      expect(data?.request?.forced).toBe(forced);
      expect(!data?.nextHarnessRefusal).toBe(usable);
    }),
  );

  it.each([
    ['New desk', RUNS, undefined, false],
    ['New desk now', FORCED, { force: true }, true],
  ])('start-new-desk: %s asks for one', (_, state, body, forced) =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state,
      operationId: DESK_CONVERSATION_NEW.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'start-new-desk' },
      consumes: heldBy(
        masters,
        state,
        DESK_CONVERSATION_NEW.operationId,
        DESK_CONVERSATION_NEW.consumes,
      ),
    }).executeTest(async (server) => {
      const path = pathOf(state, DESK_CONVERSATION_NEW.operationId);
      const { data } = await at(server.url, () => DESK_CONVERSATION_NEW.fetch({ path, body }));
      expect(data?.request?.forced).toBe(forced);
      expect(data?.request?.waitsForText).toBeTruthy();
    }),
  );

  it.each([
    [NONE, ['message']],
    [SIGNED_OUT, ['message', 'error']],
  ])('start-new-desk refused: %s', (state, consumes) =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state,
      operationId: DESK_CONVERSATION_NEW.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'start-new-desk' },
      consumes,
    }).executeTest(async (server) => {
      const path = pathOf(state, DESK_CONVERSATION_NEW.operationId);
      const { error } = await at(server.url, () => DESK_CONVERSATION_NEW.fetch({ path }));
      expect((error as { message?: string }).message).toBeTruthy();
    }),
  );

  it('keep-desk: Keep this desk takes the request back', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: WAITS,
      operationId: DESK_CONVERSATION_KEEP.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'keep-desk' },
      consumes: held(WAITS, DESK_CONVERSATION_KEEP),
    }).executeTest(async (server) => {
      const path = pathOf(WAITS, DESK_CONVERSATION_KEEP.operationId);
      const { data } = await at(server.url, () => DESK_CONVERSATION_KEEP.fetch({ path }));
      expect(data?.request).toBeNull();
    }));

  it('choose-desk-harness: the choice is set and ends nothing', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: RUNS,
      operationId: DESK_HARNESS_CHOOSE.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'choose-desk-harness' },
      consumes: held(RUNS, DESK_HARNESS_CHOOSE),
    }).executeTest(async (server) => {
      const path = pathOf(RUNS, DESK_HARNESS_CHOOSE.operationId);
      const { data } = await at(server.url, () =>
        DESK_HARNESS_CHOOSE.fetch({ path, body: { harness: 'AGY' } }),
      );
      expect(data?.nextHarness).toBe('AGY');
      expect(data?.harness).toBe('CLAUDE');
      expect(data?.request).toBeNull();
    }));

  it('choose-desk-harness refused: the harness is not signed in', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: SIGNED_OUT,
      operationId: DESK_HARNESS_CHOOSE.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'choose-desk-harness' },
      consumes: ['message', 'error'],
    }).executeTest(async (server) => {
      const path = pathOf(SIGNED_OUT, DESK_HARNESS_CHOOSE.operationId);
      const { error } = await at(server.url, () =>
        DESK_HARNESS_CHOOSE.fetch({ path, body: { harness: 'AGY' } }),
      );
      expect((error as { error?: string }).error).toBe('NO_HARNESS_USABLE');
    }));
});
