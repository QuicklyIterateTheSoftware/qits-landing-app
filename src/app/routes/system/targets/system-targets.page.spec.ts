import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as systemClient } from '../../../api/system/client.gen';
import { provideHeyApiClient } from '../../../api/system/client/client.gen';
import { TARGETS_POLL_MS } from '$core/system/target-events';
import type { TargetRow } from '$core/system/targets.consumes';
import { systemGoldenMaster } from '../../../../testing/golden-masters';
import { CONNECTED_WITH_LEASES, RUNNING_RELEASE_LEASE } from '../../../../testing/system-states';
import { targetReleaseMemory } from '../../../../testing/target-release-memory';
import { SystemTargetsPage } from './system-targets.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const LIST = '/system/api/targets';
const CAPACITY = '/system/api/targets/capacity?slotType=RELEASE';

/** `lab` offering 8000 MB of release memory, all of it leased: the recorded target, changed. */
const full = (): TargetRow[] => [
  {
    ...systemGoldenMaster<TargetRow[]>(CONNECTED_WITH_LEASES, 'listTargets')[0],
    releaseMemory: targetReleaseMemory(8000, 8000),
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

  describe('the clock (qits-5566)', () => {
    let visibility: DocumentVisibilityState;
    beforeEach(() => {
      visibility = 'visible';
      vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });
    const recorded = () => systemGoldenMaster<object>(RUNNING_RELEASE_LEASE, 'getTargetCapacity');
    const pass = async (ms: number) => {
      vi.advanceTimersByTime(ms);
      await ticked();
    };
    const show = async (state: DocumentVisibilityState) => {
      visibility = state;
      document.dispatchEvent(new Event('visibilitychange'));
      await ticked();
    };
    const answerBoth = async () => {
      http.expectOne(LIST).flush(full());
      http.expectOne(CAPACITY).flush(recorded());
      await ticked();
    };

    it('reads the targets and the count again every 5 s, one request at a time', async () => {
      await shown((request) => request.flush(recorded()));
      await pass(TARGETS_POLL_MS - 1);
      http.expectNone(() => true);
      await pass(1);
      const slow = http.expectOne(LIST);
      http.expectOne(CAPACITY).flush(recorded());
      await ticked();
      await pass(TARGETS_POLL_MS);
      http.expectNone(LIST);
      expect(slow.cancelled).toBe(false);
      slow.flush(full());
      http.expectOne(CAPACITY).flush(recorded());
      await ticked();
    });

    it('reads nothing in a hidden tab, and at once when it is shown again', async () => {
      await shown((request) => request.flush(recorded()));
      await show('hidden');
      await pass(20 * TARGETS_POLL_MS);
      http.expectNone(() => true);
      await show('visible');
      await answerBoth();
    });

    it('does not ask again for a count it may not read', async () => {
      await shown((request) => request.flush(null, { status: 403, statusText: 'Forbidden' }));
      await pass(TARGETS_POLL_MS);
      http.expectOne(LIST).flush(full());
      http.expectNone(CAPACITY);
      await ticked();
    });
  });
});

/**
 * The Targets page's capability tags (qits-4171): a target whose runner reported `kvm: true` shows
 * the true flags, sorted, as chips; a target with no true flag shows none. Non-boolean reports
 * (`arch`, `slots`) and `false` flags are no tags.
 */
describe('SystemTargetsPage: capability tags (qits-4171)', () => {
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

  it('tags the true flags, sorted, and nothing on a target without one', async () => {
    // A newer golden master records capabilities too: drop them, so "bare" carries none.
    const [{ capabilities: _recordedCapabilities, ...recorded }] = systemGoldenMaster<TargetRow[]>(
      CONNECTED_WITH_LEASES,
      'listTargets',
    );
    const rows: TargetRow[] = [
      {
        ...recorded,
        id: '00000000-0000-4000-8000-0000000000a1',
        name: 'workstation',
        capabilities: {
          arch: 'amd64',
          slots: 2,
          kvm: true,
          docker: true,
          buildkit: true,
          releaseIsolation: true,
          labels: {},
        },
      },
      {
        ...recorded,
        id: '00000000-0000-4000-8000-0000000000a2',
        name: 'ws-proof',
        capabilities: { arch: 'amd64', kvm: false, docker: false },
      },
      { ...recorded, id: '00000000-0000-4000-8000-0000000000a3', name: 'bare' },
    ];
    const fixture = TestBed.createComponent(SystemTargetsPage);
    fixture.detectChanges();
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await settle();
    }
    http.expectOne(LIST).flush(rows);
    http.expectOne(CAPACITY).flush(null, { status: 403, statusText: 'Forbidden' });
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await settle();
    }
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const card = (name: string) => element.querySelector(`article[aria-label="${name}"]`);
    const tags = (name: string) =>
      Array.from(card(name)?.querySelectorAll('[data-capability]') ?? []).map((chip) =>
        chip.textContent?.trim(),
      );
    expect(tags('workstation')).toEqual(['buildkit', 'docker', 'kvm', 'releaseIsolation']);
    expect(tags('ws-proof')).toEqual([]);
    expect(tags('bare')).toEqual([]);
    expect(card('ws-proof')?.querySelector('[data-capabilities]')).toBeNull();
  });
});

/**
 * The page's empty text waits for the answer (qits-5076): invisible while the targets load, gone
 * with the list when they could not be read, shown for a platform without a target.
 */
describe('SystemTargetsPage: no targets (qits-5076)', () => {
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

  async function open() {
    const fixture = TestBed.createComponent(SystemTargetsPage);
    const ticked = async () => {
      for (let i = 0; i < 3; i++) {
        TestBed.tick();
        await settle();
      }
      fixture.detectChanges();
    };
    fixture.detectChanges();
    await ticked();
    const shown = () => {
      const text = [...(fixture.nativeElement as HTMLElement).querySelectorAll('p')].find(
        (p) => p.textContent.trim() === 'No targets are declared yet.',
      );
      return !!text && !text.closest('.invisible, .hidden');
    };
    return { shown, ticked };
  }

  it('says so once the answer is that there are none, not before', async () => {
    const { shown, ticked } = await open();
    expect(shown()).toBe(false);
    http.expectOne(LIST).flush([]);
    await ticked();
    expect(shown()).toBe(true);
  });

  it('does not say so when the targets could not be read', async () => {
    const { shown, ticked } = await open();
    http.expectOne(LIST).flush(null, { status: 500, statusText: 'Server Error' });
    await ticked();
    expect(shown()).toBe(false);
  });
});
