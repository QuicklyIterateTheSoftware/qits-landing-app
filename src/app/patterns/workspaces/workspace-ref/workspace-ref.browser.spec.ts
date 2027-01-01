import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import type { WorkspaceBrief } from '$core/workspaces/workspace-previews';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { WorkspaceRef } from './workspace-ref';

const TWO_PROJECTS = 'agents of two projects waiting';
const SLOTS = 'workspaces of two projects';
const HOSTING = 'a workspace slot hosting agents';
const NOW = new Date('2026-01-01T00:04:00Z');

@Component({ template: '' })
class SlotPageStub {}

@Component({
  imports: [WorkspaceRef],
  host: { class: 'block h-80 w-[32rem] p-6', 'data-testid': 'workspace-ref-host' },
  template: `
    <p class="m-0 text-sm text-fg">
      Workspace
      <app-workspace-ref [slotId]="slotId()" [label]="label()" [slot]="slot()" />
      hosts the active session.
    </p>
    <p id="outside" class="m-0 mt-40 text-sm text-fg-muted">Outside area</p>
  `,
})
class Host {
  readonly slotId = signal<number | undefined>(1);
  readonly label = signal<string | undefined>('ws-contract');
  readonly slot = signal<WorkspaceBrief | undefined>(undefined);
}

describe('WorkspaceRef (browser)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    history.replaceState(null, '', location.pathname + location.search);
  });

  afterEach(async () => {
    http?.verify();
    await commands.touch('cancel', 0, 0);
    await commands.parkPointer();
    vi.useRealTimers();
    history.replaceState(null, '', location.pathname + location.search);
  });

  function setup(options: { withEvents?: boolean } = {}) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'workspaces/:slotId', component: SlotPageStub }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
        ...(options.withEvents
          ? [
              {
                provide: EVENT_SOURCE,
                useValue: () => ({
                  onmessage: null,
                  onerror: null,
                  readyState: 0,
                  close: () => {},
                }),
              },
              { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
            ]
          : []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  async function tap(element: Element) {
    const rect = element.getBoundingClientRect();
    const at = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    await commands.touch('down', at.x, at.y);
    await commands.touch('up', at.x, at.y);
  }

  it('opens on hover/click with cached slot + live agents, navigates via open-workspace-ref:workspace, and renders screenshot', async () => {
    setup({ withEvents: true });
    const slots = await goldenMaster(SLOTS, 'listWorkspaces', 'qits-workspaces');
    const agents = await goldenMaster(TWO_PROJECTS, 'listAgents', 'qits-workspaces');
    const cached = slots.entries[0].workspace as WorkspaceBrief;

    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.slotId.set(cached.id);
    fixture.componentInstance.label.set(cached.workspaceId);
    fixture.componentInstance.slot.set(cached);
    fixture.detectChanges();

    await expect
      .poll(() => http.match('/workspaces/api/agents?state=ACTIVE').map((req) => req.flush(agents)))
      .toHaveLength(1);
    fixture.detectChanges();

    const view = page.getByTestId('workspace-ref-host');
    const trigger = view.getByRole('button', { name: 'ws-contract', exact: true });
    await expect.element(trigger).toBeVisible();
    await expect.element(trigger).toHaveAttribute('aria-expanded', 'false');

    // Hover opens the popover with zero getWorkspace requests.
    await userEvent.hover(trigger);
    const region = view.getByRole('region', { name: 'Workspace ws-contract' });
    await expect.element(region).toBeVisible();
    await expect.element(region).toMatchTextContent('Active agents (1)');
    await expect.element(region).toMatchTextContent('contract-qits');
    http.expectNone('/workspaces/api/workspaces/1');

    // Leaving hover closes an unpinned popover.
    await commands.parkPointer();
    await expect.element(region).not.toBeInTheDocument();

    // Clicking pins the popover open (never navigates on trigger click).
    const before = location.href;
    await userEvent.click(trigger);
    await expect.element(region).toBeVisible();
    expect(location.href).toBe(before);
    await commands.parkPointer();
    await expect.element(region).toBeVisible();

    const link = region.getByRole('link', { name: 'ws-contract', exact: true });
    await expect.element(link).toHaveAttribute('href', '/workspaces/1');
    await expect.element(link).toHaveAttribute('data-qits-outcome', 'open-workspace-ref:workspace');
    await expect.element(view).toMatchScreenshot('open', { kind: 'DATA' });

    // Following the link inside the popover navigates and records the default exit.
    await userEvent.click(link);
    await expect
      .poll(() => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`))
      .toEqual(['open-workspace-ref:workspace']);
    expect(TestBed.inject(Router).url).toBe('/workspaces/1');
  });

  it('supports keyboard focus, Escape dismiss, mobile tap, and outside dismiss', async () => {
    setup();
    const slots = await goldenMaster(SLOTS, 'listWorkspaces', 'qits-workspaces');
    const cached = slots.entries[0].workspace as WorkspaceBrief;

    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.slotId.set(cached.id);
    fixture.componentInstance.label.set(cached.workspaceId);
    fixture.componentInstance.slot.set(cached);
    fixture.detectChanges();

    const view = page.getByTestId('workspace-ref-host');
    const trigger = view.getByRole('button', { name: 'ws-contract', exact: true });
    const region = view.getByRole('region', { name: 'Workspace ws-contract' });

    // Keyboard focus opens the popover and moving focus to the link keeps it open.
    trigger.element().focus();
    await expect.element(region).toBeVisible();
    const link = region.getByRole('link', { name: 'ws-contract', exact: true });
    link.element().focus();
    await expect.element(region).toBeVisible();

    // Escape closes and returns focus to trigger without reopening.
    await userEvent.keyboard('{Escape}');
    await expect.element(region).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger.element());

    // Mobile tap opens without navigating; outside tap dismisses.
    await tap(trigger.element());
    await expect.element(region).toBeVisible();
    await tap(document.querySelector('#outside')!);
    await expect.element(region).not.toBeInTheDocument();
  });

  it('fetches lazily on open and renders error + Retry recovery and 404 states', async () => {
    setup();
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.slotId.set(1);
    fixture.componentInstance.label.set('ws-1');
    fixture.detectChanges();

    http.expectNone('/workspaces/api/workspaces/1');
    const view = page.getByTestId('workspace-ref-host');
    const trigger = view.getByRole('button', { name: 'ws-1', exact: true });

    await userEvent.click(trigger);
    await expect.element(view.getByText('Loading workspace…')).toBeVisible();
    http
      .expectOne('/workspaces/api/workspaces/1')
      .flush(null, { status: 500, statusText: 'Server Error' });
    await expect.element(view.getByText('Could not load workspace details.')).toBeVisible();

    await userEvent.click(view.getByRole('button', { name: 'Retry', exact: true }));
    http
      .expectOne('/workspaces/api/workspaces/1')
      .flush(await goldenMaster(HOSTING, 'getWorkspace', 'qits-workspaces'));
    await expect.element(view.getByText('contract-qits / invoices')).toBeVisible();

    // Dismiss and open a 404 slot.
    await userEvent.keyboard('{Escape}');
    fixture.componentInstance.slotId.set(404);
    fixture.componentInstance.label.set('ws-404');
    fixture.detectChanges();
    await userEvent.click(view.getByRole('button', { name: 'ws-404', exact: true }));
    http
      .expectOne('/workspaces/api/workspaces/404')
      .flush(null, { status: 404, statusText: 'Not Found' });
    await expect
      .element(view.getByText('Workspace is no longer active or was removed.'))
      .toBeVisible();
  });
});
