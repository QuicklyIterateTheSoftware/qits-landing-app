import { placeCommits } from '$core/release-requests/commit-graph';
import { CARD, GAP, cardAt, graphLines, graphSize, HEADER_HEIGHT, rounded } from './card-layout';

// Pure geometry, so hand-built commits.

/** The x of every point a path names. */
const xs = (path: string) =>
  [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((match) => Number(match[1]));

describe('card layout', () => {
  it('sizes the drawing by its lanes, its levels and the headers', () => {
    const graph = placeCommits(
      [
        { hash: 'a', lane: 0, parents: ['b'] },
        { hash: 'b', lane: 0, parents: [] },
      ],
      1,
    );
    expect(graphSize(graph, 2, false)).toEqual({
      width: 2 * CARD.width + GAP.x,
      height: 2 * CARD.height + GAP.y,
    });
    expect(graphSize(graph, 2, true).height).toBe(2 * CARD.height + GAP.y + HEADER_HEIGHT);
  });

  it('draws a straight line to the next commit of a lane', () => {
    const [line] = graphLines(
      placeCommits(
        [
          { hash: 'a', lane: 0, parents: ['b'] },
          { hash: 'b', lane: 0, parents: [] },
        ],
        1,
      ),
    );
    expect(new Set(xs(line.path))).toEqual(new Set([CARD.width / 2]));
  });

  it('passes a card in between on the left of its lane, and takes the parent’s lane', () => {
    const lines = graphLines(
      placeCommits(
        [
          { hash: 'a', lane: 0, parents: ['b', 'c'] },
          { hash: 'b', lane: 1, parents: ['c'] },
          { hash: 'c', lane: 1, parents: [] },
        ],
        2,
      ),
    );
    const past = lines.find((line) => line.id === 'a>c')!;
    expect(past.lane).toBe(1);
    expect(xs(past.path)).toContain(cardAt({ lane: 1, level: 0 }).x - GAP.x / 2);
    const next = lines.find((line) => line.id === 'a>b')!;
    expect(xs(next.path)).not.toContain(cardAt({ lane: 1, level: 0 }).x - GAP.x / 2);
  });

  it('rounds a corner, and skips one that is none', () => {
    expect(
      rounded([
        { x: 0, y: 0 },
        { x: 0, y: 40 },
        { x: 40, y: 40 },
      ]),
    ).toBe('M0 0L0 30Q0 40 10 40L40 40');
    expect(
      rounded([
        { x: 0, y: 0 },
        { x: 0, y: 20 },
        { x: 0, y: 20 },
        { x: 0, y: 40 },
      ]),
    ).toBe('M0 0L0 40');
  });
});
