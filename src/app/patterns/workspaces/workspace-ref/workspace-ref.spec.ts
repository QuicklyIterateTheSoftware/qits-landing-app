import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import { DomainEvents } from '$core/events/domain-events';
import type { RefLink } from '$core/refs/ref-kinds';
import type { WorkspaceBrief } from '$core/workspaces/workspace-previews';
import { workspacesGoldenMaster } from '../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../testing/live-release';
import { WorkspaceRef } from './workspace-ref';

const SLOT = 'a workspace slot hosting agents';
const settle = () => new Promise((resolve) => setTimeout(resolve));

@Component({
  imports: [WorkspaceRef],
  template: `
    <div (click)="parentClicks.set(parentClicks() + 1)">
      <app-workspace-ref
        [slotId]="slotId()"
        [workspaceId]="workspaceId()"
        [label]="label()"
        [slot]="slot()"
        [link]="link()"
      />
    </div>
    <button type="button" id="outside">Outside</button>
  `,
})
class Host {
  readonly slotId = signal<number | undefined>(undefined);
  readonly workspaceId = signal<string | undefined>(undefined);
  readonly label = signal<string | undefined>(undefined);
  readonly slot = signal<WorkspaceBrief | undefined>(undefined);
  readonly link = signal<RefLink | undefined>(undefined);
  readonly parentClicks = signal(0);
}

