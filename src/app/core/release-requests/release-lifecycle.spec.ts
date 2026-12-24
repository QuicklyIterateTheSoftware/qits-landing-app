import { automation, recordedRequest, releaseRequest } from '../../../testing/release-request';
import type { ReleaseRequest } from './release-request.consumes';
import {
  attentionOf,
  hasGenericGates,
  type LifecycleRequest,
  lifecycleSummary,
  releaseLifecycle,
  stageState,
  stepStateOf,
} from './release-lifecycle';

// Pure rules, so requests changed by hand from a recorded one, typed as the contract has them.

type Pipeline = NonNullable<LifecycleRequest['pipeline']>;

const phase = (name: string, state: string, runId: string | null = null) =>
  ({ phase: name, state, runId, detail: null }) satisfies Pipeline['phases'][number];

const gate = (between: string, kind: string, state: string, detail: string | null = null) =>
  ({ between, kind, state, detail }) satisfies Pipeline['gates'][number];

const quality = (
  overrides: Partial<ReleaseRequest['qualityGates'][number]>,
): ReleaseRequest['qualityGates'][number] => ({
  ...releaseRequest().qualityGates[0],
  detail: null,
  ...overrides,
});

/** A request whose gates are its pipeline's alone, so they carry no label. */
const base: LifecycleRequest = releaseRequest({
  state: 'PENDING',
  qualityGates: [],
  pipeline: null,
});

/** A pending request: QA running, CI and automations pending. */
const pending: LifecycleRequest = {
  ...base,
  pipeline: {
    phases: [phase('QA', 'RUNNING', 'qa-run')],
    gates: [
      gate('QA_PUBLISH', 'CI', 'PENDING'),
      gate('PRE_RUN_QA', 'AUTOMATIONS', 'PENDING'),
      gate('DEPLOY_FINALIZED', 'DEPLOYMENT', 'PENDING'),
    ],
  },
};

/** A finalized request with no deployment: QA and publish green, the tag on main. */
const FINALIZED_PIPELINE: Pipeline = {
  phases: [phase('QA', 'SUCCESS', 'qa'), phase('PUBLISH', 'SUCCESS', 'pub')],
  gates: [
    gate('QA_PUBLISH', 'CI', 'PASSED'),
    gate('PRE_RUN_QA', 'AUTOMATIONS', 'PASSED'),
    gate('PUBLISH_DEPLOY', 'PUBLISH', 'PASSED', 'finished green'),
  ],
};
const finalized: LifecycleRequest = {
  ...base,
  state: 'FINALIZED',
  version: '2026.1009.181430',
  releasedSha: 'bbbbbbb2',
  mergedToMainAt: '2026-10-09T18:19:20Z',
  pipeline: FINALIZED_PIPELINE,
};

const labels = (request: LifecycleRequest) =>
  releaseLifecycle(request).map((stage) => [stage.label, stage.state]);

