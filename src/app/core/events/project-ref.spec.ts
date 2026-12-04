import { isProject, namesProject, projectRef, someIsProject } from './project-ref';

const ID = '00000000-0000-4000-8000-000000000001';
const PROJECT = { id: ID, slug: 'qits' };

describe('isProject', () => {
  it('matches the project by its id or by its slug (epic qits-2909, qits-3083)', () => {
    expect(isProject(ID, PROJECT)).toBe(true);
    expect(isProject('qits', PROJECT)).toBe(true);
  });

  it('matches by the id alone when the slug is not known', () => {
    expect(isProject(ID, { id: ID })).toBe(true);
    expect(isProject('qits', { id: ID })).toBe(false);
  });

  it('never matches another project, nothing, or no project', () => {
    expect(isProject('00000000-0000-4000-8000-000000000002', PROJECT)).toBe(false);
    expect(isProject('qits-other', PROJECT)).toBe(false);
    expect(isProject('QITS', PROJECT)).toBe(false);
    expect(isProject(undefined, PROJECT)).toBe(false);
    expect(isProject('', PROJECT)).toBe(false);
    expect(isProject('', { id: '', slug: '' })).toBe(false);
    expect(isProject(ID, undefined)).toBe(false);
    expect(isProject(ID, null)).toBe(false);
  });
});

describe('someIsProject', () => {
  it('holds when one of the named projects is the project', () => {
    expect(someIsProject(['other', 'qits'], PROJECT)).toBe(true);
    expect(someIsProject([ID], PROJECT)).toBe(true);
    expect(someIsProject(['other'], PROJECT)).toBe(false);
    expect(someIsProject([], PROJECT)).toBe(false);
    expect(someIsProject([ID], undefined)).toBe(false);
  });
});

describe('namesProject', () => {
  const of = (payload: object) => ({
    name: 'EntityTransitioned',
    payload: JSON.stringify(payload),
  });

  it('reads the payload’s projectId and every entities[].projectId, by id or slug', () => {
    expect(namesProject(of({ projectId: ID }), PROJECT)).toBe(true);
    expect(namesProject(of({ projectId: 'qits' }), PROJECT)).toBe(true);
    expect(namesProject(of({ entities: [{ projectId: 'qits' }] }), PROJECT)).toBe(true);
    expect(namesProject(of({ entities: [{ projectId: ID }] }), PROJECT)).toBe(true);
  });

  it('fails for another project, no project, or a payload that is not JSON', () => {
    expect(namesProject(of({ projectId: 'other' }), PROJECT)).toBe(false);
    expect(namesProject(of({}), PROJECT)).toBe(false);
    expect(namesProject({ name: 'X', payload: 'not json' }, PROJECT)).toBe(false);
    expect(namesProject(of({ projectId: 'qits' }), undefined)).toBe(false);
  });
});

describe('projectRef', () => {
  it('is the id and the slug, the id alone, or nothing without an id', () => {
    expect(projectRef(ID, 'qits')).toEqual(PROJECT);
    expect(projectRef(ID, undefined)).toEqual({ id: ID });
    expect(projectRef(ID, '')).toEqual({ id: ID });
    expect(projectRef(undefined, 'qits')).toBeUndefined();
    expect(projectRef('', 'qits')).toBeUndefined();
  });
});
