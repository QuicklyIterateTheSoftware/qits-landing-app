import {
  aboutProjectSteps,
  aboutStep,
  isStepChange,
  RELEASE_STEP_EVENTS,
  releaseEventName,
} from './release-step-events';

const event = (name: string, payload: object) => ({ name, payload: JSON.stringify(payload) });
const PROJECT = { id: 'project-uuid', slug: 'qits' };

describe('release step events', () => {
  it('asks for each event with and without the shadow prefix', () => {
    expect(RELEASE_STEP_EVENTS).toEqual([
      'ReleaseRequestStepChanged',
      'ReleaseRequestStateChanged',
      'ReleaseRequestChanged',
      'shadow.ReleaseRequestStepChanged',
      'shadow.ReleaseRequestStateChanged',
      'shadow.ReleaseRequestChanged',
    ]);
    expect(releaseEventName({ name: 'shadow.ReleaseRequestStepChanged' })).toBe(
      'ReleaseRequestStepChanged',
    );
    expect(isStepChange({ name: 'shadow.ReleaseRequestStepChanged' })).toBe(true);
    expect(isStepChange({ name: 'ReleaseRequestChanged' })).toBe(false);
  });

  it('matches an event of the project, by its id or slug, in either spelling', () => {
    for (const name of RELEASE_STEP_EVENTS) {
      expect(aboutProjectSteps(event(name, { projectId: 'project-uuid' }), PROJECT)).toBe(true);
    }
    expect(
      aboutProjectSteps(event('ReleaseRequestStepChanged', { projectId: 'qits' }), PROJECT),
    ).toBe(true);
    expect(
      aboutProjectSteps(event('ReleaseRequestStepChanged', { projectId: 'other' }), PROJECT),
    ).toBe(false);
    expect(
      aboutProjectSteps(event('WorkItemChanged', { projectId: 'project-uuid' }), PROJECT),
    ).toBe(false);
    expect(aboutProjectSteps(event('ReleaseRequestStepChanged', {}), undefined)).toBe(false);
  });

  it('matches a change of the step, or any event of its request', () => {
    const ids = { stepRunId: '322', requestQualifiedId: 'qits-rr-1' };
    expect(aboutStep(event('ReleaseRequestStepChanged', { stepRunId: 322 }), ids)).toBe(true);
    expect(aboutStep(event('shadow.ReleaseRequestStepChanged', { stepRunId: 322 }), ids)).toBe(
      true,
    );
    expect(
      aboutStep(
        event('ReleaseRequestStepChanged', {
          stepRunId: 321,
          releaseRequestQualifiedId: 'qits-rr-1',
        }),
        ids,
      ),
    ).toBe(true);
    expect(
      aboutStep(
        event('ReleaseRequestStateChanged', { releaseRequestQualifiedId: 'qits-rr-1' }),
        ids,
      ),
    ).toBe(true);
    expect(
      aboutStep(
        event('ReleaseRequestStepChanged', {
          stepRunId: 1,
          releaseRequestQualifiedId: 'qits-rr-2',
        }),
        ids,
      ),
    ).toBe(false);
    expect(aboutStep(event('WorkItemChanged', { stepRunId: 322 }), ids)).toBe(false);
  });
});