describe('release lifecycle', () => {
  it('draws every stage, top to bottom, whatever the request has reached', () => {
    expect(labels(pending)).toEqual([
      ['P1 · Merge & automations', 'running'],
      ['P2 · Test', 'running'],
      ['P3 · Quality gates', 'pending'],
      ['P4 · Publish', 'pending'],
      ['P5 · Deployment', 'pending'],
      ['P6 · Deployment quality gates', 'pending'],
      ['→ Finalized', 'pending'],
    ]);
  });

  it('marks the first unsettled stage as current, with QA beside the fold, and greys the rest', () => {
    const stages = releaseLifecycle(pending);
    expect(stages.map((stage) => [stage.current, stage.future])).toEqual([
      [true, false],
      [true, false],
      [false, true],
      [false, true],
      [false, true],
      [false, true],
      [false, true],
    ]);
  });

  it('names each gate as its own row, with the approval always among them', () => {
    const gates = releaseLifecycle(pending)[2].steps;
    expect(gates.map((step) => [step.label, step.word])).toEqual([
      ['Tests passed', 'pending'],
      ['Approval', 'not required'],
    ]);
    expect(gates[1].state).toBe('skipped');
  });

  it('asks a person on the approval while a pending request waits for one', () => {
    const asked = releaseLifecycle({
      ...pending,
      approvalRequired: true,
      approvalState: 'WAITING',
      pipeline: { phases: [], gates: [gate('QA_PUBLISH', 'APPROVAL', 'PENDING')] },
    })[2].steps;
    expect(asked.map((step) => [step.label, step.asks ?? false])).toEqual([['Approval', true]]);
  });

  it('says a deploying request’s rollback is not reported, and skips deployment otherwise', () => {
    const deploying = releaseLifecycle(pending);
    expect(deploying[5].steps.map((step) => [step.label, step.state])).toEqual([
      ['Deployment live', 'pending'],
      ['Not rolled back', 'not-reported'],
    ]);
    const plain = releaseLifecycle(finalized);
    expect([plain[4].state, plain[5].state]).toEqual(['skipped', 'skipped']);
  });

  it('settles a finalized request: every stage passed or skipped, none current', () => {
    const stages = releaseLifecycle(finalized);
    expect(stages.map((stage) => stage.state)).toEqual([
      'passed',
      'passed',
      'passed',
      'passed',
      'skipped',
      'skipped',
      'passed',
    ]);
    expect(stages.some((stage) => stage.current)).toBe(false);
    expect(stages[3].steps.map((step) => [step.label, step.word])).toEqual([
      ['Tag the release', '2026.1009.181430'],
      ['Release run of the tag', 'success'],
      ['Release pipeline of the tag green', 'passed'],
    ]);
  });

  it('shows a skipped deployment as skipped, never as live, with no rerun (qits-5142)', () => {
    const skipped: LifecycleRequest = {
      ...finalized,
      pipeline: {
        phases: [...FINALIZED_PIPELINE.phases, phase('DEPLOY', 'SKIPPED', 'd')],
        gates: [...FINALIZED_PIPELINE.gates, gate('DEPLOY_FINALIZED', 'DEPLOYMENT', 'SKIPPED')],
      },
    };
    const stages = releaseLifecycle(skipped);
    expect(stages[4].state).toBe('skipped');
    expect(stages[4].steps[0]).toMatchObject({ word: 'skipped', rerunnable: false });
    expect(stages[5].state).toBe('skipped');
    expect(stages[5].steps.map((step) => [step.label, step.word, step.detail])).toEqual([
      ['Deployment', 'skipped', 'not deployed: the application is retired'],
    ]);
    expect(stages.some((stage) => stage.current)).toBe(false);
    expect(lifecycleSummary(skipped).map((point) => point.key)).not.toContain('deploy');
  });

  it('shows a conflicted fold as failed, and links the QA run but never the deployment id as one', () => {
    const conflicted = releaseLifecycle({
      ...pending,
      state: 'CONFLICTED',
      mergedSha: null,
      conflict: { conflicts: [{ path: 'pom.xml' }] },
      pipeline: {
        phases: [phase('QA', 'FAILED', 'qa'), phase('DEPLOY', 'RUNNING', 'deployment-request')],
        gates: [],
      },
    });
    expect(conflicted[0].steps[0]).toMatchObject({ state: 'failed', word: 'conflicted' });
    expect(conflicted[1].steps[0]).toMatchObject({ runId: 'qa', rerunnable: false });
    expect(conflicted[4].steps[0]).toMatchObject({
      runId: null,
      deploymentRequestId: 'deployment-request',
    });
  });

  it('offers no phase again while the sources do not fold; the fold says what to repair (qits-5232)', () => {
    const offered = (state: LifecycleRequest['state']) =>
      releaseLifecycle({
        ...pending,
        state,
        pipeline: { phases: [phase('QA', 'FAILED', 'qa')], gates: [] },
      })[1].steps[0].rerunnable;
    expect(offered('REJECTED')).toBe(true);
    expect(offered('SOURCE_MISSING')).toBe(false);
    expect(offered('CONFLICTED')).toBe(false);
  });

  it('draws the backend’s generic gate shape as it comes: label, position, sub-checks, run', () => {
    const gates = [
      quality({
        kind: 'SECURITY',
        label: 'No known vulnerability',
        position: 'AFTER_QA',
        state: 'FAILED',
        detail: '1 critical',
        runId: 'scan',
        checks: ['CVE-2026-1'],
      }),
      quality({ kind: 'SMOKE', label: 'Smoke test', position: 'AFTER_DEPLOY', state: 'PASSED' }),
    ];
    expect(hasGenericGates(gates)).toBe(true);
    expect(hasGenericGates([{ kind: 'CI', state: 'PASSED' }])).toBe(false);
    const stages = releaseLifecycle({ ...pending, qualityGates: gates });
    expect(stages[2].steps[0]).toMatchObject({
      label: 'No known vulnerability',
      state: 'failed',
      detail: '1 critical',
      runId: 'scan',
      // A check is a name; it stands as its gate does.
      checks: [{ name: 'CVE-2026-1', state: 'failed', word: 'failed', detail: null }],
    });
    // The backend says which checks it has, so nothing is added as not reported.
    expect(stages[5].steps.map((step) => step.label)).toEqual(['Smoke test']);
  });

  it('reads a not applicable automation as skipped, never as unknown', () => {
    expect(stepStateOf('NOT_APPLICABLE')).toBe('skipped');
    expect(stepStateOf('DEFERRED')).toBe('skipped');
  });

  it('reads the backend’s words as states, an unknown one as unknown', () => {
    expect(
      ['SUCCESS', 'FRESH', 'REQUESTED', 'WAITING', 'NOT_REQUIRED', 'WAIVED', 'SUPERSEDED', 'X'].map(
        stepStateOf,
      ),
    ).toEqual([
      'passed',
      'passed',
      'running',
      'pending',
      'skipped',
      'skipped',
      'pending',
      'unknown',
    ]);
  });

  it('sums a stage: a failure wins, then running; all passed or skipped is passed', () => {
    const step = (state: Parameters<typeof stageState>[0][number]['state']) =>
      ({ state }) as Parameters<typeof stageState>[0][number];
    expect(stageState([step('passed'), step('failed'), step('running')])).toBe('failed');
    expect(stageState([step('passed'), step('pending')])).toBe('running');
    expect(stageState([step('passed'), step('skipped')])).toBe('passed');
    expect(stageState([step('skipped')])).toBe('skipped');
  });
});

