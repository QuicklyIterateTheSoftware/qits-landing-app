import { releaseGoldenMasters } from '../../../testing/golden-masters';
import type { ReleaseBuilds } from './release-builds.consumes';
import {
  attemptsOf,
  buildStateOf,
  buildWord,
  durationOf,
  foldsInOrder,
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
});
