import { movesWrapper, wrapperEntry, type WrapperBranches } from './wrapper-commits';

const event = (payload: object) => ({ name: 'SCMPublishCommit', payload: JSON.stringify(payload) });

/** `qits`'s repositories: its wrapper `qits-qits` on `trunk`, and a service. */
const repositories: WrapperBranches = {
  wrapper: { repositoryName: 'qits-qits' },
  entries: [
    { repository: { id: 'w', name: 'qits-qits', projectSlug: 'qits', mainBranch: 'trunk' } },
    { repository: { id: 'r', name: 'qits-ci-service', projectSlug: 'qits' } },
  ],
};

describe('movesWrapper', () => {
  it('is a commit to the wrapper’s main branch, by its project and name (qits-4946)', () => {
    const push = { projectId: 'qits', repoName: 'qits-qits', branch: 'trunk' };
    expect(movesWrapper(event(push), repositories)).toBe(true);
  });

  it('is one named by the id alone, as a push to the storage address is', () => {
    expect(movesWrapper(event({ repoId: 'w', branch: 'trunk' }), repositories)).toBe(true);
  });

  it('is not a commit to another branch of the wrapper, or to another repository', () => {
    expect(movesWrapper(event({ repoId: 'w', branch: 'ticket/x' }), repositories)).toBe(false);
    expect(movesWrapper(event({ repoId: 'r', branch: 'trunk' }), repositories)).toBe(false);
  });

  it('is not one to another project’s repository of the wrapper’s name', () => {
    const push = { repoId: 'x', projectId: 'other', repoName: 'qits-qits', branch: 'trunk' };
    expect(movesWrapper(event(push), repositories)).toBe(false);
    const unnamed = { repoId: 'x', repoName: 'qits-qits', branch: 'trunk' };
    expect(movesWrapper(event(unnamed), repositories)).toBe(false);
  });

  it('takes main for a wrapper whose entry names no main branch, and nothing before a read', () => {
    const plain: WrapperBranches = {
      wrapper: { repositoryName: 'qits-qits' },
      entries: [{ repository: { id: 'w', name: 'qits-qits', projectSlug: 'qits' } }],
    };
    expect(movesWrapper(event({ repoId: 'w', branch: 'main' }), plain)).toBe(true);
    expect(movesWrapper(event({ repoId: 'w', branch: 'main' }), undefined)).toBe(false);
    expect(movesWrapper(event({ repoId: 'w', branch: 'main' }), { entries: [] })).toBe(false);
  });
});

describe('wrapperEntry', () => {
  it('is the entry of the wrapper’s name, and none while either has no name', () => {
    expect(wrapperEntry(repositories.entries, repositories.wrapper)?.repository?.id).toBe('w');
    expect(
      wrapperEntry([{ repository: { name: null } }], { repositoryName: null }),
    ).toBeUndefined();
    expect(wrapperEntry(repositories.entries, null)).toBeUndefined();
  });
});
