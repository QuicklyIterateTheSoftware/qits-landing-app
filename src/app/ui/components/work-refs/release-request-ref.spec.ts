import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { exit, outcomes, QITS_DOMAIN_EVENTS } from '@qits/angular';
import { EMPTY } from 'rxjs';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import type { ReleaseRequestEntry } from '$core/projects/projects.consumes';
import { SelectedProject } from '$core/projects/selected-project';
import type { RefLink } from '$core/refs/ref-kinds';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import {
  branchSource,
  listedRequest,
  mainSource,
  recordedRequest,
  releaseRequest,
  requestAwaitingApproval,
} from '../../../../testing/release-request';
import { QitsReleaseRequestRef } from './release-request-ref';

const settle = () => new Promise((resolve) => setTimeout(resolve));

@Component({
  imports: [QitsReleaseRequestRef],
  template: `<div (click)="parentClicks.set(parentClicks() + 1)">
    <qits-rr-ref [qualifiedId]="qualifiedId()" [label]="label()" [link]="link()" />
  </div>`,
})
class Host {
  readonly qualifiedId = input('qlaka-rr-32');
  readonly label = input<string | undefined>(undefined);
  readonly link = input<RefLink | undefined>(undefined);
  readonly parentClicks = signal(0);
}

describe('QitsReleaseRequestRef', () => {
  let http: HttpTestingController;
  let listed: ReturnType<typeof signal<readonly ReleaseRequestEntry[]>>;
  let selectedSlug: ReturnType<typeof signal<string | undefined>>;

  beforeEach(() => {
    listed = signal<readonly ReleaseRequestEntry[]>([]);
    selectedSlug = signal<string | undefined>('qits');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'releases/requests/:requestId', children: [] },
          { path: 'projects/:slug/components/:repo/release-requests/:requestId', children: [] },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => EMPTY } },
        { provide: ProjectReleaseRequests, useValue: { requests: listed } },
        { provide: SelectedProject, useValue: { slug: selectedSlug } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  function mount(props: { qualifiedId?: string; label?: string; link?: RefLink } = {}) {
    const fixture = TestBed.createComponent(Host);
    if (props.qualifiedId !== undefined) {
      fixture.componentRef.setInput('qualifiedId', props.qualifiedId);
    }
    if (props.label !== undefined) fixture.componentRef.setInput('label', props.label);
    if (props.link !== undefined) fixture.componentRef.setInput('link', props.link);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const trigger = () => element.querySelector<HTMLButtonElement>('button.qits-rr-ref')!;
    const panel = () => element.querySelector<HTMLElement>('.qits-rr-ref-panel');
    const tooltip = () => element.querySelector<HTMLElement>('[role="tooltip"]');
    return { fixture, element, trigger, panel, tooltip };
  }

  it('mounts no panel and makes zero HTTP calls on initial render', () => {
    const { trigger, panel } = mount({ qualifiedId: 'qlaka-rr-32' });
    expect(trigger().textContent?.trim()).toBe('qlaka-rr-32');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(trigger().getAttribute('aria-controls')).toBeNull();
    expect(trigger().getAttribute('aria-describedby')).toBeNull();
    expect(panel()).toBeNull();
    http.expectNone(() => true);
  });

  it('renders a custom label while linking by qualifiedId', () => {
    listed.set([listedRequest({ qualifiedId: 'qlaka-rr-32' })]);
    const { fixture, trigger, tooltip } = mount({
      qualifiedId: 'qlaka-rr-32',
      label: 'Release request qlaka-rr-32',
    });
    expect(trigger().textContent?.trim()).toBe('Release request qlaka-rr-32');
    trigger().click();
    fixture.detectChanges();
    expect(tooltip()?.querySelector('a.qits-rr-ref-link')?.textContent?.trim()).toBe('qlaka-rr-32');
  });

  it('opens on click without propagating to parent, toggles closed on second click, and loads lazily', async () => {
    const { fixture, trigger, panel, tooltip } = mount({ qualifiedId: 'qlaka-rr-32' });
    const req = requestAwaitingApproval({
      qualifiedId: 'qlaka-rr-32',
      projectSlug: 'nodes',
      repoName: 'qits-landing-app',
      updatedAt: '2026-01-01T00:00:00Z',
      sources: [
        mainSource(),
        branchSource('ticket/qits-1'),
        branchSource('ticket/qits-2'),
        branchSource('ticket/qits-3'),
        branchSource('ticket/qits-4'),
      ],
      participantDetails: [{ name: 'a-person', agentId: null }],
    });
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T02:00:00Z') });

    trigger().click();
    fixture.detectChanges();
    expect(fixture.componentInstance.parentClicks()).toBe(0);
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(trigger().getAttribute('aria-controls')).toBe(tooltip()?.id);
    expect(tooltip()?.textContent).toContain('Loading…');

    await settle();
    http.expectOne('/release/api/release-requests/qlaka-rr-32').flush({ request: req });
    await settle();
    fixture.detectChanges();

    const text = tooltip()?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    expect(text).toContain('qlaka-rr-32');
    expect(text).toContain('folded');
    expect(text).toContain('awaiting approval');
    expect(text).toContain('2h ago');
    expect(text).toContain('qits-landing-app');
    expect(text).toContain('· nodes');
    expect(text).toContain('qits-1, qits-2, qits-3 +1 more');
    expect(text).toContain('a-person');

    const link = tooltip()?.querySelector<HTMLAnchorElement>('a.qits-rr-ref-link');
    expect(link?.getAttribute('href')).toBe('/releases/requests/qlaka-rr-32');
    expect(link?.getAttribute('data-qits-outcome')).toBe('open-rr-ref:opened');

    // Second click closes and unmounts the panel.
    trigger().click();
    fixture.detectChanges();
    expect(panel()).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('preserves caller-provided exit link and omits cross-project indicator for same project', () => {
    const custom = TestBed.runInInjectionContext(() =>
      outcomes('open-related-repository-release-request', {
        queuedBehind: exit('projects/:slug/components/:repo/release-requests/:requestId'),
      }),
    );
    listed.set([
      listedRequest({
        qualifiedId: 'csa-rr-1',
        projectSlug: 'qits',
        repoName: 'contract-service',
        state: 'FINALIZED',
        version: '2026.1209.104500',
        approvalRequired: true,
        approvalState: 'APPROVED',
      }),
    ]);
    const { fixture, trigger, tooltip } = mount({
      qualifiedId: 'csa-rr-1',
      link: {
        exit: custom.queuedBehind,
        params: { slug: 'qits', repo: 'contract-service', requestId: 'csa-rr-1' },
      },
    });

    trigger().click();
    fixture.detectChanges();

    const link = tooltip()?.querySelector<HTMLAnchorElement>('a.qits-rr-ref-link');
    expect(link?.getAttribute('href')).toBe(
      '/projects/qits/components/contract-service/release-requests/csa-rr-1',
    );
    expect(link?.getAttribute('data-qits-outcome')).toBe(
      'open-related-repository-release-request:queuedBehind',
    );
    const text = tooltip()?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    expect(text).toContain('approved');
    expect(text).toContain('Released 2026.1209.104500');
    expect(text).not.toContain('· qits');
  });

  it('shows not-found message on 404 and error + Retry button on failure', async () => {
    const missing = mount({ qualifiedId: 'gone-rr-1' });
    missing.trigger().click();
    missing.fixture.detectChanges();
    await settle();
    http
      .expectOne('/release/api/release-requests/gone-rr-1')
      .flush(null, { status: 404, statusText: 'Not Found' });
    await settle();
    missing.fixture.detectChanges();
    expect(missing.tooltip()?.textContent).toContain('Release request not found.');

    const errored = mount({ qualifiedId: 'bad-rr-2' });
    errored.trigger().click();
    errored.fixture.detectChanges();
    await settle();
    http
      .expectOne('/release/api/release-requests/bad-rr-2')
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    errored.fixture.detectChanges();
    expect(errored.tooltip()?.textContent).toContain('Could not load release request.');

    const retry = errored.tooltip()?.querySelector<HTMLButtonElement>('button.qits-rr-ref-retry')!;
    expect(retry).not.toBeNull();
    retry.click();
    errored.fixture.detectChanges();
    expect(errored.fixture.componentInstance.parentClicks()).toBe(0);
    expect(errored.tooltip()?.textContent).toContain('Loading…');

    await settle();
    http
      .expectOne('/release/api/release-requests/bad-rr-2')
      .flush({ request: releaseRequest({ qualifiedId: 'bad-rr-2' }) });
    await settle();
    errored.fixture.detectChanges();
    expect(errored.tooltip()?.textContent).toContain('ready');
  });

  it('closes on Escape and returns focus to trigger when focus was inside the panel', () => {
    listed.set([listedRequest({ qualifiedId: 'csa-rr-1' })]);
    const { fixture, trigger, panel, tooltip } = mount({ qualifiedId: 'csa-rr-1' });
    document.body.append(fixture.nativeElement);
    try {
      trigger().click();
      fixture.detectChanges();
      const link = tooltip()!.querySelector<HTMLAnchorElement>('a.qits-rr-ref-link')!;
      link.focus();
      expect(document.activeElement).toBe(link);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(trigger());
    } finally {
      fixture.nativeElement.remove();
    }
  });

  it('shows active placement label when running or waiting, and attention headline when failed', () => {
    const running = recordedRequest('a mirrored release request building on release memory');
    listed.set([running]);
    const first = mount({ qualifiedId: running.qualifiedId });
    first.trigger().click();
    first.fixture.detectChanges();
    expect(first.tooltip()?.textContent).toContain('runs build/npm test');

    const failed = recordedRequest('a mirrored release request whose build failed');
    listed.set([
      {
        ...failed,
        qualifiedId: 'failed-rr-3',
        placement: {
          ...failed.placement,
          phase: null,
          step: null,
          wait: null,
          waitNode: null,
          detail: null,
        },
        approvalRequired: true,
        approvalState: 'DECLINED',
      },
    ]);
    const second = mount({ qualifiedId: 'failed-rr-3' });
    second.trigger().click();
    second.fixture.detectChanges();
    expect(second.tooltip()?.textContent).toContain('declined');
    expect(second.tooltip()?.textContent).toContain('Build — failed');
  });
});
