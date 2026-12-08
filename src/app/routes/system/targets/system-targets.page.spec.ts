import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as systemClient } from '../../../api/system/client.gen';
import { provideHeyApiClient } from '../../../api/system/client/client.gen';
import type { TargetRow } from '$core/system/targets.consumes';
import { systemGoldenMaster } from '../../../../testing/golden-masters';
import { CONNECTED_WITH_LEASES, RUNNING_RELEASE_LEASE } from '../../../../testing/system-states';
import { SystemTargetsPage } from './system-targets.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const LIST = '/system/api/targets';
const CAPACITY = '/system/api/targets/capacity?slotType=RELEASE';

/** `lab` offering 8000 MB of release memory, all of it leased: the recorded target, changed. */
const full = (): TargetRow[] => [
  {
    ...systemGoldenMaster<TargetRow[]>(CONNECTED_WITH_LEASES, 'listTargets')[0],
    releaseMemory: { total: 8000, used: 8000, free: 0 },
  },
];

/**
 * The Targets page's queued release count (qits-3532), on answers its screenshots cannot show: a
 * count above 0 ("a running release lease"'s capacity with 2 queued) on a target whose release
 * memory is all leased, and a count that could not be read, which leaves the count out and keeps
 * the cards. The live stream is one that never sends.
 */
describe('SystemTargetsPage: the queued release count (qits-3532)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(systemClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function ticked() {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await settle();
    }
  }

  async function shown(count: (request: ReturnType<HttpTestingController['expectOne']>) => void) {
    const fixture = TestBed.createComponent(SystemTargetsPage);
    fixture.detectChanges();
    await ticked();
    http.expectOne(LIST).flush(full());
    count(http.expectOne(CAPACITY));
    await ticked();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    return element.querySelector('[data-release-memory]')?.textContent?.replace(/\s+/g, ' ').trim();
  }

  it('shows the platform’s queued RELEASE leases on the release row', async () => {
    // The recorded capacity (0 queued), with two leases queued.
    const recorded = systemGoldenMaster(RUNNING_RELEASE_LEASE, 'getTargetCapacity');
    const row = await shown((request) => request.flush({ ...recorded, queued: 2 }));
    expect(row).toBe(
      'release 8000 / 8000 MB leased · 0 MB free · 2 leases wait for release memory',
    );
  });

  it('leaves the count out when it cannot be read, and keeps the cards', async () => {
    const row = await shown((request) =>
      request.flush(null, { status: 403, statusText: 'Forbidden' }),
    );
    expect(row).toBe('release 8000 / 8000 MB leased · 0 MB free');
  });
});
