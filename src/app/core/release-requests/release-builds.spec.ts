import { releaseGoldenMasters } from '../../../testing/golden-masters';
import type { ReleaseBuilds } from './release-builds.consumes';
import { attemptsOf, buildStateOf, buildWord, durationOf, foldsInOrder } from './release-builds';

const REFOLDED = 'a release request folded again after its release failed';
const recorded = releaseGoldenMasters.body<ReleaseBuilds>(REFOLDED, 'getReleaseRequestBuilds');

/** `null` where qits-release answers it, although its document types the field a plain string. */
const NULL = null as unknown as string;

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
        { ...earlier, foldSha: 'unknown', foldedAt: NULL },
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
    expect(foldsInOrder({ currentFoldSha: NULL, folds: [] })).toEqual([]);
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
});
