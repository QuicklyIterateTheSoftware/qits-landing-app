import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import type { ReleasePreparers } from '$core/release/preparers.consumes';
import { releaseGoldenMasters } from '../../../../testing/golden-masters';
import { BUSY_PREPARER, IDLE_PREPARER } from '../../../../testing/preparer-states';
import { TargetPreparer } from './target-preparer';

const recorded = (state: string) =>
  releaseGoldenMasters.body<ReleasePreparers>(state, 'getReleasePreparers');
const ID = recorded(IDLE_PREPARER).preparers![0].targetId!;
const PREPARERS = '/release/api/preparers';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));
const text = (element: Element | null | undefined) =>
  element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('TargetPreparer (qits-4253)', () => {
  let http: HttpTestingController;
  let events: Subject<QitsDomainEvent>;

  beforeEach(() => {
    events = new Subject();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        {
          provide: QITS_DOMAIN_EVENTS,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name ?? ''))),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  async function render(leased = false) {
    const fixture = TestBed.createComponent(TargetPreparer);
    fixture.componentRef.setInput('targetId', ID);
    fixture.componentRef.setInput('name', 'lab');
    fixture.componentRef.setInput('leased', leased);
    const settled = async () => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        TestBed.tick();
        await settle();
      }
      fixture.detectChanges();
    };
    await settled();
    return { element: fixture.nativeElement as HTMLElement, settled };
  }

  /** The block over `answer`. */
  async function shown(answer: ReleasePreparers) {
    const view = await render();
    http.expectOne(PREPARERS).flush(answer);
    await view.settled();
    return view;
  }

  /** `state`'s answer, its first preparer (the target's own) changed by `change`. */
  const changed = (state: string, change: object): ReleasePreparers => {
    const [own, ...others] = recorded(state).preparers ?? [];
    return { preparers: [{ ...own, ...change }, ...others] };
  };

  const line = (element: HTMLElement, key: string) => text(element.querySelector(`[data-${key}]`));

  it('shows an idle preparer by its last step, and none whose target is gone', async () => {
    const { element } = await shown(recorded(IDLE_PREPARER));
    expect(element.getAttribute('aria-label')).toBe('lab preparer');
    expect(element.querySelectorAll('[data-preparer]')).toHaveLength(1);
    expect(text(element.querySelector('ui-chip'))).toBe('Running');
    expect(text(element)).toContain(
      'Checks out code and runs the platform’s own steps for every release request on this target.',
    );
    expect(line(element, 'memory')).toBe('idle, limit 128 MB');
    expect(line(element, 'now')).toBe('nothing');
    expect(line(element, 'last')).toBe('checkout · csa-rr-3 · 1 Jan 2026, took 0s');
    expect(element.querySelector('[data-detail]')).toBeNull();
    expect(text(element)).not.toContain('is gone');
  });

  it('shows a busy preparer: the step that runs, the one that waits, and the memory wait', async () => {
    const { element } = await shown(recorded(BUSY_PREPARER));
    expect(line(element, 'memory')).toBe('1000 MB held, waits for 2000 MB, limit 1000 MB');
    expect(line(element, 'detail')).toBe(
      'waits for 2000 MB: target workstation has 500 of 10000 MB free',
    );
    expect([...element.querySelectorAll('[data-now] li')].map(text)).toEqual([
      'checkout · csa-rr-2 · running since 1 Jan 2026 00:00:00Z',
      'checkout · csa-rr-3 · waits: its container waits for 2000 MB of release memory',
    ]);
  });

  it('counts a running step’s seconds on', async () => {
    const [own] = recorded(BUSY_PREPARER).preparers!;
    const startedAt = new Date(Date.now() - 5_000).toISOString();
    const { element, settled } = await shown(
      changed(BUSY_PREPARER, { commands: [{ ...own.commands![0], startedAt }] }),
    );
    expect(line(element, 'now')).toMatch(/running [56]s$/);
    await new Promise((resolve) => setTimeout(resolve, 2_100));
    await settled();
    expect(line(element, 'now')).toMatch(/running [78]s$/);
  });

  it('never calls one idle that holds memory without a step', async () => {
    const { element } = await shown(changed(IDLE_PREPARER, { memoryHeldMb: 320 }));
    expect(line(element, 'memory')).toBe('320 MB held, limit 128 MB');
    expect(line(element, 'now')).toBe(
      'no step, but it holds memory, as while it pushes a release image',
    );
    expect(text(element)).not.toContain('idle');
  });

  it('says a target has no preparer, or that its lease is not reported yet', async () => {
    const none = await shown({ preparers: [] });
    expect(line(none.element, 'none')).toBe('This target has no preparer.');
    const { element, settled } = await render(true);
    http.expectOne(PREPARERS).flush({ preparers: [] });
    await settled();
    expect(line(element, 'none')).toBe('qits-release does not report this target’s preparer yet.');
  });

  it('says a failed read, and reads again on Retry', async () => {
    const { element, settled } = await render();
    http
      .expectOne(PREPARERS)
      .flush(
        { code: 'PREPARERS_UNAVAILABLE', message: 'qits-system could not be read' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    await settled();
    expect(text(element.querySelector('[role="alert"]'))).toContain(
      'This target’s preparer could not be read.',
    );
    expect(element.querySelector('[data-none]')).toBeNull();
    element.querySelector('button')!.click();
    await settled();
    http.expectOne(PREPARERS).flush(recorded(IDLE_PREPARER));
    await settled();
    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(line(element, 'now')).toBe('nothing');
  });

  it.each(['TargetLeaseChanged', 'ReleaseRequestStepChanged'])(
    'reads again a second after a burst of %s on its target, and after no other’s',
    async (name) => {
      const { element, settled } = await shown(recorded(IDLE_PREPARER));
      const push = (targetId: string) =>
        events.next({ name, payload: JSON.stringify({ targetId }) } as QitsDomainEvent);
      vi.useFakeTimers();
      push('00000000-0000-4000-8000-000000000009');
      vi.advanceTimersByTime(5_000);
      http.expectNone(PREPARERS);
      push(ID);
      push(ID);
      vi.advanceTimersByTime(900);
      TestBed.tick();
      http.expectNone(PREPARERS);
      vi.advanceTimersByTime(200);
      vi.useRealTimers();
      await settled();
      http.expectOne(PREPARERS).flush(recorded(BUSY_PREPARER));
      await settled();
      expect(element.querySelectorAll('[data-now] li')).toHaveLength(2);
    },
  );
});