describe('lifecycle summary', () => {
  const line = (request: LifecycleRequest) =>
    lifecycleSummary(request).map((point) => [point.kind, point.label, point.shield]);

  it('lines up the automations’ cog, Test, the gates’ shield, publish, deployment and its gates', () => {
    const points = lifecycleSummary(pending, [
      automation({ kind: 'a', label: 'Entity diagram', state: 'FRESH' }),
      automation({
        kind: 'b',
        label: 'Estate pins',
        state: 'RUNNING',
        detail: 'pins 2 submodules',
      }),
      automation({ kind: 'c', label: 'Baselines', state: 'REQUESTED' }),
      automation({
        kind: 'd',
        label: 'Screenshot baselines',
        state: 'NOT_APPLICABLE',
        detail: 'no frontend',
      }),
    ]);
    expect(points.map((point) => [point.kind, point.label, point.count])).toEqual([
      ['cog', 'Merge and automations', '2/4 · 1 skipped'],
      ['chip', 'Test', undefined],
      ['shield', 'Quality gates', undefined],
      ['chip', 'Publish', undefined],
      ['chip', 'Deploy', undefined],
      ['shield', 'Deployment gates', undefined],
      ['chip', 'Finalized', undefined],
    ]);
    expect(points[0].title).toBe(
      'Merge and automations\nMerge: folded\nEntity diagram: fresh\n' +
        'Estate pins: running — pins 2 submodules\nBaselines: requested\n' +
        'Skipped: Screenshot baselines — no frontend',
    );
    expect(points[2].title).toContain('Tests passed: pending');
  });

  it('counts a deferred automation apart, as checked by QA', () => {
    const [cog] = lifecycleSummary(finalized, [
      automation({ kind: 'a', label: 'Estate pins', state: 'FRESH' }),
      automation({ kind: 'b', label: 'Entity diagram', state: 'DEFERRED' }),
    ]);
    expect([cog.state, cog.count]).toEqual(['passed', undefined]);
    expect(cog.title).toBe(
      'Merge and automations\nMerge: folded\nEstate pins: fresh\n' +
        'Skipped: Entity diagram — checked by QA',
    );
  });

  it('leaves out deployment when nothing deploys; a finalized request is all green', () => {
    expect(line(finalized)).toEqual([
      ['cog', 'Merge and automations', 'passed'],
      ['chip', 'Test', 'passed'],
      ['shield', 'Quality gates', 'passed'],
      ['chip', 'Publish', 'passed'],
      ['chip', 'Finalized', 'passed'],
    ]);
  });

  it('counts the merge alone, or the merge and the automations gate, without automation rows', () => {
    const [merged] = lifecycleSummary(base);
    expect([merged.state, merged.count]).toEqual(['passed', undefined]);
    // A list's row: the recorded gate says how the automations stand, and why.
    const [gated] = lifecycleSummary(
      recordedRequest('a mirrored release request whose automation runs'),
    );
    expect([gated.state, gated.count]).toEqual(['running', '1/2']);
    expect(gated.title).toContain('Automations: pending — Waiting for: screenshot-baselines.');
    const [conflicted] = lifecycleSummary({ ...base, state: 'CONFLICTED', mergedSha: null });
    expect([conflicted.state, conflicted.attention, conflicted.anchor]).toEqual([
      'failed',
      true,
      'check-fold',
    ]);
  });
});

