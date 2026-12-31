import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import type { ReleaseRequestContractChangesDto } from '../../../api/release';
import { releaseGoldenMasters } from '../../../../testing/golden-masters';
import { releaseRequest } from '../../../../testing/release-request';
import { releaseUrl } from '../../../../testing/release-url';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import { ReleaseContracts } from './release-contracts';

const recorded = releaseGoldenMasters.body<ReleaseRequestContractChangesDto>(
  'a release request that changes the contracts of its repository',
  'getReleaseRequestContractChanges',
);
const request = releaseRequest();
const url = releaseUrl(request, '/changes/contracts');

/** Every answer is qits-release's recording, some with a field changed for what it does not record. */
describe('ReleaseContracts', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
        { provide: ProjectReleaseRequests, useValue: { requests: () => [] } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const words = (node: Element | null | undefined) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  async function render() {
    const fixture = TestBed.createComponent(ReleaseContracts);
    fixture.componentRef.setInput('request', request);
    fixture.componentRef.setInput('slug', 'contract');
    const settle = async () => {
      for (let round = 0; round < 3; round++) {
        TestBed.tick();
        await new Promise((resolve) => setTimeout(resolve));
      }
    };
    await settle();
    const answer = async (body: ReleaseRequestContractChangesDto) => {
      http.expectOne(url).flush(body);
      await settle();
    };
    return { element: fixture.nativeElement as HTMLElement, fixture, settle, answer };
  }

  it('lists the provider states and the pacts, what is gone first, each pact linked', async () => {
    const { element, answer } = await render();
    await answer(recorded);
    expect(words(element.querySelector('[data-removed-states]'))).toBe('Removed (1)a closed day');
    expect(words(element.querySelector('[data-new-states]'))).toBe('New (1)a holiday');
    const pacts = [...element.querySelectorAll('[data-pact]')];
    expect(pacts.map((pact) => words(pact.querySelector('div')))).toEqual([
      'REMOVEDwith mail-service1 interaction before, none now',
      'CHANGEDwith bookings-service3 interactions before, 3 now: 1 removed, 1 changed, 1 new',
      'NEWwith calendar-service2 interactions, none before',
    ]);
    expect([...pacts[1].querySelectorAll('app-state-names')].map(words)).toEqual([
      'Provider states no longer asked for (1)a free week',
      'Provider states now asked for (1)a free day',
    ]);
    const link = new URL(pacts[0].querySelector('a')!.href);
    expect(Object.fromEntries(link.searchParams)).toEqual({
      tab: 'changes',
      path: 'pacts/contract-suite-app_mail-service.json',
    });
    expect(element.textContent).toContain('Compared with 2026.1208.170000');
  });

  it('folds many names, counts those not named, and draws names as text', async () => {
    const { element, answer } = await render();
    const added = ['a <b>day</b>', ...Array.from({ length: 8 }, (_, at) => `state ${at}`)];
    await answer({
      ...recorded,
      pacts: [{ ...recorded.pacts[0], consumer: 'another-app' }],
      providerStates: { added, removed: [], addedTotal: 40, removedTotal: 0 },
      base: '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
      baseTag: null,
      state: 'INCOMPLETE',
      leftOut: [{ path: null, reason: 'CHANGES_CUT' }],
      leftOutTotal: 3,
    });
    const states = element.querySelector('[data-new-states] details')!;
    expect(states.hasAttribute('open')).toBe(false);
    expect(words(states.querySelector('summary'))).toBe('New (40)');
    expect(states.querySelector('li')?.textContent?.trim()).toBe('a <b>day</b>');
    expect(words(states.querySelector('li:last-child'))).toBe('and 31 more, not named here');
    expect(words(element.querySelector('[data-pact]'))).toContain(', as another-app');
    expect(words(element.querySelector('[data-left-out]'))).toBe(
      'Not compared, or not in full (3) the list of changed files is too long, so pacts may be missing here and 2 more, not named here',
    );
    expect(element.textContent).toContain('No release came before this request');
  });

  it('says a failed read, reads again on Retry, and again for a new fold', async () => {
    const { element, fixture, settle, answer } = await render();
    http.expectOne(url).flush(null, { status: 503, statusText: 'Unavailable' });
    await settle();
    const failure = element.querySelector('ui-load-failure')!;
    expect(failure.classList).not.toContain('hidden');
    failure.querySelector('button')!.click();
    await settle();
    await answer({ ...recorded, state: 'NO_CONTRACTS', pacts: [] });
    expect(failure.classList).toContain('hidden');
    expect(words(element.querySelector('[data-contracts]'))).toContain('commits no contracts');
    fixture.componentRef.setInput('request', { ...request, mergedSha: 'f'.repeat(40) });
    await settle();
    await answer(recorded);
    expect(element.querySelectorAll('[data-pact]')).toHaveLength(3);
  });
});
