import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client as workspaceDaemonClient } from '../../api/workspace-daemon/client.gen';
import { provideHeyApiClient } from '../../api/workspace-daemon/client/client.gen';
import { ROOM_SESSION_TREE } from '$core/refinement/room-sessions.operations';
import { AGENT_TRANSCRIPT, PROMPT_REFINEMENT } from './agent-chat.operations';
import { WORKTREE_DETECTION, WORKTREE_FILE, WORKTREE_FILES } from './agent-files.operations';
import { HOME_PLUGINS, PLUGIN_INSTALL } from './agent-plugins.operations';
import { agentRoute } from './agent-proxy';
import { HARNESS_REPORT, SIGN_IN_TERMINAL } from './agent-sign-in.operations';
import { containerRoute } from './container-proxy';
import { installPluginParams } from './plugin-catalogue';

const WORKSPACES = 'https://workspaces.qits.example';
const PROJECTS = 'https://projects.qits.example';

/** Every operation of the agent daemon's one client goes to its own proxy, each id escaped once. */
describe('the agent daemon’s addresses', () => {
  const slot = containerRoute(WORKSPACES, 7);
  const agent = (route: Parameters<typeof agentRoute>[2]) => agentRoute(WORKSPACES, 'a/1', route);

  it.each<[string, () => Promise<unknown>]>([
    [`GET ${WORKSPACES}/workspaces/container/7/agents/available`, () => HARNESS_REPORT.fetch(slot)],
    [
      `POST ${WORKSPACES}/workspaces/container/7/agents/sign-in`,
      () => SIGN_IN_TERMINAL.fetch({ ...slot, body: {} }),
    ],
    [`GET ${WORKSPACES}/workspaces/container/7/agent-plugins`, () => HOME_PLUGINS.fetch(slot)],
    [
      `POST ${WORKSPACES}/workspaces/container/7/agent-plugins/a%2Fb/install`,
      () => PLUGIN_INSTALL.fetch(installPluginParams(slot, 'a/b')),
    ],
    [
      `GET ${WORKSPACES}/workspaces/agent/a%2F1/log?channel=TRANSCRIPT`,
      () => AGENT_TRANSCRIPT.fetch({ ...agent('log'), query: { channel: 'TRANSCRIPT' } }),
    ],
    [
      `POST ${WORKSPACES}/workspaces/agent/a%2F1/prompt-refinements`,
      () => PROMPT_REFINEMENT.fetch({ ...agent('prompt-refinements'), body: { transcript: 'n' } }),
    ],
    [`GET ${WORKSPACES}/workspaces/agent/a%2F1/files`, () => WORKTREE_FILES.fetch(agent('files'))],
    [
      `GET ${WORKSPACES}/workspaces/agent/a%2F1/files/content?path=a%2Fb.ts`,
      () => WORKTREE_FILE.fetch({ ...agent('files/content'), query: { path: 'a/b.ts' } }),
    ],
    [
      `GET ${WORKSPACES}/workspaces/agent/a%2F1/detection`,
      () => WORKTREE_DETECTION.fetch(agent('detection')),
    ],
    [
      `GET ${PROJECTS}/projects/container/p%2F1/agent-sessions`,
      () => ROOM_SESSION_TREE.fetch({ baseUrl: PROJECTS, path: { projectId: 'p/1' } }),
    ],
  ])('%s', async (address, call) => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspaceDaemonClient),
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const answered = call();
    await new Promise((resolve) => setTimeout(resolve));
    const request = http.expectOne(() => true);
    expect(`${request.request.method} ${request.request.urlWithParams}`).toBe(address);
    request.flush({});
    await answered;
  });
});