describe('the automations step (qits-5158)', () => {
  const RUNS = 'a mirrored release request whose automation runs';
  const step = (...args: Parameters<typeof releaseLifecycle>) => {
    const { label, state, word, detail, attention = false } = releaseLifecycle(...args)[0].steps[1];
    expect(label).toBe('Automations');
    return { state, word, detail, attention };
  };

  it('shows the gate’s state and detail while the automations are not read', () => {
    expect(step(recordedRequest(RUNS))).toEqual({
      state: 'pending',
      word: 'pending',
      detail: 'Waiting for: screenshot-baselines.',
      attention: false,
    });
    expect(step(releaseRequest())).toMatchObject({
      state: 'passed',
      word: 'passed',
      detail: 'No automation is owed on this fold.',
    });
    // No gate either: nothing says that none apply.
    expect(step(base)).toMatchObject({ state: 'skipped', word: 'not reported' });
  });

  it('says none apply only when every row does not apply', () => {
    const none = automation({ state: 'NOT_APPLICABLE' });
    expect(step(releaseRequest(), [none, none])).toMatchObject({
      state: 'skipped',
      word: 'none apply',
    });
    expect(step(releaseRequest(), [none, automation({ state: 'FRESH' })]).word).toBe('');
    expect(step(releaseRequest(), [none, automation({ state: 'DEFERRED' })]).word).toBe('');
    expect(step(releaseRequest(), []).word).toBe('passed');
  });

  it('stands as its rows do, and asks for a person when one failed', () => {
    const request = recordedRequest(RUNS);
    const running = automation({ state: 'RUNNING' });
    expect(step(request, [running])).toMatchObject({ state: 'running', attention: false });
    expect(step(request, [running, automation()])).toMatchObject({
      state: 'failed',
      attention: true,
    });
  });

  it('follows the gate past a failed row a person waived', () => {
    const waived = releaseRequest({
      qualityGates: [
        quality({ state: 'PASSED', detail: 'A person waived the automations for this fold.' }),
      ],
    });
    expect(step(waived, [automation()])).toEqual({
      state: 'passed',
      word: 'passed',
      detail: 'A person waived the automations for this fold.',
      attention: false,
    });
    expect(lifecycleSummary(waived, [automation()])[0]).toMatchObject({
      state: 'passed',
      attention: false,
    });
  });

  it('follows the gate while it holds although every row is done', () => {
    const failed = releaseRequest({
      qualityGates: [quality({ state: 'FAILED', detail: 'The automations could not be decided.' })],
    });
    expect(step(failed, [automation({ state: 'FRESH' })])).toEqual({
      state: 'failed',
      word: 'failed',
      detail: 'The automations could not be decided.',
      attention: true,
    });
    expect(lifecycleSummary(failed, [automation({ state: 'FRESH' })])[0].state).toBe('failed');
  });

  it('is the only line about them: the quality gates do not repeat theirs', () => {
    const [, , gates] = releaseLifecycle(recordedRequest(RUNS), [automation({ state: 'RUNNING' })]);
    expect(gates.steps.map((entry) => entry.label)).toEqual([
      'Upstream releases',
      'Build',
      'Approval',
    ]);
  });
});

describe('a rejected request (qits-5158)', () => {
  it('gives the build’s verdict in words, with no check that is no name', () => {
    const [, , gates] = releaseLifecycle(
      recordedRequest('a mirrored release request whose build failed'),
    );
    const build = gates.steps.find((step) => step.label === 'Build');
    expect(build).toMatchObject({ state: 'failed', checks: [], attention: true });
    expect(build?.detail).toContain('build/npm test failed');
  });
});

