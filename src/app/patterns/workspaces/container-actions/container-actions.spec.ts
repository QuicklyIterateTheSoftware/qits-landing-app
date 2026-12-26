import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import type { SlotDetail } from '$core/workspaces/agents.consumes';
import { SLOT_AGENTS } from '$core/workspaces/agents.operations';
import {
  workspacesGoldenMaster,
  workspacesGoldenMasters,
} from '../../../../testing/golden-masters';
import { agentName, ContainerActions, type HostedRead } from './container-actions';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const STOPPED = 'a stopped workspace slot';
const RUNNING = 'a workspace slot running on a target';
const OFFLINE = 'a workspace slot qits-system cannot be asked about';
const UNREACHABLE = 'an agent whose workspace daemon is not connected';
const ID = Number(
  workspacesGoldenMasters.operation(STOPPED, 'ensureWorkspaceContainer').params['workspaceId'],
);
const SLOT = `/workspaces/api/workspaces/${ID}`;
/**
 * The page's read of the slot's agents (`SLOT_AGENTS`), answered as qits-workspaces recorded them
 * for "a workspace slot hosting agents".
 */
const AGENTS = workspacesGoldenMaster('a workspace slot hosting agents', 'listWorkspaceAgents');
const HOSTED = {
  operation: SLOT_AGENTS,
  hasValue: () => true,
  value: signal(AGENTS),
} as unknown as HostedRead;

@Component({
  imports: [ContainerActions],
  template: `<app-container-actions
    [slot]="slot()"
    [hosted]="hosted"
    (changed)="changed = changed + 1"
  />`,
})
class Host {
  readonly hosted = HOSTED;
  readonly slot = signal<Pick<SlotDetail, 'id' | 'runtimeStatus' | 'home' | 'node'>>({
    id: ID,
    runtimeStatus: 'STOPPED',
  });
  changed = 0;
}

