import type { FoldPipeline, RunJob, RunStep } from '$core/release-requests/release-builds.consumes';

/**
 * Runs of a fold with steps kept from the fold build (qits-4253), hand-made: no recording of
 * qits-release's golden masters holds a release that works in its fold's folder. Their jobs, places,
 * phases, steps and sentences are those the service answered for qlana-rr-99 and qrels-rr-250; the
 * ids, commits and times are made up.
 */

/** Why the release's preparation was skipped, as the service says it. */
export const KEPT_WHY =
  'Kept: prepared at fold aaaaaaaaaaaa in job 1 of this pipeline; the release commit changes only the version in package-lock.json, package.json.';
const VERIFIED = 'Skipped: already verified on this commit in another worktree.';
const FETCHED = 'Skipped: the qits CLI is already fetched on this request’s volume.';

type State = RunStep['state'];
/** Phase, step, its state (SUCCEEDED unless given) and its sentence. */
type StepLine = readonly [phase: string, step: string, state?: State, detail?: string];

let id = 200;
const job = (name: string, place: RunJob['place'], steps: readonly StepLine[]): RunJob => ({
  id: id++,
  name,
  place,
  steps: steps.map(([phase, step, state = 'SUCCEEDED', detail = null]) => ({
    id: id++,
    phase,
    step,
    state,
    detail,
    tests: null,
  })),
});
const run = (
  worktreeKind: FoldPipeline['worktreeKind'],
  worktreeName: string,
  worktreeLabel: string,
  more: Partial<FoldPipeline> & Pick<FoldPipeline, 'jobs'>,
): FoldPipeline => ({
  id: id++,
  worktreeId: id++,
  worktreeKind,
  worktreeName,
  worktreeLabel,
  generation: 1,
  sha: 'a'.repeat(40),
  createdAt: '2026-01-01T00:00:00Z',
  ...more,
});

/** As qlana-rr-99: its release in the fold build's folder, an automation, and the fold build. */
export function keptReleaseRuns(): readonly FoldPipeline[] {
  return [
    run('RELEASE', '2026.1', '2026.1', {
      sha: 'b'.repeat(40),
      createdAt: '2026-01-01T00:20:00Z',
      jobs: [
        job('checkout in the preparer', 'PREPARER', [
          ['checkout', 'move to the release commit'],
          ['checkout', 'check lockfile origins', 'SKIPPED', KEPT_WHY],
          ['checkout', 'check migration versions'],
          ['checkout', 'check go module origins', 'SKIPPED', KEPT_WHY],
          ['dependencies', 'fetch the qits CLI', 'SKIPPED', KEPT_WHY],
        ]),
        job('dependencies in the container', 'CONTAINER', [
          ['dependencies', 'npm packages', 'SKIPPED', KEPT_WHY],
          ['publish', 'export sourcemaps'],
        ]),
        job('publish in the preparer', 'PREPARER', [['publish', 'fetch baselines']]),
        job('publish in the container', 'CONTAINER', [['publish', 'stage artifacts']]),
        job('publish in the preparer', 'PREPARER', [['publish', 'publish artifacts']]),
      ],
    }),
    run('AUTOMATION', 'screenshot-baselines', 'Screenshot baselines', {
      createdAt: '2026-01-01T00:01:00Z',
      jobs: [
        job('checkout in the preparer', 'PREPARER', [
          ['checkout', 'checkout'],
          ['checkout', 'check lockfile origins', 'SKIPPED', VERIFIED],
          ['checkout', 'check migration versions', 'SKIPPED', VERIFIED],
          ['checkout', 'check go module origins', 'SKIPPED', VERIFIED],
          ['dependencies', 'fetch the qits CLI', 'SKIPPED', FETCHED],
        ]),
        job('dependencies in the container', 'CONTAINER', [
          ['dependencies', 'npm packages'],
          ['automation', 'run screenshot-baselines'],
        ]),
      ],
    }),
    run('FOLD', 'rel/x/fold', 'rel/x/fold', {
      jobs: [
        job('checkout in the preparer', 'PREPARER', [
          ['checkout', 'checkout'],
          ['checkout', 'check lockfile origins'],
        ]),
        job('dependencies in the container', 'CONTAINER', [
          ['dependencies', 'npm packages'],
          ['build', 'build and test'],
          [
            'build',
            'check screenshot-baselines',
            'SKIPPED',
            'Skipped: the screenshot-baselines automation is already fresh at aaaaaaaaaaaa.',
          ],
          ['build', 'submit reports'],
        ]),
      ],
    }),
  ];
}

/**
 * As qrels-rr-250: a release that moved to another node, so its second move (first here) has the
 * step that takes over the fold's folder but kept nothing; its first move was superseded before it
 * began.
 */
export function movedReleaseRuns(): readonly [FoldPipeline, FoldPipeline] {
  const second = run('RELEASE', '2026.2', '2026.2', {
    generation: 2,
    createdAt: '2026-01-01T00:05:00Z',
    jobs: [
      job('checkout in the preparer', 'PREPARER', [
        ['checkout', 'move to the release commit'],
        ['checkout', 'check lockfile origins'],
        ['dependencies', 'fetch the qits CLI'],
      ]),
      job('dependencies in the container', 'CONTAINER', [
        ['dependencies', 'go modules'],
        ['publish', 'stage artifacts'],
      ]),
    ],
  });
  const gone = 'superseded: its worktree moved on or its request ended';
  const first = {
    ...second,
    id: id++,
    generation: 1,
    createdAt: '2026-01-01T00:00:00Z',
    jobs: [
      job('checkout in the preparer', 'PREPARER', [
        ['checkout', 'move to the release commit', 'SUPERSEDED', gone],
        ['checkout', 'check lockfile origins', 'SKIPPED', KEPT_WHY],
        ['dependencies', 'fetch the qits CLI', 'SKIPPED', KEPT_WHY],
      ]),
      job('dependencies in the container', 'CONTAINER', [
        ['dependencies', 'go modules', 'SKIPPED', KEPT_WHY],
        ['publish', 'stage artifacts', 'SUPERSEDED', gone],
      ]),
    ],
  };
  return [second, first];
}
