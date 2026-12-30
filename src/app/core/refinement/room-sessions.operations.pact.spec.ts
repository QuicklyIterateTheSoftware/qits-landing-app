import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction } from '@qits/angular/testing';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../api/workspaces/client/client.gen';
import { heldBy, workspacesGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import { ROOM_AGENT_SESSIONS } from './room-sessions.operations';

/**
 * The refinement room's part of qits-landing-app's pact with qits-workspaces-goservice (qits-4855),
 * in `pacts/qits-landing-app_qits-workspaces-goservice.json` beside the other parts: the sessions of
 * the room's agent while that service runs it.
 *
 * "a resolved workspace slot with an archived agent session": one counted session without
 * sub-agents, whose fields are read too and bound once qits-workspaces records one (`heldBy`).
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-workspaces-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const STATE = 'a resolved workspace slot with an archived agent session';

/** What this spec owns in the shared pact file. */
const OPERATIONS: readonly OwnedOperation[] = [
  { operationId: 'listAgentSessions', interactions: ['show-refinement-sessions'] },
];

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-room-agent-sessions-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

describe('qits-landing-app → qits-workspaces-goservice pact: a room’s agent’s sessions', () => {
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

  it('show-refinement-sessions: the sessions of the room’s agent', () => {
    expect(ROOM_AGENT_SESSIONS.provider).toBe(PROVIDER);
    return addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: ROOM_AGENT_SESSIONS.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-refinement-sessions' },
      consumes: heldBy(masters, STATE, 'listAgentSessions', ROOM_AGENT_SESSIONS.consumes),
    }).executeTest(async (server) => {
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideHttpClient(withFetch()),
          provideHeyApiClient(workspacesClient),
        ],
      });
      workspacesClient.setConfig({ baseUrl: server.url });
      const { agentId } = masters.operation(STATE, 'listAgentSessions').params;
      const { data } = await TestBed.runInInjectionContext(() =>
        ROOM_AGENT_SESSIONS.fetch({ path: { id: String(agentId) } }),
      );
      expect(data?.sessions?.map((session) => session.messageCount)).toEqual([2]);
    });
  });
});
