import { releaseUrl } from '../../../../testing/release-url';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import { releaseGoldenMasters } from '../../../../testing/golden-masters';
import { releaseRequest } from '../../../../testing/release-request';
import { KEPT_WHY, keptReleaseRuns, movedReleaseRuns } from '../../../../testing/release-runs';
import type { ReleaseBuilds as BuildsAnswer } from '$core/release-requests/release-builds.consumes';
import { NO_LIVE_TESTS, type LiveStepTests } from '$core/release/live-step-tests';
import { ReleaseBuilds } from './release-builds';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => {
  TestBed.tick();
  return new Promise((resolve) => setTimeout(resolve));
};

const REFOLDED = 'a release request folded again after its release failed';
const recorded = releaseGoldenMasters.body<BuildsAnswer>(REFOLDED, 'getReleaseRequestBuilds');
const request = releaseRequest();
const BUILDS = releaseUrl(request, '/builds');

/** A copy of the recording, so a spec may change it. */
const copy = (): BuildsAnswer => JSON.parse(JSON.stringify(recorded)) as BuildsAnswer;

describe('ReleaseBuilds', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function rendered(answer: BuildsAnswer) {
    const fixture = TestBed.createComponent(ReleaseBuilds);
    fixture.componentRef.setInput('request', request);
    fixture.componentRef.setInput('slug', 'qits');
    fixture.detectChanges();
    await settle();
    http.expectOne(BUILDS).flush(answer);
    await settle();
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    return fixture;
  }

  async function render(answer: BuildsAnswer) {
    return (await rendered(answer)).nativeElement as HTMLElement;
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

  it('shows a phase’s timing and each worktree’s jobs and steps', async () => {
    const element = await render(recorded);
    const [now, earlier] = folds(element);
    expect(text(now.querySelector('[data-phase] [data-timing]'))).toMatch(/^started .+, took 0s$/);
    const worktrees = now.querySelector<HTMLDetailsElement>('[data-worktrees]')!;
    expect(text(worktrees.querySelector('summary'))).toBe('1 worktree');
    // The current fold's worktrees are open; an earlier fold's are closed.
    expect(worktrees.open).toBe(true);
    expect(earlier.querySelector<HTMLDetailsElement>('[data-worktrees]')!.open).toBe(false);
    // Each job by the phases of its steps and its place, not by the service's name for it.
    const jobs = Array.from(worktrees.querySelectorAll('[data-job]'));
    expect(jobs.map((job) => job.getAttribute('aria-label'))).toEqual([
      'Checkout and dependencies · on the node’s preparer',
      'Build · in the request’s own container',
    ]);
    expect(text(worktrees)).toContain('npm test succeeded');
    // The earlier fold's own build: its one job, at its own commit, and none of the current fold's.
    const [run, ...others] = Array.from(earlier.querySelectorAll('[data-worktree-run]'));
    expect(others).toEqual([]);
    expect(text(run.querySelector('[data-worktree-label]'))).toBe('Fold build');
    expect(run.querySelector(`[title="${recorded.folds![1].foldSha}"]`)).not.toBeNull();
    expect(text(run)).toContain('checkout in the preparer');
    expect(text(run)).not.toContain('No jobs ran.');
    expect(text(run)).not.toContain('npm test');
    expect(text(element)).not.toContain('build attempt');
    expect(text(element)).not.toMatch(/move \d/);
  });

  it('says that no jobs ran for a worktree answered without any', async () => {
    // Derived from the recording, whose every worktree has a job since a fold has one pipeline
    // (qits-4251): the earlier fold's build without its job.
    const answer = copy();
    answer.folds![1].pipelines![0].jobs = [];
    const [now, earlier] = folds(await render(answer));
    expect(text(earlier.querySelector('[data-worktree-run]'))).toContain('No jobs ran.');
    expect(text(now)).not.toContain('No jobs ran.');
  });

  /** The recording's current fold run, as qits-release names its worktree from qits-4009 on. */
  const named = (
    run: NonNullable<NonNullable<BuildsAnswer['folds']>[number]['pipelines']>[number],
    more: Record<string, unknown>,
  ) => ({ ...run, ...more }) as typeof run;

  it('names each worktree, lists running before waiting before ended, and folds reruns under the newest', async () => {
    // Derived from the recording: its fold build (move 2) ran before at the same commit (move 1),
    // an automation's worktree runs now and a source's waits.
    const answer = copy();
    const fold = answer.folds![0];
    const build = fold.pipelines![0];
    const step = (id: number, state: string, name: string) => ({ id, step: name, state });
    fold.pipelines = [
      named(build, {
        worktreeKind: 'FOLD',
        worktreeName: 'rel/x/fold',
        worktreeLabel: 'rel/x/fold',
      }),
      named(build, {
        id: 90,
        generation: 1,
        createdAt: '2025-12-31T00:00:00Z',
        worktreeKind: 'FOLD',
        worktreeName: 'rel/x/fold',
        worktreeLabel: 'rel/x/fold',
        jobs: [{ id: 9, name: 'build', steps: [step(90, 'FAILED', 'npm test')] }],
      }),
      named(build, {
        id: 91,
        worktreeId: 12,
        generation: 1,
        worktreeKind: 'AUTOMATION',
        worktreeName: 'cli-tapes',
        worktreeLabel: 'CLI tapes',
        jobs: [{ id: 10, name: 'automation', steps: [step(91, 'RUNNING', 'run cli-tapes')] }],
      }),
      named(build, {
        id: 92,
        worktreeId: 13,
        generation: 1,
        worktreeKind: 'SOURCE',
        worktreeName: 'ticket/qits-12',
        worktreeLabel: 'ticket/qits-12',
        jobs: [{ id: 11, name: 'prepare', steps: [step(92, 'QUEUED', 'checkout')] }],
      }),
    ];
    const element = await render(answer);
    const rows = Array.from(folds(element)[0].querySelectorAll('[data-worktree-run]'));
    expect(rows.map((row) => text(row.querySelector('[data-worktree-label]')))).toEqual([
      'Automation: CLI tapes',
      'Source ticket/qits-12',
      'Fold build',
    ]);
    expect(rows.map((row) => row.getAttribute('data-standing'))).toEqual([
      'running',
      'queued',
      'ended',
    ]);
    // Only the fold build ran twice at this commit: the newest says so, the earlier is folded.
    expect(rows[0].querySelector('[data-attempt]')).toBeNull();
    const build2 = rows[2];
    expect(text(build2.querySelector('[data-attempt]'))).toBe('attempt 2 of 2');
    expect(build2.querySelector('[data-worktree-label]')?.getAttribute('title')).toBe('move 2');
    const earlier = build2.querySelector<HTMLDetailsElement>('[data-earlier]')!;
    expect(earlier.open).toBe(false);
    expect(text(earlier.querySelector('summary'))).toBe('1 earlier attempt');
    expect(text(earlier.querySelector('[data-earlier-run] [data-attempt]'))).toBe('attempt 1 of 2');
    expect(text(earlier)).toContain('npm test failed');
  });

  it('opens each step’s page from its chip', async () => {
    const element = await render(recorded);
    const links = Array.from(
      folds(element)[0].querySelectorAll<HTMLAnchorElement>('[data-step-link]'),
    );
    const steps = recorded.folds![0].pipelines![0].jobs!.flatMap((job) => job.steps ?? []);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      steps.map((step) => `/projects/qits/releases/builds/${step.id}`),
    );
    expect(links[0].getAttribute('title')).toBe(`Step ${steps[0].id}: its terminal output`);
  });

  it('shows how many tests a step ran beside its chip, the page’s newer count first (qits-5228)', async () => {
    // Derived from the recording: its step 104 runs with a count, and 105 ended with one.
    const answer = copy();
    const steps = answer.folds![0].pipelines![0].jobs![1].steps!;
    const tests = { run: 10, failed: 1, skipped: 0, expected: 40 };
    Object.assign(steps[0], { state: 'RUNNING', tests });
    Object.assign(steps[1], { tests });
    const fixture = await rendered(answer);
    const element = fixture.nativeElement as HTMLElement;
    const counts = () =>
      Array.from(element.querySelectorAll('[data-tests] [data-count]')).map(text);
    expect(counts()).toEqual(['10 / ~40, 1 failed', '10 tests, 1 failed']);
    const live = (map: LiveStepTests) => {
      fixture.componentRef.setInput('liveTests', map);
      fixture.detectChanges();
    };
    live(new Map([[steps[0].id!, { ...tests, run: 30 }]]));
    expect(counts()[0]).toBe('30 / ~40, 1 failed');
    // The page read the request again and dropped its counts: the last one stays until the builds
    // are read again, too.
    live(NO_LIVE_TESTS);
    expect(counts()[0]).toBe('30 / ~40, 1 failed');
    fixture.componentRef.setInput('request', { ...request, updatedAt: '2026-02-01T00:00:00Z' });
    fixture.detectChanges();
    await settle();
    Object.assign(steps[0], { state: 'SUCCEEDED', tests: { ...tests, run: 41 } });
    http.expectOne(BUILDS).flush(JSON.parse(JSON.stringify(answer)));
    await settle();
    fixture.detectChanges();
    expect(counts()[0]).toBe('41 tests, 1 failed');
  });

  /** The recording's current fold with hand-made runs: no recording holds a kept step. */
  const withRuns = (runs: ReturnType<typeof keptReleaseRuns>) => {
    const answer = copy();
    answer.folds![0].pipelines = [...runs];
    return answer;
  };
  /** An element's text without its popovers, whose panels are always rendered. */
  const visible = (element: Element) => {
    const clone = element.cloneNode(true) as Element;
    clone.querySelectorAll('[role=tooltip]').forEach((panel) => panel.remove());
    return text(clone);
  };

  it('reads a release by job: each title, its chips, and one line for the steps it kept', async () => {
    const element = await render(withRuns(keptReleaseRuns()));
    const release = element.querySelector('[data-worktree-run]')!;
    expect(text(release.querySelector('[data-worktree-label]'))).toBe('Release 2026.1');
    expect(text(release.querySelector('[data-fold-folder]'))).toBe(
      'Works in the fold build’s folder, so nothing is prepared twice.',
    );
    const jobs = Array.from(release.querySelectorAll('[data-job]'));
    expect(jobs.map((job) => visible(job.querySelector('[data-job-title]')!))).toEqual([
      'Checkout · on the node’s preparer',
      'Publish · in the request’s own container',
      'Publish · on the node’s preparer',
      'Publish · in the request’s own container',
      'Publish · on the node’s preparer',
    ]);
    expect(Array.from(jobs[0].querySelectorAll('ui-chip')).map(text)).toEqual([
      'move to the release commit succeeded',
      'check migration versions succeeded',
    ]);
    const kept = jobs[0].querySelector<HTMLDetailsElement>('[data-skipped]')!;
    expect(kept.open).toBe(false);
    expect(text(kept.querySelector('summary'))).toBe('3 steps kept from the fold build');
    // Its three steps share one sentence, said once, and each opens its own page.
    expect(Array.from(kept.querySelectorAll('[data-why]')).map(text)).toEqual([KEPT_WHY]);
    const links = Array.from(kept.querySelectorAll('[data-step-link]'));
    expect(links.map(text)).toEqual([
      'check lockfile origins',
      'check go module origins',
      'fetch the qits CLI',
    ]);
    expect(links[0].getAttribute('href')).toMatch(/^\/projects\/qits\/releases\/builds\/\d+$/);
    expect(jobs[2].querySelector('[data-skipped]')).toBeNull();
    expect(text(element)).not.toMatch(/\blent\b/i);
  });

  it('explains the preparer to the pointer, the keyboard and a screen reader', async () => {
    const element = await render(withRuns(keptReleaseRuns()));
    const word = element.querySelector('[data-preparer]')!;
    expect(text(word)).toBe('preparer');
    expect(word.getAttribute('tabindex')).toBe('0');
    const panel = element.querySelector(`#${word.getAttribute('aria-describedby')}`);
    expect(text(panel)).toBe(
      'One container per node that checks out code and runs the platform’s own steps for every request.',
    );
  });

  it('says that a release which moved to another node prepares again', async () => {
    const element = await render(withRuns(movedReleaseRuns()));
    expect(Array.from(element.querySelectorAll('[data-fold-folder]')).map(text)).toEqual([
      'Nothing was kept from the fold build, so this release prepares again.',
    ]);
    const earlier = element.querySelector('[data-earlier-run]')!;
    expect(text(earlier.querySelector('[data-skipped] summary'))).toBe(
      '2 steps kept from the fold build',
    );
  });

  it('keeps each disclosure as the reader left it while the builds are read again', async () => {
    const fixture = await rendered(recorded);
    const element = fixture.nativeElement as HTMLElement;
    const toggle = (details: HTMLDetailsElement, open: boolean) => {
      details.open = open;
      details.dispatchEvent(new Event('toggle'));
    };
    const [now, earlier] = folds(element);
    toggle(now.querySelector<HTMLDetailsElement>('[data-worktrees]')!, false);
    toggle(earlier.querySelector<HTMLDetailsElement>('[data-worktrees]')!, true);
    fixture.detectChanges();
    // An event reads the request again: its builds are read again.
    fixture.componentRef.setInput('request', { ...request, updatedAt: '2026-02-01T00:00:00Z' });
    fixture.detectChanges();
    await settle();
    const again = http.expectOne(BUILDS);
    fixture.detectChanges();
    // While it is read, the folds stay drawn.
    expect(folds(element)).toHaveLength(2);
    again.flush(copy());
    await settle();
    fixture.detectChanges();
    const [now2, earlier2] = folds(element);
    expect(now2.querySelector<HTMLDetailsElement>('[data-worktrees]')!.open).toBe(false);
    expect(earlier2.querySelector<HTMLDetailsElement>('[data-worktrees]')!.open).toBe(true);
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
      { ...earlier.phases![1], state: 'SKIPPED', detail: null },
    ];
    const element = await render(answer);
    const phases = Array.from(folds(element)[1].querySelectorAll('[data-phase] ui-chip')).map(text);
    expect(phases).toEqual(['cancelled', 'skipped']);
  });

  it('says so when nothing has folded yet', async () => {
    const element = await render({ currentFoldSha: null, folds: [] });
    expect(folds(element)).toHaveLength(0);
    expect(element.querySelector('[data-no-builds]')?.classList.contains('hidden')).toBe(false);
    expect(text(element.querySelector('[data-no-builds]'))).toBe(
      'Nothing has been folded yet, so nothing has been built.',
    );
  });
});
