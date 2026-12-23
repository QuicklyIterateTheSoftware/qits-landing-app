import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction } from '@qits/angular/testing';
import { client as workspaceDaemonClient } from '../../api/workspace-daemon/client.gen';
import { provideHeyApiClient } from '../../api/workspace-daemon/client/client.gen';
import { heldBy, workspaceDaemonGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart } from '../../../testing/pact-part';
import { LIST_AGENT_SESSIONS } from './room-sessions.consumes';
import { ROOM_SESSION_TREE } from './room-sessions.operations';
import { asSessionTree } from './session-tree';

/**
 * qits-landing-app's pact with qits-workspace-daemon (qits-3089, unified in qits-4214), the project
 * desk's daemon, in `pacts/qits-landing-app_qits-workspace-daemon.json`: what the refinement room
 * reads through `room-sessions.operations.ts`, on qits-projects' container proxy (the daemon's
 * document spells the proxy's paths, so the call goes to the mock server as it is).
 *
 * "a daemon that drove one agent session": one root session, counted, without forks or
 * sub-agents, and not keyed. The pact binds the fields the recording holds (`heldBy`): a session's
 * `sessionKey` and `forkedFromSessionId` are read too, and bound once qits-workspace-daemon records
 * a keyed session and a fork.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-workspace-daemon';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const DROVE = 'a daemon that drove one agent session';

/** What this spec owns in the pact file. */
const OPERATIONS = ['listAgentSessions'];

/** Runs `call` with the daemon's generated client at the mock server, in an injection context. */
function at<T>(call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(workspaceDaemonClient),
    ],
  });
  return TestBed.runInInjectionContext(call);
}

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-room-sessions-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

describe('qits-landing-app → qits-workspace-daemon pact: the refinement room’s sessions', () => {
  afterAll(() => {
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

  it('show-refinement-sessions: the desk’s session lineage', () => {
    if (ROOM_SESSION_TREE.provider !== PROVIDER) throw new Error('not the daemon’s operation');
    return addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: DROVE,
      operationId: ROOM_SESSION_TREE.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-refinement-sessions' },
      consumes: heldBy(masters, DROVE, 'listAgentSessions', LIST_AGENT_SESSIONS),
    }).executeTest(async (server) => {
      const projectId = String(masters.operation(DROVE, 'listAgentSessions').params['projectId']);
      const { data } = await at(() =>
        ROOM_SESSION_TREE.fetch({ baseUrl: server.url, path: { projectId } }),
      );
      const tree = asSessionTree(data);
      expect(tree.length).toBe(1);
      expect(tree[0].messageCount).toBe(12);
      expect(tree[0].children).toEqual([]);
    });
  });
});
