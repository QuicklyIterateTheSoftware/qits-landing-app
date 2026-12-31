import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { EMPTY } from 'rxjs';
import { commands, page, userEvent } from 'vitest/browser';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import type { ReleaseRequestEntry } from '$core/projects/projects.consumes';
import { SelectedProject } from '$core/projects/selected-project';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import {
  projectReleaseRequests,
  releaseRequestAnswer,
} from '../../../../testing/browser/release-requests';
import { QitsReleaseRequestRef } from './release-request-ref';

const NOW = new Date('2026-01-01T02:00:00Z');
const settle = () => new Promise((resolve) => setTimeout(resolve));

@Component({ template: '' })
class PageStub {}

@Component({
  imports: [QitsReleaseRequestRef],
  host: { 'data-testid': 'rr-ref-host', class: 'block h-72 w-[36rem] p-4' },
  template: `
    <p class="m-0 text-sm text-fg" (click)="parentClicks.set(parentClicks() + 1)">
      Blocked behind <qits-rr-ref [qualifiedId]="qualifiedId()" /> until it lands.
    </p>
    <p id="outside" class="m-0 mt-36 text-sm text-fg-muted">Outside area</p>
  `,
})
class Host {
  readonly qualifiedId = signal('csa-rr-2');
  readonly parentClicks = signal(0);
}

describe('QitsReleaseRequestRef (browser)', () => {
  let http: HttpTestingController;
  let listed: ReturnType<typeof signal<readonly ReleaseRequestEntry[]>>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    listed = signal<readonly ReleaseRequestEntry[]>([]);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'releases/requests/:requestId', component: PageStub }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => EMPTY } },
        { provide: ProjectReleaseRequests, useValue: { requests: listed } },
        { provide: SelectedProject, useValue: { slug: signal('other-project') } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    history.replaceState(null, '', location.pathname + location.search);
  });

  afterEach(async () => {
    await commands.parkPointer();
    vi.useRealTimers();
    http.verify();
    history.replaceState(null, '', location.pathname + location.search);
  });

  function mount(qualifiedId = 'csa-rr-2') {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.qualifiedId.set(qualifiedId);
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    const trigger = view.getByRole('button', { name: qualifiedId, exact: true });
    return { fixture, view, trigger };
  }

  it('opens on hover, loads lazily via getReleaseRequestByRef, and navigates via the popover link', async () => {
    const recorded = await releaseRequestAnswer('awaitingApproval');
    const id = recorded.request.qualifiedId;
    const { fixture, view, trigger } = mount(id);

    // Zero HTTP requests on initial render.
    http.expectNone(() => true);
    await expect.element(trigger).toHaveAttribute('aria-expanded', 'false');

    await userEvent.hover(trigger);
    await expect.element(view.getByRole('tooltip')).toBeVisible();
    await expect.element(view.getByRole('tooltip')).toMatchTextContent('Loading…');

    await settle();
    http.expectOne(`/release/api/release-requests/${id}`).flush(recorded);
    await settle();
    fixture.detectChanges();

    const tooltip = view.getByRole('tooltip');
    await expect.element(tooltip).toMatchTextContent('awaiting approval');
    await expect.element(tooltip).toMatchTextContent(recorded.request.repoName ?? '');
    await expect.element(tooltip).toMatchTextContent(`· ${recorded.request.projectSlug}`);
    await expect.element(view).toMatchScreenshot('rr-ref-open', { kind: 'DATA' });

    const link = tooltip.getByRole('link', { name: id, exact: true });
    await expect.element(link).toHaveAttribute('data-qits-outcome', 'open-rr-ref:opened');
    await userEvent.click(link);
    await expect
      .poll(() => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`))
      .toEqual(['open-rr-ref:opened']);
    expect(TestBed.inject(Router).url).toBe(`/releases/requests/${id}`);
  });

  it('resolves from ProjectReleaseRequests fast path with zero HTTP calls, pins on click, and closes on Escape/outside click', async () => {
    const frozen = await projectReleaseRequests('frozen');
    listed.set(frozen.requests as unknown as readonly ReleaseRequestEntry[]);
    const id = frozen.requests[0].qualifiedId;
    const { fixture, view, trigger } = mount(id);

    const before = location.href;
    await userEvent.click(trigger);
    expect(fixture.componentInstance.parentClicks()).toBe(0);
    expect(location.href).toBe(before);
    http.expectNone(() => true);

    const tooltip = view.getByRole('tooltip');
    await expect.element(tooltip).toBeVisible();
    // Moving pointer away keeps pinned popover open.
    await commands.parkPointer();
    await expect.element(tooltip).toBeVisible();

    // Outside click dismisses it.
    await userEvent.click(view.getByText('Outside area'));
    await expect.element(tooltip).not.toBeInTheDocument();

    // Keyboard focus opens it; Escape closes it and restores focus if inside panel.
    await userEvent.click(trigger);
    await expect.element(tooltip).toBeVisible();
    (tooltip.getByRole('link', { name: id }).element() as HTMLElement).focus();
    await userEvent.keyboard('{Escape}');
    await expect.element(tooltip).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
  });

  it('shows Loading…, Not Found (404), and Error + Retry states', async () => {
    const recorded = await releaseRequestAnswer('released');
    const missingId = 'missing-rr-99';
    const { fixture: f1, view: v1, trigger: t1 } = mount(missingId);
    await userEvent.click(t1);
    await expect.element(v1.getByRole('tooltip')).toMatchTextContent('Loading…');
    await expect.element(v1).toMatchScreenshot('rr-ref-loading', { kind: 'PENDING' });

    await settle();
    http
      .expectOne(`/release/api/release-requests/${missingId}`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    await settle();
    f1.detectChanges();
    await expect.element(v1.getByRole('tooltip')).toMatchTextContent('Release request not found.');
    await expect.element(v1).toMatchScreenshot('rr-ref-not-found', { kind: 'ERROR' });
    f1.destroy();

    const flakyId = 'flaky-rr-500';
    const { fixture: f2, view: v2, trigger: t2 } = mount(flakyId);
    await userEvent.click(t2);
    await settle();
    http
      .expectOne(`/release/api/release-requests/${flakyId}`)
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    f2.detectChanges();
    await expect
      .element(v2.getByRole('tooltip'))
      .toMatchTextContent('Could not load release request.');
    await expect.element(v2).toMatchScreenshot('rr-ref-error', { kind: 'ERROR' });

    await userEvent.click(v2.getByRole('tooltip').getByRole('button', { name: 'Retry' }));
    await settle();
    http.expectOne(`/release/api/release-requests/${flakyId}`).flush(recorded);
    await settle();
    f2.detectChanges();
    await expect
      .element(v2.getByRole('tooltip'))
      .toMatchTextContent(`Released ${recorded.request.version}`);
  });
});
