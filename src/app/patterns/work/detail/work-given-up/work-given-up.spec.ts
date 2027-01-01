import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import type { EntityDetail } from '$core/work/work-detail.consumes';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { ActiveAgents } from '$core/workspaces/active-agents';
import { client as workspacesClient } from '../../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../../api/workspaces/client/client.gen';
import { goldenMaster } from '../../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../../testing/live-release';
import { resourceStub } from '../../../../../testing/resource-stub';
import { testWorkLink } from '../../../../../testing/work-link';
import { WorkGivenUp } from './work-given-up';

const GIVEN_UP = 'a ticket with a given-up branch';

/** A work item's given-up branches (qits-5025), on qits-projects' recorded one. */
describe('WorkGivenUp', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        testWorkLink,
        provideQitsWorkBriefs(async () => []),
      ],
    });
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  async function render(item: EntityDetail | Error | undefined) {
    const fixture = TestBed.createComponent(WorkGivenUp);
    fixture.componentRef.setInput('item', resourceStub(item));
    fixture.componentRef.setInput('slug', 'contract-00000001');
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim();

  it('shows repository, branch, commit, reason, who, when, and the way back', async () => {
    const recorded = goldenMaster(GIVEN_UP, 'getWork');
    const [given] = recorded.givenUpBranches;
    const element = await render(recorded);
    expect(element.querySelector('h2')?.textContent).toBe('Given up branches');
    expect(element.querySelectorAll('li')).toHaveLength(1);
    const shown = text(element.querySelector('li'));
    expect(shown).toContain('contract-service');
    expect(shown).toContain('ticket/contract-00000001-1');
    expect(shown).toContain(given.reason);
    expect(shown).toContain('Given up by dana.weber on 1 Jan 2026, 00:00');
    const commit = element.querySelector('a')!;
    expect(commit.textContent).toBe(given.commit.slice(0, 10));
    expect(commit.title).toBe(given.commit);
    expect(commit.getAttribute('href')).toBe(
      `/projects/contract-00000001/components/contract-service/commits/${given.commit}`,
    );
    expect(element.querySelector('code')?.textContent).toBe(
      `git fetch origin ${given.keptRef}\n` +
        'git push origin FETCH_HEAD:refs/heads/ticket/contract-00000001-1',
    );
  });

  it('leaves out who gave it up when nobody knows the name', async () => {
    const recorded = goldenMaster(GIVEN_UP, 'getWork');
    // `by` is null for a name nobody knows (the contract); no recording holds one.
    const element = await render({
      ...recorded,
      givenUpBranches: [{ ...recorded.givenUpBranches[0], by: null }],
    });
    expect(text(element.querySelector('li'))).toContain('Given up on 1 Jan 2026, 00:00');
  });

  it.each([
    ['has none', () => goldenMaster('a reported ticket', 'getWork')],
    ['is not read yet', () => undefined],
    ['could not be read', () => new Error('404')],
  ])('shows nothing for an item that %s', async (_case, item) => {
    const element = await render(item());
    expect(element.querySelector('section')).toBeNull();
    expect(element.classList).toContain('hidden');
  });

  it('renders an active agent actor with an interactive popover trigger and zero extra HTTP calls (qits-6103)', async () => {
    const live = new FakeLiveStreams();
    live.exist = false;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
        live.provider,
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
        testWorkLink,
        provideQitsWorkBriefs(async () => []),
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(ActiveAgents);
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
      agents: [{ agentId: 'a-w40', name: 'worker-40', state: 'ACTIVE', runState: 'RUNNING' }],
    });
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();

    const recorded = goldenMaster(GIVEN_UP, 'getWork');
    const element = await render({
      ...recorded,
      givenUpBranches: [{ ...recorded.givenUpBranches[0], by: 'worker-40' }],
    });
    expect(
      element.querySelector('app-agent-name button.app-agent-trigger')?.textContent?.trim(),
    ).toBe('worker-40');
    http.expectNone('/workspaces/api/agents/a-w40');
  });
});
