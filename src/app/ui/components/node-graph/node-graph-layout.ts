/** The size of a node's card in the graph, in px. */
export const CARD = { width: 208, height: 88 } as const;
/** How much higher a card with a mark is: the row that says conflict or maintenance. */
export const MARK_ROW = 20;
/**
 * The height every card has room for, with a mark or without one. So a mark that comes or goes moves
 * no card.
 */
export const ROOM = CARD.height + MARK_ROW;

export interface Place {
  readonly x: number;
  readonly y: number;
}

/** Where every card's top left corner is, and the size of the whole drawing. */
export interface NodeLayout {
  readonly places: readonly Place[];
  readonly width: number;
  readonly height: number;
}

/**
 * Places `count` cards: two side by side, more on an ellipse from the top on, clockwise, wide enough
 * that neighbours keep a gap. On an ellipse no card lies on the line between two others.
 */
export function placeNodes(count: number): NodeLayout {
  if (count <= 2) {
    const step = CARD.width + 220;
    const places = Array.from({ length: count }, (_, index) => ({ x: index * step, y: 0 }));
    return {
      places,
      width: count === 0 ? 0 : (count - 1) * step + CARD.width,
      height: count === 0 ? 0 : ROOM,
    };
  }
  const across = Math.max(290, (count * CARD.width * 1.65) / (2 * Math.PI));
  const down = Math.max(224, across * 0.62);
  const middles = Array.from({ length: count }, (_, index) => {
    const angle = (2 * Math.PI * index) / count - Math.PI / 2;
    return { x: across * Math.cos(angle), y: down * Math.sin(angle) };
  });
  const left = Math.min(...middles.map(({ x }) => x));
  const top = Math.min(...middles.map(({ y }) => y));
  return {
    places: middles.map(({ x, y }) => ({ x: Math.round(x - left), y: Math.round(y - top) })),
    width: Math.round(Math.max(...middles.map(({ x }) => x)) - left) + CARD.width,
    height: Math.round(Math.max(...middles.map(({ y }) => y)) - top) + ROOM,
  };
}

interface Box extends Place {
  readonly width: number;
  readonly height: number;
}

const middleOf = (box: Box): Place => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** Where the line from the middle of `box` to `to` leaves the box, `gap` px outside it. */
function borderOf(box: Box, to: Place, gap: number): Place {
  const from = middleOf(box);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return from;
  const inside = Math.min(
    dx === 0 ? Infinity : box.width / 2 / Math.abs(dx),
    dy === 0 ? Infinity : box.height / 2 / Math.abs(dy),
  );
  const at = Math.min(1, inside + gap / length);
  return { x: from.x + dx * at, y: from.y + dy * at };
}

/** The straight line between two cards, from border to border, its middle, and an arrow at its end. */
export function lineBetween(from: Box, to: Box) {
  const start = borderOf(from, middleOf(to), 2);
  const end = borderOf(to, middleOf(from), 2);
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const wing = (turn: number): Place => ({
    x: end.x - 13 * Math.cos(angle + turn),
    y: end.y - 13 * Math.sin(angle + turn),
  });
  const at = ({ x, y }: Place) => `${x.toFixed(1)},${y.toFixed(1)}`;
  return {
    path: `M${at(start)}L${at(end)}`,
    arrow: `M${at(end)}L${at(wing(0.45))}L${at(wing(-0.45))}Z`,
    middle: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
  };
}
