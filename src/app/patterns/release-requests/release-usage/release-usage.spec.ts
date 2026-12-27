import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { Subject } from 'rxjs';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import type { ReleaseUsageAnswer } from '$core/release-requests/usage.consumes';
import { releaseGoldenMasters as masters } from '../../../../testing/golden-masters';
import { releaseRequest } from '../../../../testing/release-request';
import { releaseUrl } from '../../../../testing/release-url';
import { ReleaseUsage } from './release-usage';

const request = releaseRequest();
const recorded = () =>
  masters.body<ReleaseUsageAnswer>(
    'a failed release request with its measured use',
    'getReleaseRequestUsage',
  );

describe('ReleaseUsage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => new Subject() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  async function render() {
    const fixture = TestBed.createComponent(ReleaseUsage);
    fixture.componentRef.setInput('request', request);
    const settle = async () => {
      for (let round = 0; round < 3; round++) {
        TestBed.tick();
        await new Promise((resolve) => setTimeout(resolve));
      }
    };
    await settle();
    const element = fixture.nativeElement as HTMLElement;
    const text = (selector: string) =>
      [...element.querySelectorAll(selector)].map((n) =>
        n.textContent?.replace(/\s+/g, ' ').trim(),
      );
    const answer = async (body: ReleaseUsageAnswer) => {
      http.expectOne(releaseUrl(request, '/usage')).flush(body);
      await settle();
    };
    return { element, settle, text, answer };
  }

  it('shows the totals, the node beside the request, and what a failed step was short of', async () => {
    const { text, answer } = await render();
    await answer(recorded());
    expect(text('[data-totals]')[0]).toMatch(
      /^Used 1m 0s of CPU time in 1m 0s, wrote 57\.2 MiB to disk and held up to 1011 MiB of memory\./,
    );
    expect(text('[data-node] > p')).toEqual([
      'lab · 12 cores · 29.8 GiB of memory · also there: csa-rr-0',
    ]);
    expect(text('ui-area-chart strong.text-sm')).toEqual(['CPU', 'Disk writes', 'Memory']);
    expect(text('[data-legend]').slice(2, 4)).toEqual([
      '57.2 MiB in total, 977 KiB/s at most this request',
      '1.91 MiB/s at most rest of the node',
    ]);
    expect(text('[data-step]')).toHaveLength(1);
    expect(text('[data-step]')[0]).toContain('npm test FAILED');
    expect(text('[data-step] td').slice(1)).toEqual([
      '1m 0s',
      '1 core',
      '11 cores',
      '57.2 MiB',
      '50% for CPU',
    ]);
    expect(text('[data-shortage]')[0]).toContain('the node was short of CPU');
  });

  it('leaves out what a node cannot tell, and marks an estimate', async () => {
    const { text, answer } = await render();
    const { containers, ...rest } = recorded();
    await answer({
      ...rest,
      steps: [],
      containers: containers.map((container) => ({
        ...container,
        targetName: null,
        nodeMemoryBytes: null,
        diskEstimated: true,
        others: [],
        points: container.points.map((p) => ({
          ...p,
          nodeWrittenBytes: null,
          nodeMemoryBytes: null,
        })),
      })),
    });
    expect(text('[data-node] > p')).toEqual(['Unknown node · 12 cores']);
    expect(text('ui-area-chart strong.text-sm')[1]).toBe('Disk writes (estimate)');
    expect(text('[data-legend]')).toHaveLength(4);
    expect(text('table')).toEqual([]);
  });

  it('says when nothing was measured, and when it cannot be read', async () => {
    const none = await render();
    await none.answer({ ...recorded(), containers: [], steps: [] });
    expect(none.text('[data-none]')[0]).toContain('Nothing was measured yet');

    const failed = await render();
    http.expectOne(releaseUrl(request, '/usage')).flush(null, { status: 503, statusText: 'No' });
    await failed.settle();
    const failure = failed.element.querySelector('ui-load-failure')!;
    expect(failure.classList).not.toContain('hidden');
    failure.querySelector('button')!.click();
    await failed.settle();
    await failed.answer(recorded());
    expect(failure.classList).toContain('hidden');
  });
});
