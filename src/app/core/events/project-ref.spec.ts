import {
  isProject,
  isUntoldProject,
  mayBeProject,
  mayNameProject,
  namesProject,
  someMayBeProject,
} from './project-ref';

/** A project named by its UUID alone: whose it is cannot be told. */
const UNTOLD = '00000000-0000-4000-8000-000000000001';
const PROJECT = 'qits';

describe('isProject', () => {
  it('matches the project by its slug (epic qits-2909, qits-4958)', () => {
    expect(isProject('qits', PROJECT)).toBe(true);
  });

  it('never matches another project, a UUID, nothing, or no project', () => {
    expect(isProject(UNTOLD, PROJECT)).toBe(false);
    expect(isProject('qits-other', PROJECT)).toBe(false);
    expect(isProject('QITS', PROJECT)).toBe(false);
    expect(isProject(undefined, PROJECT)).toBe(false);
    expect(isProject('', PROJECT)).toBe(false);
    expect(isProject('', '')).toBe(false);
    expect(isProject('qits', undefined)).toBe(false);
    expect(isProject(undefined, undefined)).toBe(false);
  });
});

describe('mayBeProject', () => {
  it('matches the slug, and a UUID: which project that is, the event does not say', () => {
    expect(isUntoldProject(UNTOLD)).toBe(true);
    expect(isUntoldProject('qits')).toBe(false);
    expect(mayBeProject('qits', PROJECT)).toBe(true);
    expect(mayBeProject(UNTOLD, PROJECT)).toBe(true);
  });

  it('never matches another slug, nothing named, or no project', () => {
    expect(mayBeProject('other', PROJECT)).toBe(false);
    expect(mayBeProject(undefined, PROJECT)).toBe(false);
    expect(mayBeProject('', PROJECT)).toBe(false);
    expect(mayBeProject(UNTOLD, undefined)).toBe(false);
  });
});

describe('someMayBeProject', () => {
  it('holds when one of the named projects is or may be the project', () => {
    expect(someMayBeProject(['other', 'qits'], PROJECT)).toBe(true);
    expect(someMayBeProject(['other', UNTOLD], PROJECT)).toBe(true);
    expect(someMayBeProject(['other'], PROJECT)).toBe(false);
    expect(someMayBeProject([], PROJECT)).toBe(false);
    expect(someMayBeProject(['qits'], undefined)).toBe(false);
  });
});

describe('namesProject and mayNameProject', () => {
  const of = (payload: object) => ({
    name: 'EntityTransitioned',
    payload: JSON.stringify(payload),
  });

  it('read the payload’s projectId and every entities[].projectId', () => {
    for (const names of [namesProject, mayNameProject]) {
      expect(names(of({ projectId: 'qits' }), PROJECT)).toBe(true);
      expect(names(of({ entities: [{ projectId: 'qits' }] }), PROJECT)).toBe(true);
    }
  });

  it('read a projectSlug before the UUID beside it, as qits-release sends both', () => {
    expect(namesProject(of({ projectId: UNTOLD, projectSlug: 'qits' }), PROJECT)).toBe(true);
    expect(mayNameProject(of({ projectId: UNTOLD, projectSlug: 'other' }), PROJECT)).toBe(false);
  });

  it('differ on an event naming its project by a UUID alone', () => {
    for (const event of [of({ projectId: UNTOLD }), of({ entities: [{ projectId: UNTOLD }] })]) {
      expect(namesProject(event, PROJECT)).toBe(false);
      expect(mayNameProject(event, PROJECT)).toBe(true);
    }
  });

  it('fail for another project, no project, or a payload that is not JSON', () => {
    for (const names of [namesProject, mayNameProject]) {
      expect(names(of({ projectId: 'other' }), PROJECT)).toBe(false);
      expect(names(of({}), PROJECT)).toBe(false);
      expect(names({ name: 'X', payload: 'not json' }, PROJECT)).toBe(false);
      expect(names(of({ projectId: 'qits' }), undefined)).toBe(false);
    }
  });
});
