import { cutsHighlight, HIGHLIGHT_LINE } from './frame-highlight';
import {
  DERIVED_ATTRIBUTE,
  FIELD_ATTRIBUTE,
  ITEM_ATTRIBUTE,
  MARKED,
  SOURCE_ATTRIBUTE,
} from './data-marks';

/**
 * The wireframe of a frozen page's data marks (qits-4780): a light outline on every marked element,
 * so a reader sees what can be picked before picking anything. The line style names the kind, not
 * the colour alone. The page writes the rules into the frame's `<style data-qits-builder>`. Every
 * attribute written here starts with `data-qits-builder`, which the pitch diff leaves out of its
 * comparison.
 */

/** On the one mark a click would pick, while the pointer is over it. */
export const HOVER = 'data-qits-builder-hover';

/** On a mark whose outline something around it would cut: it is then drawn inside the element. */
export const CUT = 'data-qits-builder-cut';

interface Wireframe {
  readonly label: string;
  readonly selector: string;
  readonly width: string;
  readonly style: string;
  readonly token: string;
  /** A list lies further out than an item, which may fill the same box. */
  readonly offset: string;
  /** The offset where the outline is drawn inside; an item stays clear of a list of the same box. */
  readonly inside: string;
}

/**
 * The kinds, each mark in exactly one. An element that shows a value is a field, also when it names
 * its own read (a count over a list): that value is what a pick shows.
 */
const WIREFRAMES: readonly Wireframe[] = [
  {
    label: 'List',
    selector: `[${SOURCE_ATTRIBUTE}]:not([${ITEM_ATTRIBUTE}], [${FIELD_ATTRIBUTE}], [${DERIVED_ATTRIBUTE}])`,
    width: '1.5px',
    style: 'dashed',
    token: '--color-warning',
    offset: '4px',
    inside: '-2px',
  },
  {
    label: 'Item',
    selector: `[${ITEM_ATTRIBUTE}]:not([${FIELD_ATTRIBUTE}], [${DERIVED_ATTRIBUTE}])`,
    width: '1.5px',
    style: 'solid',
    token: '--color-success',
    offset: '2px',
    inside: '-4px',
  },
  {
    label: 'Field',
    selector: `:is([${FIELD_ATTRIBUTE}], [${DERIVED_ATTRIBUTE}])`,
    width: '1px',
    style: 'dotted',
    token: '--color-ocean-deep-300',
    offset: '1px',
    inside: '-1px',
  },
];

/** The legend beside the frame: each kind's label with the line it is drawn in, then the pick's. */
export const WIREFRAME_LEGEND: readonly { readonly label: string; readonly outline: string }[] = [
  ...WIREFRAMES.map(({ label, width, style, token }) => ({
    label,
    outline: `${width} ${style} var(${token})`,
  })),
  { label: 'Selected', outline: `${HIGHLIGHT_LINE} var(--color-accent)` },
];

/**
 * The wireframe's rules. The frozen page's own value of a token wins, so the lines follow the scheme
 * it was shot in; `fallback` gives this page's value for a freeze that lacks the token (one frozen
 * before the theme, or an app whose build left an unused token out). Nothing is `!important`, so
 * the highlight, which is, wins on a selected mark. With `hoveredOnly` (the pitch diff, whose own
 * outlines would drown among these) just the mark under the pointer is outlined.
 */
export function wireframeCss(fallback: (token: string) => string, hoveredOnly: boolean): string {
  // `:where` adds no weight, so the hover's width below still wins by coming later.
  const which = hoveredOnly ? `:where([${HOVER}])` : '';
  const kinds = WIREFRAMES.map(
    ({ selector, width, style, token, offset, inside }) =>
      `${selector}${which} { outline: ${width} ${style} var(${token}, ${fallback(token) || 'currentColor'}); outline-offset: ${offset}; }
${selector}${which}[${CUT}] { outline-offset: ${inside}; }`,
  );
  const hovered = `:is(${MARKED})[${HOVER}]`;
  return [
    ...kinds,
    `${hovered} { outline-width: 2.5px; }`,
    `${hovered}, ${hovered} * { cursor: pointer; }`,
  ].join('\n');
}

/** Finds the marks of `doc` whose outline would be cut, for their inside variant. */
export function markCuts(doc: Document): void {
  // All read before any is written: a write between two reads makes the browser lay out again.
  const cut = [...doc.querySelectorAll(MARKED)].filter(cutsHighlight);
  cut.forEach((element) => element.setAttribute(CUT, ''));
}

/** Moves the hover to `element`, or clears it. */
export function hoverMark(doc: Document, element: Element | null): void {
  for (const hovered of doc.querySelectorAll(`[${HOVER}]`)) {
    if (hovered !== element) hovered.removeAttribute(HOVER);
  }
  if (element && !element.hasAttribute(HOVER)) element.setAttribute(HOVER, '');
}
