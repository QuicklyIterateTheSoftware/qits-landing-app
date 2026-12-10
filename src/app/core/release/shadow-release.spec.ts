import {
  JAVA_REQUEST_ID,
  MIRROR_ID,
  releaseGoldenMasters as masters,
  REPO_ID,
  SHADOW_RUN_GREEN,
  TARGET_ID,
} from '../../../testing/golden-masters';
import {
  pairSums,
  comparisonLine,
  foldSteps,
  formatSeconds,
  gateLines,
  mirrorAddress,
  mirrorVerdict,
  pairLines,
  pairOf,
  pairsByJavaId,
  shadowChip,
  stepLines,
  targetName,
  volumeLine,
  worktreeLines,
  type TargetName,
} from './shadow-release';
import { aboutMirror, aboutPair, aboutPairs, MIRROR_EVENTS } from './shadow-release-events';
import type { MirrorRequest, ShadowPair } from './shadow-release.consumes';

const NONE = 'no mirrored release request';
const UNMIRRORED = 'a release request the shadow run could not mirror';
const COMMISSIONING = 'a mirrored release request waiting for its volume';
const BUILDING = 'a mirrored release request building on release memory';
const MEMORY = 'a mirrored release request waiting for release memory';
const RED = 'a mirrored release request whose build failed';
const BLOCKED = 'a mirrored release request blocked by a step it cannot run';
const GREEN = 'a mirrored release request with a green build';

const pairIn = (state: string): ShadowPair | undefined =>
  pairOf(masters.body<{ pairs: ShadowPair[] }>(state, 'listShadowPairs').pairs, JAVA_REQUEST_ID);
const mirrorIn = (state: string): MirrorRequest =>
  masters.body<MirrorRequest>(state, 'getReleaseRequest');
const TARGETS = [{ id: TARGET_ID, name: 'lab', connected: true }];
/** Two minutes after the recordings' frozen instants. */
const NOW = '2026-01-01T00:02:00Z';

