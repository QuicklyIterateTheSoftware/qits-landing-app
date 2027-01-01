import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS, exit, outcomes } from '@qits/angular';
import { NEVER } from 'rxjs';
import { onTestFinished, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { client as idpClient } from '../../../api/idp/client.gen';
import { provideHeyApiClient as provideIdpClient } from '../../../api/idp/client/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import { ActiveAgents } from '$core/workspaces/active-agents';
import { EVENT_SOURCE } from '$core/events/domain-events';
import { answerActingAgents } from '../../../../testing/browser/acting-agents';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { AgentName } from './agent-name';

const settle = () => new Promise((resolve) => setTimeout(resolve));

@Component({
  imports: [AgentName],
  host: { class: 'block p-8 pb-64' },
  template: `<p data-outside>Outside area</p>
    <p>
      <app-agent-name [name]="activeName" [agentId]="activeId" />,
      <app-agent-name [name]="standingName" [agentId]="standingId" />,
      <app-agent-name [name]="lazyName" [agentId]="lazyId" [lazy]="true" />,
      <app-agent-name [name]="byName" [resolveByName]="true" />,
      <app-agent-name [name]="humanName" [resolveByName]="true" />,
      <app-agent-name
        [name]="customName"
        [agentId]="standingId"
        [lazy]="true"
        [link]="{ exit: custom.open, params: { agentId: standingId } }"
      />
    </p>`,
})
class Host {
  readonly custom = outcomes('open-replacement-agent', { open: exit('agents/:agentId') });
  readonly activeId = '00000000-0000-4000-8000-0000000000a1';
  readonly activeName = 'tok-workspace-agent-00000000-0000-4000-sHaoh_5sgQq4iNj6TLG3lg';
  readonly standingId = '00000000-0000-4000-8000-0000000000a0';
  readonly standingName = 'tok-project-agent-contract-developer';
  readonly lazyId = '00000000-0000-4000-8000-0000000000a9';
  readonly lazyName = 'worker-99';
  readonly byName = 'adhoc-named';
  readonly humanName = 'dana.weber';
  readonly customName = 'replacement-bot';
}

describe('AgentName (Chromium interactions)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'agents/:agentId', component: Host }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
        provideIdpClient(idpClient),
        {
          provide: EVENT_SOURCE,
          useValue: () => ({ onmessage: null, onerror: null, readyState: 0, close: () => {} }),
        },
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function mountWithActiveAgents() {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T00:05:00Z') });
    onTestFinished(() => void vi.useRealTimers());

    // Pre-load ActiveAgents just as Shell does in production.
    const activeAgents = TestBed.inject(ActiveAgents);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await settle();
    TestBed.tick();
    await settle();

    http
      .expectOne('/workspaces/api/agents?state=ACTIVE')
      .flush(
        await goldenMaster('an agent whose workspace is starting', 'listAgents', 'qits-workspaces'),
      );
    await answerActingAgents(http);
    await settle();
    fixture.detectChanges();
    await settle();

    expect(activeAgents.agents()).toHaveLength(1);
    const element = fixture.nativeElement as HTMLElement;
    const view = page.elementLocator(element);
    return { fixture, element, view };
  }

  it('opens on hover, pins on click, resolves active agent with zero extra HTTP calls, and closes on Escape or outside click', async () => {
    const { fixture, element, view } = await mountWithActiveAgents();
    const activeTrigger = view.getByRole('button', {
      name: "contract-00000001-9's agent",
      exact: true,
    });
    const activeCard = view.getByRole('group', {
      name: "contract-00000001-9's agent",
      exact: true,
    });

    // Hover opens the InfoCard with ZERO extra `getAgent` calls.
    await userEvent.hover(activeTrigger);
    fixture.detectChanges();
    await expect.element(activeCard).toBeVisible();
    await expect.element(activeCard).toMatchTextContent('Waiting');
    await expect.element(activeCard).toMatchTextContent('5m ago');
    await expect
      .element(activeCard)
      .toMatchTextContent('Waits on release-request 00000000-0000-4000-8000-0000000000c1');
    http.expectNone('/workspaces/api/agents/00000000-0000-4000-8000-0000000000a1');

    // Moving pointer away closes unpinned hover popover.
    await commands.parkPointer();
    fixture.detectChanges();
    expect(element.querySelector('.app-agent-panel')).toBeNull();

    // Clicking pins it open even after moving pointer away.
    await activeTrigger.click();
    await commands.parkPointer();
    fixture.detectChanges();
    await expect.element(activeCard).toBeVisible();

    // Outside click dismisses it.
    await view.getByText('Outside area').click();
    fixture.detectChanges();
    expect(element.querySelector('.app-agent-panel')).toBeNull();

    // Clicking an agent absent from ActiveAgents lazily fetches AGENT_DETAIL, and Escape closes it.
    const standingTrigger = view.getByRole('button', { name: 'developer', exact: true });
    await standingTrigger.click();
    await settle();
    await answerActingAgents(http, ['standing']);
    await settle();
    fixture.detectChanges();
    const standingCard = view.getByRole('group', { name: 'developer', exact: true });
    await expect.element(standingCard).toBeVisible();
    await expect.element(standingCard).toMatchTextContent('Claude Code · standing · running');
    await expect.element(standingCard).toMatchTextContent('5m ago');

    await userEvent.keyboard('{Escape}');
    fixture.detectChanges();
    expect(element.querySelector('.app-agent-panel')).toBeNull();

    // Lazy trigger renders immediately with zero eager requests, and fetches AGENT_DETAIL only on open.
    http.expectNone('/workspaces/api/agents/00000000-0000-4000-8000-0000000000a9');
    const lazyTrigger = view.getByRole('button', { name: 'worker-99', exact: true });
    await expect.element(lazyTrigger).toBeVisible();
    await lazyTrigger.click();
    await settle();
    const standingDto = await goldenMaster(
      'a running standing agent',
      'getAgent',
      'qits-workspaces',
    );
    http
      .expectOne('/workspaces/api/agents/00000000-0000-4000-8000-0000000000a9')
      .flush(standingDto);
    await settle();
    fixture.detectChanges();
    await expect.element(view.getByRole('group', { name: 'developer', exact: true })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    fixture.detectChanges();

    // Human name with resolveByName stays plain text (not a button).
    expect(view.getByRole('button', { name: 'dana.weber', exact: true }).elements()).toEqual([]);

    // Custom [link] preserves its declared exit outcome inside the popover card.
    const customTrigger = view.getByRole('button', { name: 'replacement-bot', exact: true });
    await customTrigger.click();
    await settle();
    fixture.detectChanges();
    const customLink = element.querySelector<HTMLAnchorElement>(
      '.app-agent-panel a.app-agent-card-link',
    );
    expect(customLink?.getAttribute('data-qits-outcome')).toBe('open-replacement-agent:open');
    expect(customLink?.getAttribute('href')).toBe('/agents/00000000-0000-4000-8000-0000000000a0');
  });
});
