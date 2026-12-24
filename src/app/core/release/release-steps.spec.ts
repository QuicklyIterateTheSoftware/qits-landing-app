import { convertToParamMap } from '@angular/router';
import { releaseGoldenMasters } from '../../../testing/golden-masters';
import type { ProjectReleaseSteps } from './release-steps.consumes';
import {
  cancelRefusal,
  clockTime,
  endedAs,
  filtered,
  formatMb,
  formatUntil,
  isLiveStep,
  overdue,
  placementNode,
  placementNow,
  queueChip,
  queueForecast,
  queueForecastAt,
  requestRefOf,
  stepParams,
  stepTarget,
  rerunNote,
  rerunRefusal,
  stepDuration,
  stepFiltersOf,
  stepQueryOf,
  stepSections,
  stepStateLabel,
  stepTone,
  worktreeAndPlace,
} from './release-steps';

const STEPS = 'a project with steps running, next and waiting';
const recorded = releaseGoldenMasters.body<ProjectReleaseSteps>(STEPS, 'listProjectReleaseSteps');
const NOW = Date.parse('2026-01-01T12:00:00Z');

describe('stepSections', () => {
  it('cuts the answer into its groups and keeps each group in the answer’s order', () => {
    const steps = recorded.steps ?? [];
    const sections = stepSections(steps);
    expect(sections.map((section) => section.group)).toEqual([
      'RUNNING',
      'NEXT',
      'WAITING',
      'FINISHED',
    ]);
    // Concatenated, the groups are the answer as it came: nothing is sorted.
    expect(sections.flatMap((section) => section.steps.map((step) => step.id))).toEqual(
      steps.map((step) => step.id),
    );
  });

  it('keeps an order the page would not choose, and leaves empty groups out', () => {
    const finished = (id: number, finishedAt: string) => ({
      id,
      finishedAt,
      queue: { group: 'FINISHED' },
    });
    const steps = [finished(1, '2026-01-01T10:00:00Z'), finished(2, '2026-01-01T11:00:00Z')];
    const sections = stepSections(steps);
    expect(sections).toHaveLength(1);
    expect(sections[0].steps.map((step) => step.id)).toEqual([1, 2]);
  });

  it('shows a STOPPED step apart, after the waiting ones (qits-3973)', () => {
    const steps = [
      { id: 1, queue: { group: 'STOPPED' } },
      { id: 2, queue: { group: 'FINISHED' } },
      { id: 3, queue: { group: 'WAITING' } },
    ];
    expect(stepSections(steps).map((section) => [section.group, section.label])).toEqual([
      ['WAITING', 'Waiting'],
      ['STOPPED', 'Stopped'],
      ['FINISHED', 'Finished'],
    ]);
  });

  it('puts a step of a group it does not know with the finished ones', () => {
    expect(stepSections([{ queue: { group: 'LATER' } }])[0].group).toBe('FINISHED');
  });
});

describe('step states', () => {
  it('tells live steps from ended ones', () => {
    expect(['QUEUED', 'LEASED', 'RUNNING', 'OWED'].every(isLiveStep)).toBe(true);
    expect(['SUCCEEDED', 'FAILED', 'SKIPPED', null].some(isLiveStep)).toBe(false);
  });

  it('gives each state its tone and words', () => {
    expect(stepTone('SUCCEEDED')).toBe('ok');
    expect(stepTone('FAILED')).toBe('failed');
    expect(stepTone('RUNNING')).toBe('waiting');
    expect(stepTone('QUEUED')).toBe('neutral');
    expect(stepStateLabel('RUNNING')).toBe('running');
    expect(stepStateLabel(undefined)).toBe('unknown');
  });
});

describe('queue', () => {
  it('names a place in the queue as a chip', () => {
    expect(queueChip({ group: 'RUNNING' })).toEqual({ label: 'running', tone: 'ok' });
    expect(queueChip({ group: 'NEXT', position: 2 })).toEqual({
      label: 'next #2',
      tone: 'waiting',
    });
    expect(queueChip({ group: 'NEXT' })?.label).toBe('next');
    expect(queueChip({ group: 'WAITING' })?.label).toBe('waiting');
    expect(queueChip({ group: 'STOPPED' })).toEqual({ label: 'stopped', tone: 'neutral' });
    expect(queueChip({ group: 'FINISHED' })).toBeNull();
    expect(queueChip(null)).toBeNull();
  });

  it('says when a prediction is, from now', () => {
    expect(formatUntil('2026-01-01T12:04:10Z', NOW)).toBe('in 4m 10s');
    expect(formatUntil('2026-01-01T11:00:00Z', NOW)).toBe('any moment');
    expect(formatUntil(null, NOW)).toBe('');
    expect(formatUntil('not a time', NOW)).toBe('');
  });

  it('says what the queue predicts, by the time left and by the clock', () => {
    const next = {
      group: 'NEXT',
      predictedStartAt: '2026-01-01T12:02:00Z',
      predictedFinishAt: '2026-01-01T12:07:00Z',
    };
    expect(queueForecast(next, NOW)).toBe('starts in 2m 0s · done in 7m 0s');
    expect(queueForecast({ ...next, group: 'RUNNING' }, NOW)).toBe('done in 7m 0s');
    expect(queueForecast({ ...next, group: 'FINISHED' }, NOW)).toBe('');
    expect(queueForecastAt(next)).toBe('starts 12:02 UTC · done 12:07 UTC');
    expect(queueForecastAt({ ...next, group: 'RUNNING' })).toBe('done 12:07 UTC');
    expect(queueForecastAt(undefined)).toBe('');
    expect(clockTime('2026-01-01T14:05:59Z')).toBe('14:05 UTC');
  });
});

