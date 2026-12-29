import { QitsApiError } from '@qits/angular';
import type { DomainEvent } from '$core/events/domain-events';
import { changesOrphanedWork, ORPHANED_WORK_EVENTS, orphanedWorkFailure } from './orphaned-work';
import { ORPHANED_WORK } from './orphaned-work.operations';

const PROJECT = ['shop'];
const event = (name: string, payload: object = {}): DomainEvent => ({
  id: '1',
  name,
  payload: JSON.stringify(payload),
});

describe('changesOrphanedWork', () => {
  it.each(['EntityAssigned', 'EntityCreated'])('counts %s of the project only', (name) => {
    expect(ORPHANED_WORK_EVENTS).toContain(name);
    expect(
      changesOrphanedWork(
        event(name, { projectId: '00000000-0000-4000-8000-000000000009' }),
        PROJECT,
      ),
    ).toBe(true);
    expect(changesOrphanedWork(event(name, { projectId: 'shop' }), PROJECT)).toBe(true);
    expect(changesOrphanedWork(event(name, { projectId: 'other' }), PROJECT)).toBe(false);
  });

  it('counts a transition that names the project in one of its entities', () => {
    const moved = (projectId: string) =>
      event('EntityTransitioned', { entities: [{ entityId: 'e-1', projectId }] });
    expect(changesOrphanedWork(moved('shop'), PROJECT)).toBe(true);
    expect(changesOrphanedWork(moved('other'), PROJECT)).toBe(false);
  });

  it.each(['AgentObsolete', 'AgentRemoved', 'UserDeleted'])(
    'counts %s, which names no project, once a project is open',
    (name) => {
      expect(ORPHANED_WORK_EVENTS).toContain(name);
      expect(changesOrphanedWork(event(name), PROJECT)).toBe(true);
      expect(changesOrphanedWork(event(name), undefined)).toBe(false);
    },
  );
});

describe('orphanedWorkFailure', () => {
  const failed = (status: number, body: unknown) => new QitsApiError(status, body, ORPHANED_WORK);

  it('says a 503 in the service’s words', () => {
    const message = 'qits-idp does not answer, so it is not known which work is orphaned.';
    expect(orphanedWorkFailure(failed(503, { message }))).toBe(message);
  });

  it.each([null, 'upstream down', {}, { message: ' ' }, { message: 5 }])(
    'says that it is not known for a 503 with the body %j',
    (body) => {
      expect(orphanedWorkFailure(failed(503, body))).toBe(
        'It is not known now which work is orphaned.',
      );
    },
  );

  it('says only that the read failed for anything else', () => {
    const plain = 'The orphaned work could not be read.';
    expect(orphanedWorkFailure(failed(500, { message: 'Internal Server Error' }))).toBe(plain);
    expect(orphanedWorkFailure(new Error('offline'))).toBe(plain);
  });
});
