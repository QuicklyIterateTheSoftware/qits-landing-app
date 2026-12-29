import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../api/workspaces/client/client.gen';
import { addGoldenInteraction } from '@qits/angular/testing';
import type { InteractionSlug } from '../../interactions';
import { workspacesGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import { KEEP_ADHOC_AGENT, REMOVE_ADHOC_AGENT, STOP_ADHOC_AGENT } from './adhoc-actions.consumes';
import { ADHOC_KEEP, ADHOC_REMOVE, ADHOC_RESOLVE, ADHOC_STOP } from './adhoc-actions.operations';
import { REFUSAL } from './agent-actions.consumes';
import { refusalOf } from './refusals';

/**
 * qits-landing-app's pact with qits-workspaces-goservice, the part a leader's writes on their ad-hoc
 * agents make through `adhoc-actions.operations.ts` (qits-5586): "an adhoc agent whose lease waits
 * for its claim" is stopped, and is removed with force; "a running adhoc agent" with work that was not pushed is
 * refused (409 `AGENT_HAS_LEFTOVER_WORK`), with the reason the page shows before it offers force. The
 * same agent is told to resolve that work instead, and with nothing left it is removed; one that
 * resolves its work is kept (qits-5852).
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-workspaces-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const WAITING = 'an adhoc agent whose lease waits for its claim';
const RUNNING = 'a running adhoc agent';
const RESOLVING = 'an adhoc agent that resolves its work before its removal';

/** What this spec owns in the shared pact file. */
const OPERATIONS: readonly OwnedOperation[] = [
  'stopAdhocAgent',
  'removeAdhocAgent',
  'resolveAdhocRemoval',
  'keepAdhocAgent',
];

const given = (
  state: string,
  operationId: string,
  interaction: InteractionSlug,
  consumes: readonly string[],
) =>
  addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction },
    consumes,
  });

/**
 * Runs an operation's `fetch` against the mock server at `url`, in an injection context, and says
 * what it came to as the pages read it: the answer, or the refusal (`refusalOf`).
 */
async function at<T>(
  url: string,
  call: () => Promise<{ data?: T; error?: unknown; response?: { status: number } }>,
) {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(workspacesClient),
    ],
  });
  workspacesClient.setConfig({ baseUrl: url });
  const { data, error, response } = await TestBed.runInInjectionContext(call);
  return error !== undefined || data === undefined
    ? refusalOf(error, response)
    : ({ ok: true, value: data } as const);
}

/** The agent `id`'s path, as the operations take it. */
const agent = (id: string) => ({ path: { id } });

const params = (state: string, operationId: string) => masters.operation(state, operationId).params;

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-adhoc-actions-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

describe('qits-landing-app → qits-workspaces-service pact: a leader’s writes on ad-hoc agents', () => {
  afterAll(() => {
    workspacesClient.setConfig({ baseUrl: '' });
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

  it('stop-adhoc-agent: the agent is stopped', () =>
    given(WAITING, 'stopAdhocAgent', 'stop-adhoc-agent', STOP_ADHOC_AGENT).executeTest(
      async (server) => {
        const id = params(WAITING, 'stopAdhocAgent')['agentId'];
        const outcome = await at(server.url, () => ADHOC_STOP.fetch(agent(id)));
        expect(outcome.ok && outcome.value.runState).toBe('STOPPED');
      },
    ));

  it('remove-adhoc-agent: the agent is removed', () =>
    given(WAITING, 'removeAdhocAgent', 'remove-adhoc-agent', REMOVE_ADHOC_AGENT).executeTest(
      async (server) => {
        const id = params(WAITING, 'removeAdhocAgent')['agentId'];
        const outcome = await at(server.url, () =>
          ADHOC_REMOVE.fetch({ ...agent(id), query: { force: true } }),
        );
        expect(outcome.ok && outcome.value.agentId).toBeTruthy();
      },
    ));

  it('remove-adhoc-agent: work that was not pushed is refused, with the reason', () =>
    given(RUNNING, 'removeAdhocAgent', 'remove-adhoc-agent', REFUSAL).executeTest(
      async (server) => {
        const id = params(RUNNING, 'removeAdhocAgent')['agentId'];
        const outcome = await at(server.url, () => ADHOC_REMOVE.fetch(agent(id)));
        expect(outcome).toMatchObject({ ok: false, status: 409, code: 'AGENT_HAS_LEFTOVER_WORK' });
      },
    ));

  it('resolve-adhoc-agent: the agent resolves its work', () =>
    given(RUNNING, 'resolveAdhocRemoval', 'resolve-adhoc-agent', ['agent.agentId']).executeTest(
      async (server) => {
        const id = params(RUNNING, 'resolveAdhocRemoval')['agentId'];
        const outcome = await at(server.url, () => ADHOC_RESOLVE.fetch(agent(id)));
        expect(outcome.ok && outcome.value.agent?.agentId).toBeTruthy();
      },
    ));

  it('resolve-adhoc-agent: nothing is left, so the agent is removed', () =>
    given(WAITING, 'resolveAdhocRemoval', 'resolve-adhoc-agent', ['removed.agentId']).executeTest(
      async (server) => {
        const id = params(WAITING, 'resolveAdhocRemoval')['agentId'];
        const outcome = await at(server.url, () => ADHOC_RESOLVE.fetch(agent(id)));
        expect(outcome.ok && outcome.value.removed?.agentId).toBeTruthy();
      },
    ));

  it('keep-adhoc-agent: the removal is called off', () =>
    given(RESOLVING, 'keepAdhocAgent', 'keep-adhoc-agent', KEEP_ADHOC_AGENT).executeTest(
      async (server) => {
        const id = params(RESOLVING, 'keepAdhocAgent')['agentId'];
        const outcome = await at(server.url, () => ADHOC_KEEP.fetch(agent(id)));
        expect(outcome.ok && outcome.value.agentId).toBeTruthy();
      },
    ));
});
