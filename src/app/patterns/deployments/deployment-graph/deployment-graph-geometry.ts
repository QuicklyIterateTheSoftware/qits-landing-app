import type { EdgeDirection, GraphPactEdge } from '$core/deployments/deployment-graph';

/** Bounding rectangle of a rendered deployment tile relative to the grid container, in CSS px. */
export interface TileRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A directed SVG curve and arrowhead ready to draw on the graph overlay. */
export interface DrawnGraphEdge {
  readonly id: string;
  readonly fromId: string;
  readonly toId: string;
  readonly direction: EdgeDirection;
  readonly bidirectional: boolean;
  /** SVG quadratic Bézier path (`M ... Q ... ...`), stopped cleanly at the arrowhead base. */
  readonly path: string;
  /** SVG triangular arrowhead polygon path (`M ... L ... L ... Z`) at the target border. */
  readonly arrow: string;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

const centerOf = (rect: TileRect): Point => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
});

/** Point where the ray from `rect`'s center toward `target` exits `rect`, plus `gap` px outside. */
function borderPoint(rect: TileRect, target: Point, gap: number): Point {
  const origin = centerOf(rect);
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 0.001) return origin;
  const inside = Math.min(
    Math.abs(dx) < 0.001 ? Infinity : rect.width / 2 / Math.abs(dx),
    Math.abs(dy) < 0.001 ? Infinity : rect.height / 2 / Math.abs(dy),
  );
  const t = Math.min(1, inside + gap / distance);
  return { x: origin.x + dx * t, y: origin.y + dy * t };
}

const fmt = (point: Point): string => `${point.x.toFixed(1)},${point.y.toFixed(1)}`;

/**
 * Computes smooth directed quadratic Bézier SVG paths and arrowheads for `edges` given `rects`.
 *
 * Bidirectional pairs (`A -> B` and `B -> A`) get equal perpendicular offsets along their own
 * forward normal `(-uy, ux)`, which automatically curves the two arrows to opposite sides so both
 * directions stay cleanly separated and readable.
 */
export function computeGraphEdgeGeometry(
  edges: readonly GraphPactEdge[],
  rects: ReadonlyMap<string, TileRect>,
): readonly DrawnGraphEdge[] {
  const drawn: DrawnGraphEdge[] = [];
  for (const edge of edges) {
    const fromRect = rects.get(edge.fromId);
    const toRect = rects.get(edge.toId);
    if (!fromRect || !toRect) continue;

    const fromCenter = centerOf(fromRect);
    const toCenter = centerOf(toRect);
    const dx = toCenter.x - fromCenter.x;
    const dy = toCenter.y - fromCenter.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 1) continue;

    const ux = dx / distance;
    const uy = dy / distance;
    // Left-hand perpendicular normal: automatically opposite for the reverse direction.
    const nx = -uy;
    const ny = ux;
    const offset = edge.bidirectional
      ? Math.min(40, Math.max(26, distance * 0.14))
      : Math.min(26, Math.max(12, distance * 0.08));

    const ctrl: Point = {
      x: (fromCenter.x + toCenter.x) / 2 + nx * offset,
      y: (fromCenter.y + toCenter.y) / 2 + ny * offset,
    };

    const start = borderPoint(fromRect, ctrl, 2);
    const tip = borderPoint(toRect, ctrl, 3);

    // End tangent of quadratic Bézier (start, ctrl, tip) points along (tip - ctrl).
    const tx = tip.x - ctrl.x;
    const ty = tip.y - ctrl.y;
    const angle = Math.atan2(ty, tx);
    const headLen = 10;
    const wingAngle = 0.42;

    const leftWing: Point = {
      x: tip.x - headLen * Math.cos(angle + wingAngle),
      y: tip.y - headLen * Math.sin(angle + wingAngle),
    };
    const rightWing: Point = {
      x: tip.x - headLen * Math.cos(angle - wingAngle),
      y: tip.y - headLen * Math.sin(angle - wingAngle),
    };
    // Stop the stroke slightly behind the tip so the line cap stays tucked inside the arrowhead.
    const lineEnd: Point = {
      x: tip.x - headLen * 0.65 * Math.cos(angle),
      y: tip.y - headLen * 0.65 * Math.sin(angle),
    };

    drawn.push({
      id: edge.id,
      fromId: edge.fromId,
      toId: edge.toId,
      direction: edge.direction,
      bidirectional: edge.bidirectional,
      path: `M${fmt(start)}Q${fmt(ctrl)} ${fmt(lineEnd)}`,
      arrow: `M${fmt(tip)}L${fmt(leftWing)}L${fmt(rightWing)}Z`,
    });
  }
  return drawn;
}
