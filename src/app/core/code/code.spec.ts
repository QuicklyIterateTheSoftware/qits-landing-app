import {
  asBranches,
  asFile,
  asTags,
  asTree,
  branchOptions,
  codeRev,
  fileLines,
  requestedRev,
  revOf,
  revQuery,
  revValue,
  tagOptions,
  unrenderable,
} from './code';

const query = (values: Record<string, string>) => new URLSearchParams(values);

describe('code', () => {
  it('reads the rev from the query: branch, then tag, then commit, else the default branch', () => {
    expect(codeRev(query({ branch: 'feature/x', tag: 't' }))).toEqual({
      kind: 'branch',
      name: 'feature/x',
    });
    expect(codeRev(query({ tag: '2026.1.1' }))).toEqual({ kind: 'tag', name: '2026.1.1' });
    expect(codeRev(query({ commit: 'abc' }))).toEqual({ kind: 'commit', name: 'abc' });
    expect(codeRev(query({}))).toEqual({ kind: 'default', name: '' });
  });

  it('asks for a tag as its full ref, and for the default branch once it is known', () => {
    expect(requestedRev({ kind: 'tag', name: '2026.1.1' }, 'main')).toBe('refs/tags/2026.1.1');
    expect(requestedRev({ kind: 'branch', name: 'dev' }, 'main')).toBe('dev');
    expect(requestedRev({ kind: 'commit', name: 'abc' }, undefined)).toBe('abc');
    expect(requestedRev({ kind: 'default', name: '' }, 'main')).toBe('main');
    expect(requestedRev({ kind: 'default', name: '' }, undefined)).toBeUndefined();
  });

  it('writes a rev into the query, clearing the other kinds', () => {
    expect(revQuery({ kind: 'tag', name: 'v1' })).toEqual({
      branch: null,
      tag: 'v1',
      commit: null,
    });
  });

  it('round-trips a rev through the select’s value', () => {
    const rev = { kind: 'branch', name: 'a:b' } as const;
    expect(revOf(revValue(rev))).toEqual(rev);
    expect(revOf('nonsense')).toEqual({ kind: 'default', name: '' });
  });

  it('keeps the shown rev in the select when no list holds it', () => {
    expect(branchOptions(['main'], { kind: 'branch', name: 'gone' }).map((o) => o.label)).toEqual([
      'gone',
      'main',
    ]);
    expect(branchOptions(['main'], { kind: 'commit', name: '0123456789abcdef' })[0].label).toBe(
      '0123456789',
    );
    expect(tagOptions(['v2'], { kind: 'tag', name: 'v1' }).map((o) => o.value)).toEqual([
      'tag:v1',
      'tag:v2',
    ]);
    expect(tagOptions(['v1'], { kind: 'tag', name: 'v1' })).toHaveLength(1);
  });

  it('splits a file into numbered lines, without a phantom last line', () => {
    expect(fileLines('a\nb\n')).toEqual([
      { number: 1, text: 'a' },
      { number: 2, text: 'b' },
    ]);
    expect(fileLines('')).toEqual([]);
    expect(fileLines(null)).toEqual([]);
  });

  it('says why a binary answer shows nothing', () => {
    expect(unrenderable(3 * 1024 * 1024)).toContain('3.0 MB');
    expect(unrenderable(10)).toContain('binary');
  });

  it('checks the untyped answers into their shapes', () => {
    expect(asBranches({ defaultBranch: 'main', branches: ['main', 1] })).toEqual({
      defaultBranch: 'main',
      branches: ['main'],
    });
    expect(asBranches('x')).toEqual({});
    expect(asTags({ tags: [{ name: 'v1' }, 'x'] })).toEqual({ tags: [{ name: 'v1' }] });
    expect(asTree({ rev: 'main', commitSha: 'abc', paths: ['a'] })).toEqual({
      rev: 'main',
      commitSha: 'abc',
      paths: ['a'],
    });
    expect(asFile({ path: 'a', binary: false, size: 1, content: 'x' }).content).toBe('x');
    expect(asFile({ path: 'a', binary: true, size: 1 }).content).toBeNull();
  });
});
