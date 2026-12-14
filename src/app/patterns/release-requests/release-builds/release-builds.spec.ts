import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import { goldenMaster, releaseGoldenMasters } from '../../../../testing/golden-masters';
import type { ReleaseBuilds as BuildsAnswer } from '$core/release-requests/release-builds.consumes';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { ReleaseBuilds } from './release-builds';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => {
  TestBed.tick();
  return new Promise((resolve) => setTimeout(resolve));
};

const REFOLDED = 'a release request folded again after its release failed';
const recorded = releaseGoldenMasters.body<BuildsAnswer>(REFOLDED, 'getReleaseRequestBuilds');
const request: ReleaseRequest = goldenMaster(
  'a release request awaiting approval',
  'getReleaseRequest',
).request;
const BUILDS = `/release/api/repositories/${request.repoId}/release-requests/${request.id}/builds`;

/** A copy of the recording, so a spec may change it. */
const copy = (): BuildsAnswer => JSON.parse(JSON.stringify(recorded)) as BuildsAnswer;

describe('ReleaseBuilds', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(answer: BuildsAnswer) {
    const fixture = TestBed.createComponent(ReleaseBuilds);
    fixture.componentRef.setInput('request', request);
    fixture.detectChanges();
    await settle();
    http.expectOne(BUILDS).flush(answer);
    await settle();
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const folds = (element: HTMLElement) => Array.from(element.querySelectorAll('[data-fold]'));
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('lists each fold: the current one first with its badge, then the earlier one that failed', async () => {
    const element = await render(recorded);
    const [now, earlier] = folds(element);
    expect(folds(element)).toHaveLength(2);
    expect(text(now.querySelector('[data-fold-sha]'))).toBe(
      recorded.folds![0].foldSha!.slice(0, 7),
    );
    expect(now.querySelector('[data-current]')).not.toBeNull();
    expect(text(now.querySelector('[data-release]'))).toContain('No release at this fold yet.');
    expect(text(now.querySelector('[data-verdict]'))).toBe('green');

    expect(earlier.querySelector('[data-current]')).toBeNull();
    expect(text(earlier)).toContain('earlier fold');
    const release = text(earlier.querySelector('[data-release]'));
    expect(release).toContain('failed');
    expect(release).toContain('2026.1208.164100');
    expect(text(earlier.querySelector('[data-attempts]'))).toBe('1 attempt');
    const phases = Array.from(earlier.querySelectorAll('[data-phase]')).map(text);
    expect(phases[1]).toContain('PUBLISH');
    expect(phases[1]).toContain('failed');
    expect(element.querySelector('[data-no-builds]')?.classList.contains('hidden')).toBe(true);
  });

  it('shows a phase’s timing and each build attempt’s jobs and steps', async () => {
    const element = await render(recorded);
    const [now, earlier] = folds(element);
    expect(text(now.querySelector('[data-phase] [data-timing]'))).toMatch(/^started .+, took 0s$/);
    const pipelines = now.querySelector('[data-pipelines]')!;
    expect(text(pipelines.querySelector('summary'))).toBe('1 build attempt');
    expect(text(pipelines)).toContain('prepare');
    expect(text(pipelines)).toContain('npm test succeeded');
    expect(text(earlier.querySelector('[data-pipeline]'))).toContain('No jobs ran.');
  });

  it('lists the current fold first and the earlier ones newest first, whatever the order sent', async () => {
    // Derived from the recording: the current fold sent last, behind two earlier folds.
    const answer = copy();
    const [now, earlier] = answer.folds!;
    answer.folds = [
      { ...earlier, foldSha: '1'.repeat(40), foldedAt: '2025-12-01T00:00:00Z' },
      { ...earlier, foldSha: '2'.repeat(40), foldedAt: '2025-12-02T00:00:00Z' },
      now,
    ];
    const element = await render(answer);
    expect(folds(element).map((fold) => text(fold.querySelector('[data-fold-sha]')))).toEqual([
      now.foldSha!.slice(0, 7),
      '2222222',
      '1111111',
    ]);
  });

  it('shows an earlier fold’s SKIPPED and CANCELLED phases as such', async () => {
    // Derived from the recording: the earlier fold's QA cut short and its PUBLISH never run.
    const answer = copy();
    const earlier = answer.folds![1];
    earlier.phases = [
      { ...earlier.phases![0], state: 'CANCELLED' },
      { ...earlier.phases![1], state: 'SKIPPED', detail: undefined },
    ];
    const element = await render(answer);
    const phases = Array.from(folds(element)[1].querySelectorAll('[data-phase] ui-chip')).map(text);
    expect(phases).toEqual(['cancelled', 'skipped']);
  });

  it('says so when nothing has folded yet', async () => {
    const element = await render({ currentFoldSha: null as unknown as string, folds: [] });
    expect(folds(element)).toHaveLength(0);
    expect(element.querySelector('[data-no-builds]')?.classList.contains('hidden')).toBe(false);
    expect(text(element.querySelector('[data-no-builds]'))).toBe(
      'Nothing has been folded yet, so nothing has been built.',
    );
  });
});