describe('step facts', () => {
  it('says memory in MB', () => {
    expect(formatMb(4000)).toBe('4000 MB');
    expect(formatMb(null)).toBe('–');
  });

  it('counts a running step from its start, and shows an ended one’s duration', () => {
    const running = {
      state: 'RUNNING',
      startedAt: '2026-01-01T11:56:55Z',
      expectedSeconds: 240,
    };
    expect(stepDuration(running, NOW)).toBe('3m 5s of ~4m 0s');
    expect(overdue(running, NOW)).toBe(false);
    expect(overdue({ ...running, startedAt: '2026-01-01T11:50:00Z' }, NOW)).toBe(true);
    expect(stepDuration({ state: 'SUCCEEDED', durationSeconds: 100 }, NOW)).toBe('1m 40s');
    expect(stepDuration({ state: 'QUEUED', expectedSeconds: 300 }, NOW)).toBe('~5m 0s');
    expect(stepDuration({ state: 'QUEUED' }, NOW)).toBe('–');
    expect(overdue({ state: 'SUCCEEDED', durationSeconds: 999, expectedSeconds: 1 }, NOW)).toBe(
      false,
    );
  });

  it('says how a step ended', () => {
    const failed = (recorded.steps ?? []).find((step) => step.state === 'FAILED')!;
    expect(endedAs(failed)).toBe('exit 1 · the step failed');
    expect(endedAs({ state: 'FAILED', exitCode: 137, oomKilled: true, failure: 'MEMORY' })).toBe(
      'exit 137 · killed: out of memory',
    );
    expect(endedAs({ state: 'FAILED', failure: 'MEMORY' })).toBe('not enough memory');
    expect(endedAs({ state: 'FAILED', failure: 'CANCELLED' })).toBe('cancelled');
    expect(endedAs({ state: 'SUCCEEDED', exitCode: 0 })).toBe('');
    expect(endedAs({ state: 'FAILED', failure: 'NEW_KIND' })).toBe('new_kind');
    expect(endedAs({ state: 'RUNNING', exitCode: 1 })).toBe('');
  });

  it('names a step’s request by its qualified id, and addresses its doors by it', () => {
    expect(requestRefOf({ requestQualifiedId: 'csa-rr-3' })).toBe('csa-rr-3');
    const step = { id: 7, requestQualifiedId: 'csa-rr-3', projectSlug: 'contract' };
    expect(stepParams(step)).toEqual({
      path: { repoId: '-', requestId: 'csa-rr-3', stepRunId: 7 },
      query: { project: 'contract' },
    });
    // An old request may not know its project: its qualified id alone names it.
    expect(stepParams({ ...step, projectSlug: null }).query).toEqual({});
  });

  it('names where a step runs, and never by an id', () => {
    const startedAt = '2026-01-01T00:00:00Z';
    expect(stepTarget({ targetName: 'workstation', startedAt }, 'no target yet')).toBe(
      'workstation',
    );
    expect(stepTarget({ targetName: null }, 'no target yet')).toBe('no target yet');
    expect(stepTarget({ targetName: null, startedAt }, 'no target yet')).toBe(
      'a target without a known name',
    );
  });
});

describe('filters', () => {
  it('reads the filters from the query and sends only those set', () => {
    const filters = stepFiltersOf(
      convertToParamMap({ state: 'next', repository: ' contract-suite-app ', request: 'csa-rr-3' }),
    );
    expect(filters).toEqual({
      state: 'NEXT',
      repository: 'contract-suite-app',
      request: 'csa-rr-3',
    });
    expect(filtered(filters)).toBe(true);
    expect(stepQueryOf(filters)).toEqual({
      state: 'NEXT',
      repository: 'contract-suite-app',
      request: 'csa-rr-3',
    });
  });

  it('drops a state it does not offer', () => {
    expect(stepFiltersOf(convertToParamMap({ state: 'stopped' })).state).toBe('STOPPED');
    const filters = stepFiltersOf(convertToParamMap({ state: 'everything' }));
    expect(filters.state).toBe('');
    expect(filtered(filters)).toBe(false);
    expect(stepQueryOf(filters)).toEqual({});
  });
});