describe('attention', () => {
  const gates = (ci: string, automations = 'PASSED'): Pipeline => ({
    phases: [],
    gates: [
      gate('QA_PUBLISH', 'CI', ci),
      gate('PRE_RUN_QA', 'AUTOMATIONS', automations),
      gate('QA_PUBLISH', 'APPROVAL', 'PENDING', 'Waiting for a person to approve'),
    ],
  });
  const waiting: LifecycleRequest = {
    ...base,
    approvalRequired: true,
    approvalState: 'WAITING',
    pipeline: gates('PASSED'),
  };

  it('asks for a person on an approval that waits: an amber shield, and Approve', () => {
    expect(attentionOf(waiting)).toEqual([
      {
        key: 'gate:QA_PUBLISH:APPROVAL',
        label: 'Approval',
        action: 'Approve',
        anchor: 'check-gate-QA_PUBLISH-APPROVAL',
      },
    ]);
    const shield = lifecycleSummary(waiting).find((point) => point.key === 'gates')!;
    expect([shield.shield, shield.attention, shield.anchor]).toEqual([
      'waiting',
      true,
      'check-gate-QA_PUBLISH-APPROVAL',
    ]);
    expect(shield.title).toContain('Approval: waiting — Waiting for a person to approve');
  });

  it('asks to resolve, not to approve, while a review thread is open (qits-3668)', () => {
    const threads = (satisfied: boolean) => ({
      ...waiting,
      approvalRequirements: [
        {
          id: 'threads-resolved',
          reason: 'Every review thread is resolved',
          admits: [],
          excludesAuthors: false,
          satisfiedBy: null,
          satisfied,
          detail: satisfied ? [] : ['thread a: Why?'],
        },
      ],
    });
    expect(attentionOf(threads(false)).map((point) => point.action)).toEqual(['Resolve']);
    expect(attentionOf(threads(true)).map((point) => point.action)).toEqual(['Approve']);
  });

  it('asks for a person on a failed gate, a failed automation and a conflict', () => {
    const failed = attentionOf({
      ...waiting,
      approvalRequired: false,
      pipeline: gates('FAILED'),
    });
    expect(failed.map((point) => [point.label, point.action, point.anchor])).toEqual([
      ['Tests passed', 'Look', 'failed-tests'],
    ]);
    expect(
      lifecycleSummary({ ...waiting, pipeline: gates('FAILED') }).find((p) => p.key === 'gates')
        ?.shield,
    ).toBe('failed');
    const held = attentionOf({
      ...waiting,
      approvalRequired: false,
      pipeline: gates('PASSED', 'FAILED'),
    });
    expect(held.map((point) => [point.label, point.anchor])).toEqual([
      ['Automations', 'check-automations'],
    ]);
    expect(
      attentionOf({ ...base, state: 'CONFLICTED', mergedSha: null }).map((point) => point.action),
    ).toEqual(['Resolve']);
  });

  it('asks for a person when a source branch is gone, though an earlier fold is named (qits-5171)', () => {
    const missing: LifecycleRequest = { ...base, state: 'SOURCE_MISSING' };
    expect(missing.mergedSha).toBeTruthy();
    expect(attentionOf(missing)).toEqual([
      { key: 'fold', label: 'Merge the sources', action: 'Resolve', anchor: 'check-fold' },
    ]);
    const [merge] = releaseLifecycle(missing)[0].steps;
    expect([merge.state, merge.word]).toEqual(['failed', 'source missing']);
    expect(merge.detail).toBe(
      'A source branch is gone from the git host. Push it again, or withdraw the request.',
    );
  });

  it('asks for nobody on a queued request: it only waits (qits-5171)', () => {
    const queued: LifecycleRequest = { ...base, state: 'QUEUED', mergedSha: null };
    expect(attentionOf(queued)).toEqual([]);
    expect(releaseLifecycle(queued)[0].steps[0].state).toBe('pending');
  });

  it('asks for nobody on a request that moves on its own', () => {
    expect(attentionOf(finalized)).toEqual([]);
    expect(attentionOf(pending)).toEqual([]);
  });
});

describe('the upstream-in-flight gate (epic qits-897)', () => {
  const held: LifecycleRequest = {
    ...pending,
    state: 'FOLDED',
    qualityGates: [
      quality({
        kind: 'upstream-in-flight',
        label: 'Upstream releases',
        state: 'PENDING',
        checks: ['qits-ci-frontend-rr-12', 'qits-ci-daemon-rr-3'],
      }),
      quality({ kind: 'ci', label: 'Build', state: 'PENDING', checks: ['npm test'] }),
    ],
  };

  it('marks the checks of that gate as overridable while it is PENDING, and no other gate’s', () => {
    const overridable = (request: LifecycleRequest) =>
      releaseLifecycle(request)
        .flatMap((stage) => stage.steps)
        .flatMap((step) => step.checks)
        .filter((check) => check.overridable)
        .map((check) => check.name);
    expect(overridable(held)).toEqual(['qits-ci-frontend-rr-12', 'qits-ci-daemon-rr-3']);
    const passed: LifecycleRequest = {
      ...held,
      qualityGates: held.qualityGates.map((gate) => ({ ...gate, state: 'PASSED' })),
    };
    expect(overridable(passed)).toEqual([]);
    // The service takes an override of a FOLDED request alone.
    expect(overridable({ ...held, state: 'SOURCE_MISSING' })).toEqual([]);
  });
});