describe('WorkspaceRef', () => {
  let http: HttpTestingController;

  function configure(options: { withEvents?: boolean } = {}) {
    const live = new FakeLiveStreams();
    live.exist = false;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        live.provider,
        provideHeyApiClient(workspacesClient),
        ...(options.withEvents
          ? [
              { provide: DomainEvents, useValue: { on: () => NEVER } },
              { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
            ]
          : []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => {
    try {
      http?.verify();
    } finally {
      TestBed.resetTestingModule();
    }
  });

  it('renders plain text when neither slotId nor a numeric workspaceId is valid', () => {
    configure();
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.workspaceId.set('ws-proof');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-workspace-ref button')).toBeNull();
    expect(el.querySelector('app-workspace-ref')?.textContent?.trim()).toBe('ws-proof');
  });

  it('uses provided [slot] with zero HTTP requests and displays status, project/repo, placement, daemon, and active agents', async () => {
    configure({ withEvents: true });
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.slotId.set(1000178);
    fixture.componentInstance.slot.set({
      id: 1000178,
      workspaceId: 'ws-1000178',
      projectSlug: 'qits',
      repository: 'qits-landing-app',
      runtimeStatus: 'RUNNING',
      placement: 'TARGET',
      home: 'nodes',
      node: 'ws-proof',
      admin: true,
      daemonVersion: '2026.1231.1',
      daemonOutdated: true,
      runtimeError: null,
    });
    fixture.detectChanges();
    await settle();
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
      agents: [
        {
          agentId: 'a-1',
          workspaceRowId: 1000178,
          entityId: 'qits-6106',
          sessionName: '1/2 qits-6106 Workspace popover',
          harness: 'AGY',
          activity: 'BUSY',
          phase: 'READY',
        },
      ],
    });
    await settle();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Closed: no popover panel or exit link in DOM.
    expect(el.querySelector('[popover]')).toBeNull();
    expect(el.querySelector('a')).toBeNull();

    const trigger = el.querySelector<HTMLButtonElement>('app-workspace-ref button')!;
    expect(trigger.textContent?.trim()).toBe('ws-1000178');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    // Click pins open without bubbling to parent or firing getWorkspace.
    trigger.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.parentClicks()).toBe(0);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const panel = el.querySelector<HTMLElement>('[popover]')!;
    expect(panel).not.toBeNull();
    const link = panel.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/workspaces/1000178');
    expect(link.getAttribute('data-qits-outcome')).toBe('open-workspace-ref:workspace');
    expect(link.textContent?.trim()).toBe('ws-1000178');

    const panelText = panel.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    expect(panelText).toContain('running');
    expect(panelText).toContain('admin');
    expect(panelText).toContain('daemon outdated');
    expect(panelText).toContain('qits / qits-landing-app');
    expect(panelText).toContain('on node ws-proof');
    expect(panelText).toContain('daemon 2026.1231.1');
    expect(panelText).toContain('Active agents (1)');
    expect(panelText).toContain('1/2 qits-6106 Workspace popover');
    expect(panelText).toContain('qits-6106');
    expect(panelText).toContain('Antigravity · Working');

    // Second click closes.
    trigger.click();
    fixture.detectChanges();
    expect(el.querySelector('[popover]')).toBeNull();
  });

  it('deduplicates equal projectSlug and repository and shows ad-hoc host + runtimeError', () => {
    configure();
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.workspaceId.set('ws-55');
    fixture.componentInstance.slot.set({
      id: 55,
      workspaceId: 'ws-55',
      projectSlug: 'qits',
      repository: 'qits',
      runtimeStatus: 'FAILED',
      adhoc: true,
      host: 'dev-laptop',
      runtimeError: 'Container exited with code 137',
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('app-workspace-ref button')!.click();
    fixture.detectChanges();

    const text = el.querySelector('[popover]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    expect(text).toContain('qits');
    expect(text).not.toContain('qits / qits');
    expect(text).toContain('on its leader’s machine, uses no slot (dev-laptop)');
    expect(text).toContain('Container exited with code 137');
    expect(text).toContain('No active agents');
  });

  it('fetches lazily only on open and handles loading, 404, and error + retry states', async () => {
    configure();
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.slotId.set(42);
    fixture.detectChanges();
    http.expectNone('/workspaces/api/workspaces/42');

    const el = fixture.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('app-workspace-ref button')!;
    trigger.click();
    fixture.detectChanges();
    expect(el.querySelector('[popover]')?.textContent).toContain('Loading workspace…');
    await settle();

    http.expectOne('/workspaces/api/workspaces/42').flush(null, {
      status: 500,
      statusText: 'Server Error',
    });
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[popover]')?.textContent).toContain(
      'Could not load workspace details.',
    );

    const retry = [...el.querySelectorAll('[popover] button')].find(
      (b) => b.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement;
    retry.click();
    fixture.detectChanges();
    expect(el.querySelector('[popover]')?.textContent).toContain('Loading workspace…');
    await settle();

    http
      .expectOne('/workspaces/api/workspaces/42')
      .flush(workspacesGoldenMaster(SLOT, 'getWorkspace'));
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[popover]')?.textContent).toContain('contract-qits / invoices');

    // Separate slot with 404.
    fixture.componentInstance.slotId.set(404);
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('app-workspace-ref button')!.click();
    // Since it was already pinned, first click closes and second opens & fetches 404.
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('app-workspace-ref button')!.click();
    fixture.detectChanges();
    await settle();
    http.expectOne('/workspaces/api/workspaces/404').flush(null, {
      status: 404,
      statusText: 'Not Found',
    });
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[popover]')?.textContent).toContain(
      'Workspace is no longer active or was removed.',
    );
  });

  it('closes on Escape (returning focus to trigger) and on outside pointerdown', () => {
    configure();
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.slotId.set(1);
    fixture.componentInstance.slot.set({ id: 1, workspaceId: 'ws-1', runtimeStatus: 'RUNNING' });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('app-workspace-ref button')!;
    trigger.click();
    fixture.detectChanges();
    const link = el.querySelector<HTMLAnchorElement>('[popover] a')!;
    link.focus();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('[popover]')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Reopen and dismiss via outside pointerdown.
    trigger.click();
    fixture.detectChanges();
    expect(el.querySelector('[popover]')).not.toBeNull();
    el.querySelector('#outside')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('[popover]')).toBeNull();
  });
});