describe('the shadow run’s rules', () => {
  it('finds a Java request’s pair, and the mirror it names', () => {
    expect(pairIn(NONE)).toBeUndefined();
    expect(pairOf([], undefined)).toBeUndefined();
    const unmirrored = pairIn(UNMIRRORED);
    expect(unmirrored).toBeDefined();
    expect(mirrorAddress(unmirrored)).toBeUndefined();
    expect(mirrorAddress(pairIn(GREEN))).toEqual({ repoId: REPO_ID, requestId: MIRROR_ID });
    const pairs = masters.body<{ pairs: ShadowPair[] }>(SHADOW_RUN_GREEN, 'listShadowPairs').pairs;
    expect([...pairsByJavaId([...pairs, ...pairs]).keys()]).toEqual([JAVA_REQUEST_ID]);
    expect(pairsByJavaId(undefined).size).toBe(0);
  });

  it('keeps the fold’s steps of its current move, newest attempt first, in order', () => {
    expect(foldSteps(undefined)).toEqual([]);
    expect(foldSteps(mirrorIn(COMMISSIONING))).toEqual([]);
    const steps = foldSteps(mirrorIn(BUILDING));
    expect(steps.map((step) => [step.position, step.id])).toEqual([
      [0, 102],
      [1, 103],
      [2, 104],
      [3, 105],
    ]);
    const retried = mirrorIn(BUILDING);
    retried.checkout?.steps?.unshift({ ...retried.checkout.steps[1], id: 200, state: 'RUNNING' });
    expect(foldSteps(retried).find((step) => step.position === 2)?.id).toBe(200);
  });

  it('says the verdict of each kind, with its reason', () => {
    expect(mirrorVerdict(pairIn(GREEN), foldSteps(mirrorIn(GREEN)))).toEqual({
      kind: 'GREEN',
      badge: { label: 'green', tone: 'ok' },
      reason: null,
    });
    const red = mirrorVerdict(pairIn(RED), foldSteps(mirrorIn(RED)));
    expect(red.kind).toBe('RED');
    expect(red.reason).toBe(
      '“npm test” was stopped because it used more than its 2048 MB. The kernel stopped the step: it used more than 2048 MB.',
    );
    const plain = mirrorIn(RED);
    const failed = plain.checkout?.steps?.[0];
    if (failed) Object.assign(failed, { oomKilled: false, exitCode: 2, detail: null });
    expect(mirrorVerdict(pairIn(RED), foldSteps(plain)).reason).toBe(
      '“npm test” failed with exit code 2.',
    );
    expect(mirrorVerdict(pairIn(RED), []).reason).toBeNull();
    const blocked = mirrorVerdict(pairIn(BLOCKED), foldSteps(mirrorIn(BLOCKED)));
    expect(blocked.kind).toBe('BLOCKED');
    expect(blocked.reason).toContain('“build image” cannot run here yet: Building images');
    expect(mirrorVerdict(pairIn(BLOCKED), []).reason).toBe(
      'A step of the build cannot run here yet.',
    );
    expect(mirrorVerdict(pairIn(BUILDING), []).reason).toBe('The build is running.');
    expect(mirrorVerdict(pairIn(COMMISSIONING), [])).toEqual({
      kind: 'PENDING',
      badge: { label: 'pending', tone: 'neutral' },
      reason: 'The build has not started.',
    });
    const superseded = {
      ...pairIn(GREEN),
      release: { ...pairIn(GREEN)?.release, buildState: 'SUPERSEDED' },
    };
    expect(mirrorVerdict(superseded as ShadowPair, []).reason).toBe(
      'A newer fold replaced this one.',
    );
    expect(mirrorVerdict(undefined, []).kind).toBe('PENDING');
  });

  it('lists the steps with their memory, target, duration and notes', () => {
    const lines = stepLines(foldSteps(mirrorIn(BUILDING)), TARGETS, NOW);
    expect(
      lines.map((line) => [line.name, line.badge.label, line.memory, line.target, line.duration]),
    ).toEqual([
      ['checkout', 'succeeded', 'no lease', 'lab', '0s'],
      ['npm ci', 'succeeded', 'no lease', 'lab', '0s'],
      ['npm test', 'running', '2048 MB', 'lab', '2m 0s'],
      ['submit reports', 'queued', '–', '–', '–'],
    ]);
    // qits-3669: a step whose lease is still queued for a target with room is LEASED, with no
    // target and no start yet.
    const [waiting] = stepLines(foldSteps(mirrorIn(MEMORY)).slice(2), TARGETS, NOW);
    expect([waiting.badge.label, waiting.memory, waiting.target, waiting.duration]).toEqual([
      'leased',
      '4096 MB',
      '–',
      '–',
    ]);
    expect(waiting.note).toBe('Waiting for 4096 MB of release memory.');
    const asking = { ...foldSteps(mirrorIn(MEMORY))[2], state: 'STARTING' as const };
    expect(stepLines([asking], TARGETS, NOW)[0].note).toBe(
      'Waiting for 4096 MB of release memory.',
    );
    const placed = { ...foldSteps(mirrorIn(MEMORY))[2], targetId: TARGET_ID };
    expect(stepLines([placed], TARGETS, NOW)[0].note).toBeNull();
    const [failed] = stepLines(foldSteps(mirrorIn(RED)).slice(2), TARGETS, NOW);
    expect(failed.note).toBe('Stopped for using more than its 2048 MB.');
    expect(failed.failed).toBe(true);
    const [owed] = stepLines(foldSteps(mirrorIn(BLOCKED)).slice(2), undefined, NOW);
    expect(owed.note).toContain('Building images needs BuildKit');
    expect(targetName(TARGET_ID, undefined)).toBe(TARGET_ID);
    expect(targetName(null, TARGETS)).toBe('–');
  });

  it('says the volume, with its target named and its runner connected, upgrading or not', () => {
    expect(volumeLine(undefined, TARGETS)).toBeNull();
    expect(volumeLine(mirrorIn(COMMISSIONING), TARGETS)).toEqual({
      workKey: 'rel-csa-rr-1',
      badge: { label: 'commissioning', tone: 'waiting' },
      target: 'not placed yet',
      connection: null,
      detail:
        'qits-system did not hold the volume; it is asked again: no target has room for the volume',
    });
    const at = (target: TargetName) => volumeLine(mirrorIn(GREEN), [target])?.connection;
    expect(at(TARGETS[0])).toBe('CONNECTED');
    expect(at({ ...TARGETS[0], connected: false })).toBe('DISCONNECTED');
    // qits-3630: a runner draining for its upgrade takes no new leases, but is not disconnected.
    expect(at({ ...TARGETS[0], connected: false, connectionState: 'UPGRADING' })).toBe('UPGRADING');
    expect(at({ ...TARGETS[0], connected: false, connectionState: 'DISCONNECTED' })).toBe(
      'DISCONNECTED',
    );
    expect(volumeLine(mirrorIn(GREEN), [])).toMatchObject({ target: TARGET_ID, connection: null });
  });

  it('lists the worktrees fold first, and the gates', () => {
    expect(
      worktreeLines(mirrorIn(GREEN)).map((line) => [line.kind, line.name, line.commit]),
    ).toEqual([
      ['fold', 'fold', '00000000'],
      ['source', 'ticket/qits-12', '00000000'],
    ]);
    expect(worktreeLines(undefined)).toEqual([]);
    // qits-3669: a fold whose build step is next or runs is in BUILD, under way like its checkout.
    expect(worktreeLines(mirrorIn(BUILDING))[0].badge).toEqual({ label: 'build', tone: 'waiting' });
    // Every fold has its four gates, each with its sentence, in the service's order.
    expect(
      gateLines(mirrorIn(RED)).map((gate) => [gate.label, gate.badge.label, gate.detail]),
    ).toEqual([
      ['Automations', 'passed', 'No automation is owed on this fold.'],
      ['Upstream releases', 'passed', 'No upstream release is in flight.'],
      ['Build', 'failed', expect.stringContaining('build/npm test failed')],
      ['Approval', 'pending', 'Waits for the gates before it.'],
    ]);
    // A request with no fold yet has no gate.
    expect(gateLines(mirrorIn(COMMISSIONING))).toEqual([]);
  });

  it('compares the two flows', () => {
    expect(comparisonLine(pairIn(RED) as ShadowPair)).toBe(
      'Java flow: green after 8m 20s. New service: red after 4m 0s. The verdicts differ.',
    );
    expect(comparisonLine(pairIn(BUILDING) as ShadowPair)).toBe(
      'Java flow: no verdict yet. New service: no verdict yet.',
    );
    expect(formatSeconds(null)).toBe('–');
    expect(formatSeconds(75)).toBe('1m 15s');
  });

  it('gives a list row its chip: not mirrored, or the mirror’s id and verdict', () => {
    expect(shadowChip(undefined)).toMatchObject({ label: 'not mirrored', tone: 'neutral' });
    expect(shadowChip(pairIn(UNMIRRORED)).title).toContain(
      'Repository contract-suite-app has no short slug yet',
    );
    const unmirrored = pairIn(UNMIRRORED) as ShadowPair;
    expect(shadowChip({ ...unmirrored, detail: '' as never }).title).toBe(
      'The new release service has no mirror of this request.',
    );
    expect(shadowChip(pairIn(RED))).toEqual({
      label: 'csa-rr-1: red',
      tone: 'failed',
      title:
        'csa-rr-1 is rejected. Java flow: green after 8m 20s. New service: red after 4m 0s. The verdicts differ.',
    });
  });

  it('lists the pairs for the Shadow run page', () => {
    const pairs = [
      pairIn(GREEN),
      pairIn(RED),
      pairIn(BUILDING),
      pairIn(UNMIRRORED),
    ] as ShadowPair[];
    expect(
      pairLines(pairs).map((line) => [
        line.releaseQualifiedId,
        line.java.label,
        line.release.label,
        line.agreement.label,
      ]),
    ).toEqual([
      ['csa-rr-1', 'green', 'green', 'agree'],
      ['csa-rr-1', 'green', 'red', 'differ'],
      ['csa-rr-1', 'no verdict', 'no verdict', 'open'],
      ['–', 'no verdict', 'no verdict', 'open'],
    ]);
    expect(pairLines(pairs)[3].detail).toContain('no short slug');
  });
});

