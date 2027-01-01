import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS, exit, outcomes } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as idpClient } from '../../../api/idp/client.gen';
import { provideHeyApiClient as provideIdpClient } from '../../../api/idp/client/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import { ME, provideSignedInAs, SOMEBODY, SUBJECTS_URL } from '../../../../testing/adhoc';
import {
  workspacesGoldenMaster,
  workspacesGoldenMasters,
} from '../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../testing/live-release';
import { ActiveAgents } from '$core/workspaces/active-agents';
import { AgentName, latestAgentChangeAt } from './agent-name';

const STANDING = 'a running standing agent';
const ON_ITEM = 'an agent with a saved prompt draft';
const STARTING = 'an agent whose workspace is starting';
const NO_AGENT = 'no agent with that id';
const STORED = 'tok-workspace-agent-00000000-0000-4000-sHaoh_5sgQq4iNj6TLG3lg';

const idIn = (state: string) =>
  workspacesGoldenMasters.operation(state, 'getAgent').params['agentId'];
const recorded = (state: string) => workspacesGoldenMaster(state, 'getAgent');

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** Names as a request shows them: each may be in a link of its own. */
@Component({
  imports: [AgentName],
  template: `@for (who of names(); track $index) {
    <a href="/row"
      ><app-agent-name [name]="who.name" [agentId]="who.agentId" [linked]="linked()"
    /></a>
  }`,
})
class Names {
  readonly names = input.required<readonly { name: string; agentId: string | null }[]>();
  readonly linked = input(false);
}