describe('refusals', () => {
  it('shows the service’s 409 message as it is, else says what a 409 means', () => {
    const refused = releaseGoldenMasters.body<{ message: string }>(
      'a mirrored release request whose build failed',
      'cancelReleaseRequestStep',
    );
    expect(cancelRefusal(409, refused.message)).toBe(refused.message);
    expect(cancelRefusal(409, undefined)).toContain('it has ended, or it is a publish step');
    expect(rerunRefusal(409, undefined)).toContain('its pipeline still runs');
    expect(rerunRefusal(409, 'The pipeline still runs.')).toBe('The pipeline still runs.');
  });

  it('says what other refusals mean', () => {
    expect(cancelRefusal(503, undefined)).toBe('The checkout is busy. Try again in a moment.');
    expect(cancelRefusal(403, undefined)).toBe('You may not cancel this step (403).');
    expect(rerunRefusal(0, undefined)).toBe(
      'Could not run this step again: qits-release did not answer.',
    );
    expect(rerunRefusal(500, 'boom')).toBe('Could not run this step again: 500 boom.');
  });

  it('says what a rerun runs again', () => {
    const rerun = releaseGoldenMasters.body<{ scope: string; detail: string }>(
      'a mirrored release request whose build failed',
      'rerunReleaseRequestStep',
    );
    expect(rerunNote(rerun.scope, rerun.detail)).toBe(
      `Running again: the fold’s pipeline. ${rerun.detail}`,
    );
    expect(rerunNote(undefined, undefined)).toBe('Running again: the pipeline.');
  });
});

describe('placementNode and placementNow (qits-3961)', () => {
  it('shows the node and the memory its container holds, and what it waits for', () => {
    expect(placementNode({ node: 'laptop', memoryMb: 6000, requestedMb: null })).toBe(
      'laptop · 6000 MB',
    );
    expect(placementNode({ node: 'laptop', memoryMb: 1000, requestedMb: 6000 })).toBe(
      'laptop · 1000 → 6000 MB',
    );
    expect(placementNode({ requestedMb: 2000 })).toBe('0 → 2000 MB');
    expect(placementNode({})).toBe('');
    expect(placementNode(null)).toBe('');
  });

  it('says the step it runs, since when', () => {
    expect(
      placementNow({ phase: 'build', step: 'npm test', since: '2026-12-15T14:05:00Z', wait: null }),
    ).toEqual({ label: 'runs build/npm test since 14:05 UTC', detail: '', running: true });
  });

  it('says what it waits for, on which node, and why', () => {
    expect(
      placementNow({
        phase: 'build',
        step: 'test',
        wait: 'MEMORY',
        waitNode: 'laptop',
        detail: 'full',
      }),
    ).toEqual({ label: 'waits for memory on laptop', detail: 'full', running: false });
    expect(
      placementNow({ wait: 'APPROVAL', detail: 'Waits for approval by a person.' })?.label,
    ).toBe('waits for approval');
    expect(placementNow({ wait: 'SOMETHING_NEW' })?.label).toBe('waits for something_new');
  });

  it('says nothing for an ended request or an older answer', () => {
    expect(placementNow({})).toBeNull();
    expect(placementNow(undefined)).toBeNull();
  });
});

describe('worktreeAndPlace', () => {
  it('names each kind of worktree and where its job runs, in words', () => {
    const said = (worktreeKind: string, worktree: string, place: string | null) =>
      worktreeAndPlace({ worktreeKind, worktree, place });
    expect(said('RELEASE', '2026.1222.2044', 'PREPARER')).toBe(
      'release 2026.1222.2044 · on the preparer',
    );
    expect(said('FOLD', 'rel/csa-rr-1/fold', 'CONTAINER')).toBe(
      'fold build · in the request’s container',
    );
    expect(said('AUTOMATION', 'pacts-go', 'PREPARER')).toBe(
      'automation pacts-go · on the preparer',
    );
    expect(said('SOURCE', 'ticket/qits-1', 'CONTAINER')).toBe(
      'source ticket/qits-1 · in the request’s container',
    );
  });

  it('says no place for a step older than jobs, and an unknown kind by its name', () => {
    expect(worktreeAndPlace({ worktreeKind: 'FOLD', worktree: 'x', place: null })).toBe(
      'fold build',
    );
    expect(worktreeAndPlace({ worktreeKind: 'NEW', worktree: 'x', place: 'NEW' })).toBe('x');
  });
});
