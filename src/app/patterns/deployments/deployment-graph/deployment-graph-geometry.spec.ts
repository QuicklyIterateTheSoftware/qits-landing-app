import type { GraphPactEdge } from '$core/deployments/deployment-graph';
import { computeGraphEdgeGeometry, type TileRect } from './deployment-graph-geometry';

describe('computeGraphEdgeGeometry', () => {
  const rects = new Map<string, TileRect>([
    ['dev:app-a', { x: 0, y: 0, width: 220, height: 140 }],
    ['dev:app-b', { x: 260, y: 0, width: 220, height: 140 }],
    ['dev:app-c', { x: 0, y: 180, width: 220, height: 140 }],
  ]);

  it('returns no geometry when there are no edges', () => {
    expect(computeGraphEdgeGeometry([], rects)).toEqual([]);
  });

  it('produces smooth quadratic Bézier paths and arrowheads for unidirectional edges', () => {
    const edges: GraphPactEdge[] = [
      {
        id: 'dependee:dev:app-a->dev:app-b',
        fromId: 'dev:app-a',
        toId: 'dev:app-b',
        direction: 'dependee',
        bidirectional: false,
        providerName: 'app-b-service',
      },
    ];
    const [drawn] = computeGraphEdgeGeometry(edges, rects);
    expect(drawn).toBeDefined();
    expect(drawn.direction).toBe('dependee');
    expect(drawn.path).toMatch(/^M[\d.-]+,[\d.-]+Q[\d.-]+,[\d.-]+ [\d.-]+,[\d.-]+$/);
    expect(drawn.arrow).toMatch(/^M[\d.-]+,[\d.-]+L[\d.-]+,[\d.-]+L[\d.-]+,[\d.-]+Z$/);
  });

  it('curves bidirectional edge pairs to opposite sides so both arrows stay separated', () => {
    const edges: GraphPactEdge[] = [
      {
        id: 'dependee:dev:app-a->dev:app-b',
        fromId: 'dev:app-a',
        toId: 'dev:app-b',
        direction: 'dependee',
        bidirectional: true,
        providerName: 'app-b',
      },
      {
        id: 'dependent:dev:app-b->dev:app-a',
        fromId: 'dev:app-b',
        toId: 'dev:app-a',
        direction: 'dependent',
        bidirectional: true,
        providerName: 'app-a',
      },
    ];
    const [forward, backward] = computeGraphEdgeGeometry(edges, rects);
    const controlY = (path: string) => Number(path.match(/Q[\d.-]+,([\d.-]+)/)?.[1]);
    // Tile centers are at y = 70; opposite curves sit strictly above and below y = 70.
    expect(controlY(forward.path)).toBeGreaterThan(70);
    expect(controlY(backward.path)).toBeLessThan(70);
    expect(forward.path).not.toBe(backward.path);
  });

  it('skips edges whose endpoints have no measured rectangles', () => {
    const edges: GraphPactEdge[] = [
      {
        id: 'dependee:dev:app-a->dev:missing',
        fromId: 'dev:app-a',
        toId: 'dev:missing',
        direction: 'dependee',
        bidirectional: false,
        providerName: 'missing',
      },
    ];
    expect(computeGraphEdgeGeometry(edges, rects)).toEqual([]);
  });
});
