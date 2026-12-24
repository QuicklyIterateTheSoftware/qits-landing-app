import { needDraft, needLine, needName, type NeedView } from './work-needs';

describe('work needs', () => {
  const item: NeedView = { qualifiedId: 'qits-1', status: 'DONE', currentStatus: 'REFINED' };
  const branch: NeedView = {
    kind: 'BRANCH',
    status: 'LIVE',
    currentStatus: '',
    project: 'nodes',
    repository: 'app',
    branch: 'b',
  };
  const date: NeedView = { kind: 'DATE', at: '2026-12-25T11:34:00Z' };

  it('names each kind in a line; a need without a kind is an item', () => {
    expect(needLine(item)).toBe('qits-1 at DONE (now REFINED)');
    expect(needLine(branch)).toBe('b in nodes/app at LIVE');
    expect(needLine({ ...branch, state: 'IMPOSSIBLE', reason: 'it is gone' })).toBe(
      'b in nodes/app at LIVE (can no longer be met: it is gone)',
    );
    expect(needLine(date)).toBe('25 Dec 2026 11:34:00Z');
    expect(needName({ kind: 'RELEASE_REQUEST', qualifiedId: 'a-rr-1' })).toBe('a-rr-1');
  });

  it('writes each back as it was, and none that is not known in full', () => {
    expect([item, branch, date].map(needDraft)).toEqual([
      { item: 'qits-1', status: 'DONE' },
      { project: 'nodes', repository: 'app', branch: 'b' },
      { at: '2026-12-25T11:34:00Z' },
    ]);
    expect(needDraft({ kind: 'RELEASE_REQUEST', qualifiedId: 'a-rr-1' })).toEqual({
      releaseRequest: 'a-rr-1',
    });
    expect(needDraft({ ...branch, repository: undefined })).toBeUndefined();
    expect(needDraft({ status: 'DONE' })).toBeUndefined();
  });
});