describe('AgentName', () => {
  let http: HttpTestingController;
  let live: FakeLiveStreams;

  function configure(withActiveAgents = false) {
    live = new FakeLiveStreams();
    live.exist = false;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
        provideIdpClient(idpClient),
        ...provideSignedInAs(ME),
        ...(withActiveAgents
          ? [live.provider, { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } }]
          : []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  beforeEach(() => configure(false));

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  async function render(agentId: string | null, name = STORED) {
    const fixture = TestBed.createComponent(AgentName);
    fixture.componentRef.setInput('name', name);
    fixture.componentRef.setInput('agentId', agentId);
    fixture.detectChanges();
    await settle();
    const element = fixture.nativeElement as HTMLElement;
    const trigger = () => element.querySelector<HTMLButtonElement>('button.app-agent-trigger');
    const panel = () => element.querySelector<HTMLElement>('.app-agent-panel');
    const link = () => element.querySelector<HTMLAnchorElement>('a');
    const answer = async (respond: (read: TestRequest) => void) => {
      respond(http.expectOne(`/workspaces/api/agents/${encodeURIComponent(agentId!)}`));
      await settle();
      fixture.detectChanges();
    };
    return { fixture, element, trigger, panel, link, answer };
  }

  it('shows the stored name while read, then a dotted trigger button that opens an InfoCard popover', async () => {
    const { fixture, element, trigger, panel, link, answer } = await render(idIn(STANDING));
    expect(element.textContent).toBe(STORED);
    expect(trigger()).toBeNull();
    expect(link()).toBeNull();
    expect(panel()).toBeNull();

    const agent = recorded(STANDING);
    await answer((read) => read.flush(agent));

    expect(element.textContent?.trim()).toBe('developer');
    expect(trigger()?.getAttribute('aria-expanded')).toBe('false');
    expect(trigger()?.getAttribute('title')).toBe(STORED);
    // Zero hidden popover DOM mounted while closed.
    expect(panel()).toBeNull();
    expect(link()).toBeNull();

    // Clicking opens the popover and triggers one lazy AGENT_DETAIL fetch.
    trigger()!.click();
    fixture.detectChanges();
    expect(trigger()?.getAttribute('aria-expanded')).toBe('true');
    expect(trigger()?.getAttribute('title')).toBeNull();
    expect(panel()).not.toBeNull();
    expect(panel()?.textContent).toContain('Loading…');
    expect(link()?.getAttribute('href')).toBe(`/agents/${agent.agentId}`);

    await settle();
    await answer((read) => read.flush(agent));

    expect(panel()?.textContent).toContain('Claude Code');
    expect(panel()?.textContent).toContain('standing');
    expect(panel()?.textContent).toContain('running');
    expect(panel()?.textContent).toContain('provisioning');
    expect(panel()?.querySelector('time')?.getAttribute('datetime')).toBe('2026-01-01T00:00:00Z');
  });

  it('shows an ad-hoc agent by displayName with distinct identifier in tooltip and popover (qits-5788)', async () => {
    const { fixture, trigger, panel, answer } = await render('a-1');
    await answer((read) => read.flush({ name: 'adhoc-red-fox', displayName: 'Ad hoc 1' }));
    expect(trigger()?.textContent?.trim()).toBe('Ad hoc 1');
    expect(trigger()?.getAttribute('title')).toBe('adhoc-red-fox');

    trigger()!.click();
    fixture.detectChanges();
    await settle();
    await answer((read) =>
      read.flush({
        agentId: 'a-1',
        name: 'adhoc-red-fox',
        displayName: 'Ad hoc 1',
        adhoc: true,
        harness: 'AGY',
        state: 'ACTIVE',
        runState: 'RUNNING',
        phase: 'READY',
        activity: 'BUSY',
      }),
    );

    expect(panel()?.textContent).toContain('Ad hoc 1');
    expect(panel()?.textContent).toContain('adhoc-red-fox');
    expect(panel()?.textContent).toContain('Antigravity · ad-hoc · running · ready');
    expect(panel()?.textContent).toContain('Working');
  });

  it('names the agent of a work item by the item and shows ticket details in popover', async () => {
    const { fixture, trigger, panel, link, answer } = await render(idIn(ON_ITEM));
    const agent = recorded(ON_ITEM);
    await answer((read) => read.flush(agent));
    expect(trigger()?.textContent?.trim()).toBe(`${agent.entityId}'s agent`);

    trigger()!.click();
    fixture.detectChanges();
    await settle();
    await answer((read) => read.flush(agent));

    expect(link()?.getAttribute('href')).toBe(`/agents/${agent.agentId}`);
    expect(panel()?.textContent).toContain(agent.entityId);
    expect(panel()?.textContent).toContain(agent.entityTitle);
    expect(panel()?.textContent).toContain('implementing');
  });

  it('resolves an ACTIVE agent from ActiveAgents with zero extra HTTP requests, showing waits and attention', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T00:05:00Z') });
    TestBed.resetTestingModule();
    configure(true);

    // Pre-populate ActiveAgents just as Shell does.
    const activeAgents = TestBed.inject(ActiveAgents);
    const listed = workspacesGoldenMaster(STARTING, 'listAgents');
    const active = {
      ...listed.agents[0],
      entityBlocked: true,
      waits: [
        {
          ...listed.agents[0].waits[0],
          subjectKind: 'RELEASE_REQUEST' as const,
          subjectQualifiedId: 'qits-rr-42',
          subjectState: 'PENDING',
          brokenReason: 'Gate failed',
        },
      ],
      attention: {
        code: 'WAIT_OVERDUE' as const,
        reason: 'Waiting past SLA',
        since: '2026-01-01T00:03:00Z',
        waitId: listed.agents[0].waits[0].id,
      },
    };
    TestBed.tick();
    await settle();
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({ agents: [active] });
    await settle();
    TestBed.tick();
    expect(activeAgents.agents()).toHaveLength(1);

    const { fixture, trigger, panel } = await render(active.agentId);
    // Initial name resolution resolves synchronously from ActiveAgents — ZERO getAgent requests!
    http.expectNone(`/workspaces/api/agents/${active.agentId}`);
    expect(trigger()?.textContent?.trim()).toBe(`${active.entityId}'s agent`);

    // Opening popover also resolves synchronously from ActiveAgents — ZERO extra getAgent requests!
    trigger()!.click();
    fixture.detectChanges();
    await settle();

    http.expectNone(`/workspaces/api/agents/${active.agentId}`);
    expect(panel()?.textContent).toContain('Waiting');
    expect(panel()?.textContent).toContain('2m ago');
    expect(panel()?.textContent).toContain('contract-00000001-9');
    expect(panel()?.textContent).toContain('blocked');
    expect(panel()?.textContent).toContain('Invoice totals are off by one cent');
    expect(panel()?.textContent).toContain('Waits on qits-rr-42');
    expect(panel()?.textContent).toContain('[PENDING]');
    expect(panel()?.textContent).toContain('Gate failed');
    expect(panel()?.textContent).toContain('Waiting past SLA');
  });

  it('shows neutral state badge, removal timestamp, and waitingOn fallback for inactive agents', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-02T01:00:00Z') });
    const { fixture, trigger, panel, link, answer } = await render(idIn(STANDING));
    await answer((read) =>
      read.flush({ ...recorded(STANDING), state: 'REMOVED', removedAt: '2026-01-02T00:00:00Z' }),
    );
    expect(trigger()?.textContent?.trim()).toBe('developer');

    trigger()!.click();
    fixture.detectChanges();
    await settle();
    await answer((read) =>
      read.flush({
        ...recorded(STANDING),
        state: 'REMOVED',
        runState: 'STOPPED',
        phase: null,
        phaseSince: null,
        waitingOn: 'qits-rr-10',
        waitingOnSince: '2026-01-02T00:30:00Z',
        removal: { askedAt: '2026-01-02T00:45:00Z', keptBecause: null },
      }),
    );

    expect(link()?.textContent?.trim()).toBe('developer');
    expect(panel()?.textContent).toContain('removed');
    expect(panel()?.textContent).toContain('15m ago');
    expect(panel()?.textContent).toContain('waiting on qits-rr-10');
  });

  it('degrades cleanly on 404 and offers Retry on transient errors when fetching AGENT_DETAIL', async () => {
    const { fixture, trigger, panel, link, answer } = await render(idIn(STANDING));
    const agent = recorded(STANDING);
    await answer((read) => read.flush(agent));

    trigger()!.click();
    fixture.detectChanges();
    await settle();
    await answer((read) => read.flush(null, { status: 503, statusText: 'Unavailable' }));

    expect(panel()?.textContent).toContain('Could not load details.');
    expect(link()?.getAttribute('href')).toBe(`/agents/${agent.agentId}`);

    const retry = panel()?.querySelector<HTMLButtonElement>('button.app-agent-retry');
    expect(retry).not.toBeNull();
    retry!.click();
    fixture.detectChanges();
    expect(panel()?.textContent).toContain('Loading…');

    await settle();
    await answer((read) => read.flush(agent));
    expect(panel()?.textContent).toContain('Claude Code');
  });

  it('supports hover, click-pin, keyboard focus, Escape focus return, and outside click dismissal', async () => {
    const { fixture, element, trigger, panel, link, answer } = await render(idIn(STANDING));
    const agent = recorded(STANDING);
    await answer((read) => read.flush(agent));

    // Desktop mouse hover opens and mouse leave closes.
    element.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    fixture.detectChanges();
    expect(panel()).not.toBeNull();
    await settle();
    await answer((read) => read.flush(agent));

    element.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    fixture.detectChanges();
    expect(panel()).toBeNull();

    // Click pins it open even after mouse leaves, and second click unpins/closes.
    element.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    element.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse' }));
    trigger()!.click();
    fixture.detectChanges();
    element.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    fixture.detectChanges();
    expect(panel()).not.toBeNull();

    trigger()!.click();
    fixture.detectChanges();
    expect(panel()).toBeNull();

    // Keyboard focus opens; Escape closes and restores focus to trigger without reopening.
    element.dispatchEvent(new FocusEvent('focusin'));
    fixture.detectChanges();
    expect(panel()).not.toBeNull();

    document.body.appendChild(element);
    try {
      link()!.focus();
      expect(document.activeElement).toBe(link());
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(trigger());
    } finally {
      element.remove();
    }

    // Outside document:pointerdown closes a pinned popover.
    trigger()!.click();
    fixture.detectChanges();
    expect(panel()).not.toBeNull();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(panel()).toBeNull();
  });

  it('keeps the stored name for an unknown agent and after a failed read', async () => {
    const unknown = await render(idIn(NO_AGENT));
    await unknown.answer((read) =>
      read.flush(recorded(NO_AGENT), { status: 404, statusText: 'Not Found' }),
    );
    const failed = await render(idIn(STANDING));
    await failed.answer((read) => read.error(new ProgressEvent('error')));
    for (const { element, trigger, link } of [unknown, failed]) {
      expect(element.textContent).toBe(STORED);
      expect(trigger()).toBeNull();
      expect(link()).toBeNull();
    }
  });

  it('shows anybody else as stored, and reads nothing', async () => {
    const { element, trigger, link } = await render(null, 'wohlben');
    expect(element.textContent).toBe('wohlben');
    expect(trigger()).toBeNull();
    expect(link()).toBeNull();
  });

  it('resolves a person UUID to their username, never "you", linked to their page with UUID tooltip and no popover', async () => {
    const mine = await render(null, ME);
    const theirs = await render(null, SOMEBODY.toUpperCase());
    expect(mine.element.textContent?.trim()).toBe(ME);
    expect(mine.trigger()).toBeNull();
    expect(mine.link()?.getAttribute('href')).toBe(`/people/${ME}`);
    http.expectOne(SUBJECTS_URL).flush([
      { subject: ME, username: 'wohlben' },
      { subject: SOMEBODY, username: 'alex' },
    ]);
    await settle();
    TestBed.tick();
    expect(mine.element.textContent?.trim()).toBe('wohlben');
    expect(mine.link()?.getAttribute('href')).toBe(`/people/${ME}`);
    expect(mine.link()?.closest('[title]')?.getAttribute('title')).toBe(ME);
    expect(theirs.element.textContent?.trim()).toBe('alex');
    expect(theirs.link()?.getAttribute('href')).toBe(`/people/${SOMEBODY.toUpperCase()}`);
    expect(theirs.link()?.closest('[title]')?.getAttribute('title')).toBe(SOMEBODY.toUpperCase());
  });

  it('keeps the UUID as stored, still linked, when user subjects are refused', async () => {
    const { element, trigger, link } = await render(null, ME);
    http
      .expectOne(SUBJECTS_URL)
      .flush({ error: 'access_denied' }, { status: 403, statusText: 'Forbidden' });
    await settle();
    TestBed.tick();
    expect(element.textContent?.trim()).toBe(ME);
    expect(trigger()).toBeNull();
    expect(link()?.getAttribute('href')).toBe(`/people/${ME}`);
  });

  it('renders a person UUID as text without a nested link when linked is false', async () => {
    const fixture = TestBed.createComponent(Names);
    fixture.componentRef.setInput('names', [{ name: ME, agentId: null }]);
    fixture.detectChanges();
    await settle();
    http.expectOne(SUBJECTS_URL).flush([{ subject: ME, username: 'wohlben' }]);
    await settle();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('app-agent-name')?.textContent?.trim()).toBe('wohlben');
    expect(element.querySelector<HTMLElement>('app-agent-name span')?.title).toBe(ME);
    expect(element.querySelector('app-agent-name a')).toBeNull();
    expect(element.querySelector('app-agent-name button')).toBeNull();
  });

  it('shows a name as text and keeps an id inside its part of the address', async () => {
    const id = '../../desk?x=<b>';
    const { fixture, element, trigger, link, answer } = await render(id, '<b>who</b>');
    expect(element.textContent).toBe('<b>who</b>');
    await answer((read) => read.flush({ ...recorded(STANDING), name: '<img src=x>' }));
    expect(trigger()?.textContent?.trim()).toBe('<img src=x>');
    expect(element.querySelector('img, b')).toBeNull();

    trigger()!.click();
    fixture.detectChanges();
    await settle();
    await answer((read) => read.flush({ ...recorded(STANDING), name: '<img src=x>' }));

    expect(link()?.textContent?.trim()).toBe('<img src=x>');
    expect(element.querySelector('img, b')).toBeNull();
    const [, last, ...more] = link()!.getAttribute('href')!.split('/').slice(1);
    expect(more).toEqual([]);
    expect(decodeURIComponent(last)).toBe(id);
  });

  it('is text inside a link, and one read for an agent under two names', async () => {
    const agentId = idIn(STANDING);
    const fixture = TestBed.createComponent(Names);
    fixture.componentRef.setInput('names', [
      { name: STORED, agentId },
      { name: 'tok-another', agentId },
    ]);
    fixture.detectChanges();
    await settle();
    http.expectOne(`/workspaces/api/agents/${agentId}`).flush(recorded(STANDING));
    await settle();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const names = [...element.querySelectorAll('app-agent-name')];
    expect(names.map((name) => name.textContent)).toEqual(['developer', 'developer']);
    expect(names.map((name) => name.querySelector('span')?.title)).toEqual([STORED, 'tok-another']);
    expect(element.querySelector('app-agent-name a')).toBeNull();
    expect(element.querySelector('app-agent-name button')).toBeNull();
  });

  it('picks the most recent valid ISO timestamp in latestAgentChangeAt', () => {
    expect(
      latestAgentChangeAt({
        agentId: 'a-1',
        lastActivityAt: '2026-01-01T00:01:00Z',
        phaseSince: 'not-a-date',
        waitingOnSince: '2026-01-01T00:04:00Z',
        attention: {
          code: 'WAIT_OVERDUE',
          reason: null,
          since: '2026-01-01T00:03:00Z',
          waitId: null,
        },
      }),
    ).toBe('2026-01-01T00:04:00Z');
    expect(latestAgentChangeAt({ agentId: 'a-1' })).toBeNull();
  });

  it('lazy mode fires zero HTTP calls on mount for inactive agents and fetches AGENT_DETAIL only on popover open (qits-6103)', async () => {
    const agentId = idIn(STANDING);
    const fixture = TestBed.createComponent(AgentName);
    fixture.componentRef.setInput('name', 'adhoc-red-fox');
    fixture.componentRef.setInput('agentId', agentId);
    fixture.componentRef.setInput('lazy', true);
    fixture.detectChanges();
    await settle();

    const element = fixture.nativeElement as HTMLElement;
    const trigger = element.querySelector<HTMLButtonElement>('button.app-agent-trigger');
    expect(trigger?.textContent?.trim()).toBe('adhoc-red-fox');
    http.expectNone(`/workspaces/api/agents/${agentId}`);

    trigger!.click();
    fixture.detectChanges();
    await settle();

    http.expectOne(`/workspaces/api/agents/${agentId}`).flush({
      ...recorded(STANDING),
      agentId,
      name: 'adhoc-red-fox',
      displayName: 'Ad hoc 4',
    });
    await settle();
    fixture.detectChanges();

    expect(trigger?.textContent?.trim()).toBe('Ad hoc 4');
    expect(element.querySelector('.app-agent-panel')?.textContent).toContain('adhoc-red-fox');
  });

  it('resolveByName matches ACTIVE agents in memory with zero HTTP calls and leaves humans plain text (qits-6103)', async () => {
    TestBed.resetTestingModule();
    configure(true);

    const activeAgents = TestBed.inject(ActiveAgents);
    TestBed.tick();
    await settle();
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
      agents: [
        {
          agentId: 'a-worker-40',
          name: 'worker-40',
          displayName: null,
          harness: 'CLAUDE',
          state: 'ACTIVE',
          runState: 'RUNNING',
          activity: 'BUSY',
        },
      ],
    });
    await settle();
    TestBed.tick();
    expect(activeAgents.agents()).toHaveLength(1);

    const activeFixture = TestBed.createComponent(AgentName);
    activeFixture.componentRef.setInput('name', 'worker-40');
    activeFixture.componentRef.setInput('resolveByName', true);
    activeFixture.detectChanges();
    await settle();
    const activeEl = activeFixture.nativeElement as HTMLElement;
    const trigger = activeEl.querySelector<HTMLButtonElement>('button.app-agent-trigger');
    expect(trigger?.textContent?.trim()).toBe('worker-40');
    trigger!.click();
    activeFixture.detectChanges();
    expect(
      activeEl.querySelector<HTMLAnchorElement>('a.app-agent-card-link')?.getAttribute('href'),
    ).toBe('/agents/a-worker-40');
    http.expectNone('/workspaces/api/agents/a-worker-40');

    const humanFixture = TestBed.createComponent(AgentName);
    humanFixture.componentRef.setInput('name', 'dana.weber');
    humanFixture.componentRef.setInput('resolveByName', true);
    humanFixture.detectChanges();
    await settle();
    const humanEl = humanFixture.nativeElement as HTMLElement;
    expect(humanEl.textContent?.trim()).toBe('dana.weber');
    expect(humanEl.querySelector('button.app-agent-trigger')).toBeNull();
  });

  it('uses an explicit [link] exit override on the popover card link (qits-6103)', async () => {
    const custom = TestBed.runInInjectionContext(() =>
      outcomes('open-replacement-agent', { open: exit('agents/:agentId') }),
    );
    const fixture = TestBed.createComponent(AgentName);
    fixture.componentRef.setInput('name', 'worker-9');
    fixture.componentRef.setInput('agentId', 'a-rep');
    fixture.componentRef.setInput('lazy', true);
    fixture.componentRef.setInput('link', { exit: custom.open, params: { agentId: 'a-rep' } });
    fixture.detectChanges();
    await settle();

    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('button.app-agent-trigger')!.click();
    fixture.detectChanges();
    await settle();
    http
      .expectOne('/workspaces/api/agents/a-rep')
      .flush({ ...recorded(STANDING), agentId: 'a-rep' });
    await settle();
    fixture.detectChanges();

    const cardLink = el.querySelector<HTMLAnchorElement>('a.app-agent-card-link');
    expect(cardLink?.getAttribute('href')).toBe('/agents/a-rep');
    expect(cardLink?.getAttribute('data-qits-outcome')).toBe('open-replacement-agent:open');
  });
});