describe('ContainerActions', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render(runtimeStatus: string, placed: Pick<SlotDetail, 'home' | 'node'> = {}) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.slot.set({
      id: ID,
      runtimeStatus: runtimeStatus as SlotDetail['runtimeStatus'],
      ...placed,
    });
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      Array.from(element.querySelectorAll('button')).find((b) => b.textContent?.trim() === label)!;
    const text = () => element.textContent?.replace(/\s+/g, ' ') ?? '';
    return { fixture, button, text };
  }

  async function answered(fixture: { detectChanges(): void }) {
    await settle();
    fixture.detectChanges();
  }

  it('starts a stopped container, and has the page read the slot again', async () => {
    const { fixture, button, text } = render('STOPPED');
    expect(button('Stop')).toBeUndefined();
    button('Start').click();
    fixture.detectChanges();
    expect(text()).toContain('Starting…');
    await settle();
    http
      .expectOne(`${SLOT}/ensure-container`)
      .flush(workspacesGoldenMaster(STOPPED, 'ensureWorkspaceContainer'));
    await answered(fixture);
    expect(fixture.componentInstance.changed).toBe(1);
    expect(text()).not.toContain('That did not work');
  });

  it('asks before a stop, naming the agents it affects, then names those the service affected', async () => {
    const { fixture, button, text } = render('RUNNING');
    button('Stop').click();
    fixture.detectChanges();
    http.expectNone(`${SLOT}/stop-container`);
    expect(text()).toContain(
      'Stopping the container affects its 2 agents: contract-00000001-1, contract-00000001-9.',
    );
    button('Confirm stop?').click();
    await settle();
    // The recorded stop names the agent that held the slot, the bug ticket's.
    http
      .expectOne(`${SLOT}/stop-container`)
      .flush(workspacesGoldenMaster(RUNNING, 'stopWorkspaceContainer'));
    await answered(fixture);
    expect(text()).toContain('Affected agent: contract-00000001-9.');
    expect(text()).not.toContain('Stopping the container affects');
    expect(fixture.componentInstance.changed).toBe(1);
  });

  it('says so when the service names no affected agent', async () => {
    const { fixture, button, text } = render('RUNNING');
    button('Stop').click();
    fixture.detectChanges();
    button('Confirm stop?').click();
    await settle();
    // No recording stops a slot that hosts no agent: the recorded stop, its list emptied, as the
    // service answers when no agent was affected.
    http.expectOne(`${SLOT}/stop-container`).flush({
      ...workspacesGoldenMaster<object>(RUNNING, 'stopWorkspaceContainer'),
      affectedAgentIds: [],
    });
    await answered(fixture);
    expect(text()).toContain('The service says no agent was affected.');
  });

  it('names an agent it does not list by its id', () => {
    expect(agentName(undefined, '0123abcd-0000-4000-8000-000000000000')).toBe('agent 0123abcd');
    expect(agentName(AGENTS.agents[0], AGENTS.agents[0].agentId ?? '')).toBe('contract-00000001-1');
  });

  it('shows a refused start in the service’s words, and still reads the slot again', async () => {
    const { fixture, button, text } = render('UNAVAILABLE');
    expect(text()).toContain('runner is offline');
    button('Start').click();
    await settle();
    const body = workspacesGoldenMaster(OFFLINE, 'ensureWorkspaceContainer');
    http.expectOne(`${SLOT}/ensure-container`).flush(body, { status: 409, statusText: 'Conflict' });
    await answered(fixture);
    expect(text()).toContain(`That did not work — 409 ${body.message}.`);
    expect(fixture.componentInstance.changed).toBe(1);
  });

  it('asks before a recreate, and shows its refusal', async () => {
    const { fixture, button, text } = render('RUNNING');
    button('Recreate').click();
    fixture.detectChanges();
    button('Cancel').click();
    fixture.detectChanges();
    expect(button('Recreate')).toBeDefined();
    button('Recreate').click();
    fixture.detectChanges();
    expect(text()).toContain('Recreating the container affects its 2 agents');
    button('Confirm recreate?').click();
    await settle();
    const body = workspacesGoldenMaster(UNREACHABLE, 'recreateWorkspaceContainer');
    http
      .expectOne(`${SLOT}/recreate-container`)
      .flush(body, { status: 400, statusText: 'Bad Request' });
    await answered(fixture);
    expect(text()).toContain(`That did not work — 400 ${body.message}`);
  });

  it('offers to give a placement up only for a workspace placed on a node', () => {
    expect(render('STOPPED').button('Give up placement')).toBeUndefined();
    expect(render('STOPPED', { home: 'lease' }).button('Give up placement')).toBeUndefined();
    expect(
      render('STOPPED', { home: 'nodes', node: 'ws-proof' }).button('Give up placement'),
    ).toBeDefined();
  });

  it('warns that /workspace is lost before it gives the placement up', async () => {
    const { fixture, button, text } = render('RUNNING', { home: 'nodes', node: 'ws-proof' });
    button('Give up placement').click();
    fixture.detectChanges();
    http.expectNone(`${SLOT}/delete-container`);
    const warning = () =>
      (fixture.nativeElement as HTMLElement)
        .querySelector('[data-give-up-warning]')
        ?.textContent?.replace(/\s+/g, ' ');
    expect(warning()).toContain(
      'Giving the placement up ends the container on node ws-proof for good, and /workspace is lost',
    );
    button('Cancel').click();
    fixture.detectChanges();
    expect(warning()).toBeUndefined();
    expect(text()).not.toContain('Giving the placement up');
    button('Give up placement').click();
    fixture.detectChanges();
    button('Confirm: lose /workspace?').click();
    await settle();
    // No recording holds a workspace placed on a node: the recorded delete of a stopped slot's
    // container, which on a nodes workspace gives its placement up.
    const deletion = http.expectOne(`${SLOT}/delete-container`);
    expect(deletion.request.method).toBe('POST');
    deletion.flush(workspacesGoldenMaster(STOPPED, 'deleteWorkspaceContainer'));
    await answered(fixture);
    expect(fixture.componentInstance.changed).toBe(1);
    expect(text()).not.toContain('That did not work');
  });

  it('says “no space available” when no node has the memory for a start', async () => {
    const { fixture, button, text } = render('STOPPED', { home: 'nodes' });
    button('Start').click();
    await settle();
    // No recording holds this refusal yet: qits-workspaces' NO_SPACE_AVAILABLE, in its own words
    // (lifecycle/nodes.go), on the shape of the recorded 409.
    http.expectOne(`${SLOT}/ensure-container`).flush(
      {
        ...workspacesGoldenMaster<object>(OFFLINE, 'ensureWorkspaceContainer'),
        code: 'NO_SPACE_AVAILABLE',
        message:
          'no space available: 6144 MiB were asked for, and the most that a fitting node has free is 512 MiB',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await answered(fixture);
    expect(text()).toContain(
      'No space available: 6144 MiB were asked for, and the most that a fitting node has free is 512 MiB. Nothing is queued: start it again later.',
    );
    expect(text()).not.toContain('That did not work');
  });
});
