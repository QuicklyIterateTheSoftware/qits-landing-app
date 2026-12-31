import { byIdeaRank, ideaAnchor, inIdeaRank, rankableIdea } from './idea-rank';

/** The ideas' order and which ideas can be ranked (qits-1791): pure functions. */
describe('byIdeaRank', () => {
  const titles = (ideas: readonly { title: string }[]) => ideas.map((idea) => idea.title);

  it('puts a higher priority first, whatever the age', () => {
    const ideas = [
      { title: 'old', priority: 1 },
      { title: 'new', priority: 3 },
    ];
    expect(titles(inIdeaRank(ideas))).toEqual(['new', 'old']);
  });

  it('puts an idea nobody ranked after every ranked one', () => {
    const ideas = [
      { title: 'unranked', priority: null },
      { title: 'low', priority: 1 },
      { title: 'missing' },
      { title: 'high', priority: 5 },
    ];
    expect(titles(inIdeaRank(ideas))).toEqual(['high', 'low', 'unranked', 'missing']);
  });

  it('keeps the service’s order for ties', () => {
    const ideas = [
      { title: 'a', priority: null },
      { title: 'b', priority: 2 },
      { title: 'c', priority: null },
      { title: 'd', priority: 2 },
    ];
    expect(titles(inIdeaRank(ideas))).toEqual(['b', 'd', 'a', 'c']);
    expect(byIdeaRank({ priority: 2 }, { priority: 2 })).toBe(0);
    expect(byIdeaRank({ priority: null }, {})).toBe(0);
  });

  it('leaves its input as it was', () => {
    const ideas = [{ priority: 1 }, { priority: 2 }];
    inIdeaRank(ideas);
    expect(ideas[0]?.priority).toBe(1);
  });
});

describe('rankableIdea', () => {
  it('ranks open ideas only: not archived, not DONE', () => {
    expect(rankableIdea({ status: 'PLANNED', archived: false })).toBe(true);
    expect(rankableIdea({ status: 'QUEUED', archived: false })).toBe(true);
    expect(rankableIdea({ status: 'DONE', archived: false })).toBe(false);
    expect(rankableIdea({ status: 'PLANNED', archived: true })).toBe(false);
  });
});

describe('ideaAnchor, in a list of several projects (qits-6072)', () => {
  const idea = (qualifiedId: string, status = 'PLANNED', archived = false) => ({
    qualifiedId,
    projectSlug: qualifiedId.replace(/-i-\d+$/, ''),
    status,
    archived,
  });
  const list = [
    idea('qits-i-1'),
    idea('nodes-i-1'),
    idea('nodes-i-2'),
    idea('qits-i-2'),
    idea('qits-i-3'),
  ];

  it('anchors to the rankable neighbour of the idea’s own project, whichever side it is on', () => {
    expect(ideaAnchor(list, { from: 4, to: 0 })).toEqual({ above: 'qits-i-1' });
    expect(ideaAnchor(list, { from: 4, to: 1 })).toEqual({ below: 'qits-i-1' });
    expect(ideaAnchor(list, { from: 0, to: 3 })).toEqual({ above: 'qits-i-3' });
    expect(ideaAnchor(list, { from: 2, to: 1 })).toEqual({ above: 'nodes-i-1' });
  });

  it('offers no drop between ideas of other projects, or one that leaves the own order as it is', () => {
    expect(ideaAnchor(list, { from: 4, to: 2 })).toBeUndefined();
    expect(ideaAnchor(list, { from: 1, to: 4 })).toBeUndefined();
    expect(ideaAnchor(list, { from: 1, to: 0 })).toBeUndefined();
  });

  it('offers no drop for an unrankable idea or one anchored only to an unrankable idea', () => {
    const withDone = [
      idea('qits-i-1'),
      idea('qits-i-2'),
      idea('qits-i-done', 'DONE'),
      idea('nodes-i-1'),
      idea('qits-i-3'),
    ];
    expect(ideaAnchor(withDone, { from: 2, to: 0 })).toBeUndefined();
    // Dropped between qits-i-done and nodes-i-1: order of qits didn't change.
    expect(ideaAnchor(withDone, { from: 4, to: 3 })).toBeUndefined();
    // Dropped right after qits-i-1 (above qits-i-2): immediate below is rankable qits-i-2.
    expect(ideaAnchor(withDone, { from: 4, to: 1 })).toEqual({ above: 'qits-i-2' });
    // Moving qits-i-1 between qits-i-done and nodes-i-1: neither immediate neighbour is rankable of qits.
    expect(ideaAnchor(withDone, { from: 0, to: 2 })).toBeUndefined();
  });
});