describe('the shadow run’s events', () => {
  const event = (name: string, payload: object) => ({ name, payload: JSON.stringify(payload) });

  it('asks for the new service’s events by their prefixed names', () => {
    expect(MIRROR_EVENTS).toContain('shadow.ReleaseRequestStepChanged');
    expect(MIRROR_EVENTS.every((name) => name.startsWith('shadow.'))).toBe(true);
  });

  it('follows the mirror by its id, and only the new service’s events', () => {
    const step = event('shadow.ReleaseRequestStepChanged', { releaseRequestId: MIRROR_ID });
    expect(aboutMirror(step, MIRROR_ID)).toBe(true);
    expect(aboutMirror(step, undefined)).toBe(false);
    expect(
      aboutMirror(event('ReleaseRequestChanged', { releaseRequestId: MIRROR_ID }), MIRROR_ID),
    ).toBe(false);
  });

  it('follows a pair by either request, and a new mirror in the repository', () => {
    const ids = { javaId: JAVA_REQUEST_ID, mirrorId: MIRROR_ID, repoId: REPO_ID };
    expect(aboutPair(event('BuildSuccessful', { releaseRequestId: JAVA_REQUEST_ID }), ids)).toBe(
      true,
    );
    expect(aboutPair(event('BuildSuccessful', { releaseRequestId: 'other' }), ids)).toBe(false);
    expect(
      aboutPair(event('shadow.ReleaseRequestStepChanged', { releaseRequestId: MIRROR_ID }), ids),
    ).toBe(true);
    const opened = event('shadow.ReleaseRequestStateChanged', {
      releaseRequestId: 'new',
      repoId: REPO_ID,
    });
    expect(aboutPair(opened, { javaId: JAVA_REQUEST_ID, repoId: REPO_ID })).toBe(true);
    expect(aboutPair(opened, { javaId: JAVA_REQUEST_ID, repoId: 'elsewhere' })).toBe(false);
    expect(
      aboutPair(event('shadow.ReleaseRequestStepChanged', { releaseRequestId: 'x' }), ids),
    ).toBe(false);
    expect(aboutPair(event('ReleaseRequestChanged', {}), {})).toBe(false);
  });

  it('follows a list’s pairs by its repository', () => {
    expect(aboutPairs(event('ReleaseRequestChanged', { repoId: REPO_ID }))).toBe(true);
    expect(aboutPairs(event('ReleaseRequestChanged', { repoId: REPO_ID }), REPO_ID)).toBe(true);
    expect(aboutPairs(event('ReleaseRequestChanged', { repoId: 'other' }), REPO_ID)).toBe(false);
    expect(aboutPairs(event('shadow.ReleaseRequestStepChanged', {}), REPO_ID)).toBe(true);
  });
});

describe('pairSums (qits-3380)', () => {
  const side = (verdict: string | null, seconds: number | null) => ({
    verdict,
    secondsToVerdict: seconds,
  });
  const pair = (same: boolean | null, java: number | null, release: number | null) =>
    ({
      same,
      java: side(java === null ? null : 'GREEN', java),
      release: side(release === null ? null : 'GREEN', release),
    }) as unknown as ShadowPair;

  it('counts agreement and takes each side’s median time to verdict', () => {
    expect(pairSums([pair(true, 60, 30), pair(false, 120, 90), pair(null, 300, null)])).toEqual({
      pairs: 3,
      bothVerdicts: 2,
      sameVerdict: 1,
      differentVerdict: 1,
      javaMedian: '2m 0s',
      releaseMedian: '1m 0s',
    });
  });

  it('has no median without verdicts', () => {
    expect(pairSums([])).toMatchObject({ pairs: 0, javaMedian: '–', releaseMedian: '–' });
  });
});
