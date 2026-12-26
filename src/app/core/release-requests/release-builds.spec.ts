import { releaseGoldenMasters } from '../../../testing/golden-masters';
import { KEPT_WHY, keptReleaseRuns, movedReleaseRuns } from '../../../testing/release-runs';
import type { ReleaseBuilds, RunJob } from './release-builds.consumes';
import {
  attemptsOf,
  buildStateOf,
  buildWord,
  durationOf,
  foldFolderNote,
  foldsInOrder,
  readJob,
  standingOf,
  worktreeLabelOf,
  worktreeRuns,
} from './release-builds';

const REFOLDED = 'a release request folded again after its release failed';
const recorded = releaseGoldenMasters.body<ReleaseBuilds>(REFOLDED, 'getReleaseRequestBuilds');

describe('release builds', () => {
  it('lists the current fold first, as qits-release answers it', () => {
    const folds = foldsInOrder(recorded);
    expect(folds.map((fold) => fold.current)).toEqual([true, false]);
    expect(folds[0].foldSha).toBe(recorded.currentFoldSha);
  });

  it('puts the current fold first and the earlier ones newest first, whatever order they come in', () => {
    // Derived from the recording: four earlier folds, one landed at an unknown time, the current one last.
    const [now, earlier] = recorded.folds ?? [];
    const answer: ReleaseBuilds = {
      currentFoldSha: now.foldSha,
      folds: [
        { ...earlier, foldSha: 'old', foldedAt: '2026-01-01T00:00:00Z' },
        { ...earlier, foldSha: 'newer', foldedAt: '2026-01-03T00:00:00Z' },
        { ...earlier, foldSha: 'unknown', foldedAt: null },
        { ...earlier, foldSha: 'middle', foldedAt: '2026-01-02T00:00:00Z' },
        now,
      ],
    };
    expect(foldsInOrder(answer).map((fold) => fold.foldSha)).toEqual([
      now.foldSha,
      'newer',
      'middle',
      'old',
      'unknown',
    ]);
  });

  it('lists nothing when nothing has folded', () => {
    expect(foldsInOrder({ currentFoldSha: null, folds: [] })).toEqual([]);
    expect(foldsInOrder(undefined)).toEqual([]);
  });

  it('reads verdicts, phases and steps as states, SKIPPED and CANCELLED included', () => {
    expect(
      ['GREEN', 'RED', 'SUCCEEDED', 'QUEUED', 'OWED', 'SKIPPED', 'CANCELLED', 'FAILED'].map(
        buildStateOf,
      ),
    ).toEqual([
      'passed',
      'failed',
      'passed',
      'running',
      'pending',
      'skipped',
      'cancelled',
      'failed',
    ]);
    expect(buildStateOf(null)).toBe('pending');
    expect(buildWord('NOT_REQUIRED')).toBe('not required');
    expect(buildWord(undefined, 'no verdict')).toBe('no verdict');
  });

  it('says how long a phase ran, and nothing when it never ended', () => {
    expect(durationOf('2026-01-01T00:00:00Z', '2026-01-01T00:00:45Z')).toBe('45s');
    expect(durationOf('2026-01-01T00:00:00Z', '2026-01-01T00:03:05Z')).toBe('3m 05s');
    expect(durationOf('2026-01-01T00:00:00Z', '2026-01-01T01:02:00Z')).toBe('1h 02m');
    expect(durationOf('2026-01-01T00:00:00Z', null)).toBeNull();
    expect(durationOf(undefined, '2026-01-01T00:00:00Z')).toBeNull();
  });

  it('counts a release’s attempts', () => {
    expect([0, 1, 3, undefined].map(attemptsOf)).toEqual([
      '0 attempts',
      '1 attempt',
      '3 attempts',
      '0 attempts',
    ]);
  });

  describe('worktree rows (qits-4009)', () => {
    type Run = NonNullable<NonNullable<ReleaseBuilds['folds']>[number]['pipelines']>[number];
    const base = recorded.folds![0].pipelines![0];
    const run = (more: Record<string, unknown>) => ({ ...base, ...more }) as Run;
    const steps = (...states: string[]) => [
      { id: 1, name: 'build', steps: states.map((state, i) => ({ id: i, step: 's', state })) },
    ];

    it('names a worktree by its kind, and by its id when the service names no kind', () => {
      expect(worktreeLabelOf(run({ worktreeKind: 'FOLD', worktreeName: 'rel/x/fold' }))).toBe(
        'Fold build',
      );
      expect(
        worktreeLabelOf(
          run({
            worktreeKind: 'AUTOMATION',
            worktreeName: 'cli-tapes',
            worktreeLabel: 'CLI tapes',
          }),
        ),
      ).toBe('Automation: CLI tapes');
      expect(worktreeLabelOf(run({ worktreeKind: 'SOURCE', worktreeName: 'ticket/qits-1' }))).toBe(
        'Source ticket/qits-1',
      );
      expect(worktreeLabelOf(run({ worktreeKind: 'RELEASE', worktreeName: '2026.1' }))).toBe(
        'Release 2026.1',
      );
      expect(
        worktreeLabelOf(run({ worktreeKind: 'RELEASE_COMMIT', worktreeName: 'rel/x/release' })),
      ).toBe('Release commit rel/x/release');
      expect(worktreeLabelOf(run({ worktreeKind: undefined, worktreeId: 11 }))).toBe('Worktree 11');
    });

    it('says a run runs while a step runs, waits while one waits, and ended otherwise', () => {
      expect(standingOf(run({ jobs: steps('SUCCEEDED', 'RUNNING', 'QUEUED') }))).toBe('running');
      expect(standingOf(run({ jobs: steps('SUCCEEDED', 'OWED') }))).toBe('queued');
      expect(standingOf(run({ jobs: steps('SUCCEEDED', 'FAILED') }))).toBe('ended');
      expect(standingOf(run({ jobs: [] }))).toBe('ended');
    });

    it('makes one row per worktree and commit, its reruns under the newest run', () => {
      const rows = worktreeRuns([
        run({ id: 1, worktreeId: 1, sha: 'a', generation: 1 }),
        run({ id: 2, worktreeId: 1, sha: 'a', generation: 2 }),
        // The same worktree at another commit is another row, not a rerun.
        run({ id: 3, worktreeId: 1, sha: 'b', generation: 3 }),
      ]);
      expect(rows.map((row) => [row.newest.id, row.earlier.map((r) => r.id), row.runs])).toEqual([
        [2, [1], 2],
        [3, [], 1],
      ]);
    });

    it('lists running rows first, then waiting ones in the order made, then ended ones newest first', () => {
      const rows = worktreeRuns([
        run({ id: 1, worktreeId: 1, createdAt: '2026-01-01T00:00:00Z', jobs: steps('FAILED') }),
        run({ id: 2, worktreeId: 2, createdAt: '2026-01-02T00:00:00Z', jobs: steps('SUCCEEDED') }),
        run({ id: 3, worktreeId: 3, createdAt: '2026-01-04T00:00:00Z', jobs: steps('QUEUED') }),
        run({ id: 4, worktreeId: 4, createdAt: '2026-01-03T00:00:00Z', jobs: steps('OWED') }),
        run({ id: 5, worktreeId: 5, createdAt: '2026-01-01T00:00:00Z', jobs: steps('RUNNING') }),
      ]);
      expect(rows.map((row) => row.newest.id)).toEqual([5, 4, 3, 2, 1]);
      expect(rows.map((row) => row.standing)).toEqual([
        'running',
        'queued',
        'queued',
        'ended',
        'ended',
      ]);
    });
  });

  describe('jobs (qits-4253)', () => {
    const [release, automation, fold] = keptReleaseRuns();
    /** What the tab says of each job: its title, its chips and its skipped line. */
    const read = (jobs: readonly RunJob[] | undefined) =>
      (jobs ?? [])
        .map(readJob)
        .map((job) => [job.title, job.steps.map((step) => step.step), job.skippedLine]);
    const job = (steps: RunJob['steps'], more: Partial<RunJob> = {}): RunJob => ({
      id: 1,
      name: 'checkout in the preparer',
      place: 'PREPARER',
      steps,
      ...more,
    });
    const step = (phase: string, state: string, detail: string | null = null) => ({
      id: 1,
      phase,
      step: 's',
      state: state as 'SKIPPED',
      detail,
      tests: null,
    });

    it('titles a release’s jobs by the phases that ran and their place, and folds what was kept', () => {
      expect(read(release.jobs)).toEqual([
        [
          'Checkout · on the node’s preparer',
          ['move to the release commit', 'check migration versions'],
          '3 steps kept from the fold build',
        ],
        // The service names this job "dependencies in the container"; only its publish step ran.
        [
          'Publish · in the request’s own container',
          ['export sourcemaps'],
          '1 step kept from the fold build',
        ],
        ['Publish · on the node’s preparer', ['fetch baselines'], ''],
        ['Publish · in the request’s own container', ['stage artifacts'], ''],
        ['Publish · on the node’s preparer', ['publish artifacts'], ''],
      ]);
      expect(readJob(release.jobs![0]).skipped).toEqual([
        { why: KEPT_WHY, steps: release.jobs![0].steps!.filter((s) => s.state === 'SKIPPED') },
      ]);
    });

    it('calls every other skip skipped, and groups the steps by the service’s sentence', () => {
      expect(read(automation.jobs)[0]).toEqual([
        'Checkout · on the node’s preparer',
        ['checkout'],
        '4 steps skipped',
      ]);
      expect(readJob(automation.jobs![0]).skipped.map((g) => [g.why, g.steps.length])).toEqual([
        ['Skipped: already verified on this commit in another worktree.', 3],
        ['Skipped: the qits CLI is already fetched on this request’s volume.', 1],
      ]);
      expect(read(fold.jobs)[1]).toEqual([
        'Dependencies and build · in the request’s own container',
        ['npm packages', 'build and test', 'submit reports'],
        '1 step skipped',
      ]);
    });

    it('names a job whose every step was skipped by all its phases', () => {
      const all = job([
        step('checkout', 'SKIPPED', KEPT_WHY),
        step('dependencies', 'SKIPPED', KEPT_WHY),
        step('build', 'SKIPPED', 'Skipped: nothing to do.'),
      ]);
      expect(read([all])).toEqual([
        [
          'Checkout, dependencies and build · on the node’s preparer',
          [],
          '2 steps kept from the fold build, 1 step skipped',
        ],
      ]);
    });

    it('recognises only "Kept: " as kept, and only on a skipped step', () => {
      expect(readJob(job([step('checkout', 'SKIPPED', 'Reused: from the fold')])).skippedLine).toBe(
        '1 step skipped',
      );
      expect(readJob(job([step('checkout', 'SKIPPED')])).skippedLine).toBe('1 step skipped');
      // A replan keeps a step that succeeded before: it stays a step that ran.
      const replanned = readJob(job([step('checkout', 'SUCCEEDED', 'Kept: it succeeded before')]));
      expect([replanned.steps.length, replanned.skippedLine]).toEqual([1, '']);
    });

    it('names a job without steps as the service does, and leaves out a place it does not know', () => {
      expect(readJob(job([])).title).toBe('checkout in the preparer');
      expect(readJob(job([step('build', 'SUCCEEDED')], { place: undefined })).title).toBe('Build');
    });

    it('says a release works in the fold’s folder only where that holds', () => {
      const works = 'Works in the fold build’s folder, so nothing is prepared twice.';
      expect(foldFolderNote(release)).toBe(works);
      expect(foldFolderNote(automation)).toBe('');
      expect(foldFolderNote(fold)).toBe('');
      // Moved to another node: the same move step, nothing kept. Its first move never ran.
      const [second, first] = movedReleaseRuns();
      expect(foldFolderNote(second)).toBe(
        'Nothing was kept from the fold build, so this release prepares again.',
      );
      expect(foldFolderNote(first)).toBe('');
      // One dependency step runs again beside the kept ones.
      const [checkout, ...rest] = release.jobs!;
      expect(
        foldFolderNote({
          ...release,
          jobs: [
            { ...checkout, steps: [...checkout.steps!, step('dependencies', 'QUEUED')] },
            ...rest,
          ],
        }),
      ).toBe('Works in the fold build’s folder and keeps a part of what was prepared there.');
      // Nothing to prepare at all: nothing to say.
      expect(
        foldFolderNote({
          ...release,
          jobs: [{ ...checkout, steps: checkout.steps!.slice(0, 1) }],
        }),
      ).toBe('');
    });
  });
});
