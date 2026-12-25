import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../api/workspaces/client/client.gen';
import { workspacesGoldenMaster, workspacesGoldenMasters } from '../../../testing/golden-masters';
import { AGENT_NAME_READS, AgentNames } from './agent-names';

const STANDING = 'a running standing agent';
const ON_ITEM = 'an agent with a saved prompt draft';
const NO_AGENT = 'no agent with that id';

const idIn = (state: string) =>
  workspacesGoldenMasters.operation(state, 'getAgent').params['agentId'];
const url = (agentId: string) => `/workspaces/api/agents/${agentId}`;

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('AgentNames', () => {
  let http: HttpTestingController;

  function setUp(platform = 'browser') {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: platform },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(AgentNames);
  }

  afterEach(() => http.verify());

  /** What `of` says of the agent of `state` once `answer` was given to its read. */
  async function known(state: string, answer: (read: TestRequest) => void) {
    const agent = setUp().of(idIn(state));
    expect(agent()).toBeUndefined();
    await settle();
    answer(http.expectOne(url(idIn(state))));
    await settle();
    return agent();
  }

  it('knows a named agent by its name and its own project', async () => {
    const recorded = workspacesGoldenMaster(STANDING, 'getAgent');
    expect(await known(STANDING, (read) => read.flush(recorded))).toEqual({
      name: 'developer',
      project: recorded.projectSlug,
    });
  });

  it('knows the agent of a work item by the item, in the project of its repository', async () => {
    const recorded = workspacesGoldenMaster(ON_ITEM, 'getAgent');
    expect(await known(ON_ITEM, (read) => read.flush(recorded))).toEqual({
      name: `${recorded.entityId}'s agent`,
      project: recorded.repositoryProjectSlug,
    });
  });

  it('takes the project from the item’s id where its repository is gone', async () => {
    // Derived from the recording: qits-workspaces leaves the repository's fields out then.
    const { repositoryProjectSlug, repositoryName, ...gone } = workspacesGoldenMaster(
      ON_ITEM,
      'getAgent',
    );
    expect(repositoryProjectSlug && repositoryName).toBeTruthy();
    const agent = await known(ON_ITEM, (read) => read.flush({ ...gone, entityId: 'two-words-12' }));
    expect(agent).toEqual({ name: "two-words-12's agent", project: 'two-words' });
  });

  it('does not know an agent qits-workspaces does not, nor one whose read failed', async () => {
    expect(
      await known(NO_AGENT, (read) =>
        read.flush(workspacesGoldenMaster(NO_AGENT, 'getAgent'), {
          status: 404,
          statusText: 'Not Found',
        }),
      ),
    ).toBeUndefined();
    TestBed.resetTestingModule();
    expect(await known(STANDING, (read) => read.error(new ProgressEvent('error')))).toBeUndefined();
  });

  it('asks for an agent once, also after a failed read', async () => {
    const names = setUp();
    const id = idIn(STANDING);
    names.of(id);
    names.of(id);
    await settle();
    http.expectOne(url(id)).flush(null, { status: 503, statusText: 'Unavailable' });
    await settle();
    expect(names.of(id)()).toBeUndefined();
    await settle();
  });

  it('reads a few agents at a time, and in the end all of them', async () => {
    const names = setUp();
    const recorded = workspacesGoldenMaster(STANDING, 'getAgent');
    const agents = Array.from({ length: AGENT_NAME_READS + 2 }, (_, i) => names.of(`agent-${i}`));
    await settle();
    const first = http.match(() => true);
    expect(first).toHaveLength(AGENT_NAME_READS);
    for (const read of first) read.flush(recorded);
    await settle();
    const rest = http.match(() => true);
    expect(rest).toHaveLength(2);
    for (const read of rest) read.flush(recorded);
    await settle();
    expect(agents.every((agent) => agent()?.name === 'developer')).toBe(true);
  });

  it('asks nothing on the server', async () => {
    const agent = setUp('server').of(idIn(STANDING));
    await settle();
    expect(agent()).toBeUndefined();
  });
});
