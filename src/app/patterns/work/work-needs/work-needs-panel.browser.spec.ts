import { Component, computed, inject } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { SelectedWork } from '$core/work/selected-work';
import { openRecordedWork, routedQualifiedId } from '../../../../testing/browser/recorded-work';
import { releaseRequestAnswer } from '../../../../testing/browser/release-requests';
import { WorkNeedsPanel } from './work-needs-panel';

/**
 * Screenshots of a work item's Needs panel (epic qits-1899), 40rem wide, on qits-projects' "a
 * ticket that needs another" (recorded from 2026.1106.140436 on): the item is the one the URL
 * names in the project's work (`recorded-work.ts`), its needs as the work list carries them. Its
 * READY_FOR_DEV ticket needs another ticket at VERIFIED, now REFINED, not met; the ticket it needs
 * needs nothing. The needs that are no work items are of "a ticket that waits for a release"
 * (qits-5194).
 */
@Component({
  imports: [WorkNeedsPanel],
  host: { class: 'block w-[40rem] p-4' },
  template: `
    @if (entry(); as entry) {
      <app-work-needs-panel [qualifiedId]="entry.qualifiedId ?? ''" [needs]="entry.needs ?? []" />
    }
  `,
})
class OneItem {
  private readonly work = inject(SelectedWork);
  private readonly qualifiedId = routedQualifiedId();
  readonly entry = computed(() =>
    this.work.entries().find((e) => e.qualifiedId === this.qualifiedId),
  );
}

const NEEDS = 'a ticket that needs another';
const RELEASE_NEEDS = 'a ticket that waits for a release';

describe('WorkNeedsPanel (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'work/:view/:qualifiedId', component: OneItem },
          { path: 'releases/requests/:requestId', children: [] },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function shown(qualifiedId: string, state = NEEDS) {
    const { element, harness } = await openRecordedWork(http, 'needs', qualifiedId, state);
    const locator = page.elementLocator(element);
    await expect.element(locator.getByRole('heading', { name: 'Needs' })).toBeVisible();
    return { locator, harness };
  }

  it('a need not met: the item linked, the status it needs, where it is now', async () => {
    const { locator } = await shown('contract-00000001-2');
    await expect
      .element(locator.getByRole('link', { name: 'Ticket: contract-00000001-1' }))
      .toBeVisible();
    await expect.element(locator).toMatchTextContent('at verified');
    await expect.element(locator).toMatchTextContent('(now refined)');
    await expect.element(locator).toMatchTextContent('not met');
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('panel', { kind: 'DATA' });
  });

  it('needs that are no work items: a branch, a date, a request, a withdrawn one', async () => {
    const { locator } = await shown('contract-00000001-1', RELEASE_NEEDS);
    await expect
      .element(locator)
      .toMatchTextContent('ticket/contract-9 in contract-00000001/contract-service');
    await expect.element(locator).toMatchTextContent('can no longer be met');
    expect(locator.element().querySelectorAll('qits-rr-ref button').length).toBeGreaterThan(0);
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('panel-kinds', { kind: 'DATA' });
  });

  it('opens a release request need popover and navigates via open-rr-ref:opened', async () => {
    const { locator, harness } = await shown('contract-00000001-1', RELEASE_NEEDS);
    const trigger = locator.element().querySelector<HTMLButtonElement>('qits-rr-ref button')!;
    const qualifiedId = trigger.textContent!.trim();
    const recorded = await releaseRequestAnswer('awaitingApproval');
    await userEvent.click(page.elementLocator(trigger));
    await expect
      .poll(() =>
        http
          .match(`/release/api/release-requests/${qualifiedId}`)
          .map((call) => call.flush(recorded)),
      )
      .toHaveLength(1);
    harness.fixture.detectChanges();
    const tooltip = locator.getByRole('tooltip');
    await expect.element(tooltip).toBeVisible();
    await userEvent.click(tooltip.getByRole('link', { name: qualifiedId, exact: true }));
    await expect
      .poll(() => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`))
      .toEqual(['open-rr-ref:opened']);
    expect(TestBed.inject(Router).url).toBe(`/releases/requests/${qualifiedId}`);
  });

  it('an item that needs nothing', async () => {
    const { locator } = await shown('contract-00000001-1');
    await expect.element(locator).toMatchTextContent('It needs nothing else.');
    await expect.element(locator).toMatchScreenshot('panel-empty', { kind: 'NO_DATA' });
  });

  it('adding a need: the item and the status to pick', async () => {
    const { locator, harness } = await shown('contract-00000001-2');
    await userEvent.click(locator.getByRole('button', { name: 'Add a need' }));
    harness.fixture.detectChanges();
    await userEvent.fill(
      locator.getByRole('textbox', { name: 'Needed item' }),
      'contract-00000001-3',
    );
    await expect
      .element(locator.getByRole('combobox', { name: 'Needed status' }))
      .toHaveValue('VERIFIED');
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('panel-adding', { kind: 'DATA' });
  });
});
