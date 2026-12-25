/** How far the frame's highlight reaches out of its element: a 3 px outline, 2 px away. */
export const HIGHLIGHT_REACH = 5;

/**
 * Whether something around `element` cuts a highlight drawn around it (qits-4765): an ancestor that
 * clips its overflow (a card with rounded corners), or the page's edge. The highlight is then drawn
 * inside the element. An element without a box is not cut.
 */
export function cutsHighlight(element: Element): boolean {
  const box = element.getBoundingClientRect();
  if (!box.width && !box.height) return false;
  for (let around = element.parentElement; around; around = around.parentElement) {
    const root = around === element.ownerDocument.documentElement;
    if (!root && !/hidden|clip|auto|scroll/.test(getComputedStyle(around).overflow)) continue;
    const clip = around.getBoundingClientRect();
    if (
      box.left - HIGHLIGHT_REACH < clip.left ||
      box.top - HIGHLIGHT_REACH < clip.top ||
      box.right + HIGHLIGHT_REACH > clip.right ||
      box.bottom + HIGHLIGHT_REACH > clip.bottom
    ) {
      return true;
    }
  }
  return false;
}

/** The attribute the highlighted trigger carries in the frame (qits-2006). */
export const HIGHLIGHT = 'data-qits-builder-highlight';

/** The highlight's line, without its colour; the legend draws the same one (qits-4780). */
export const HIGHLIGHT_LINE = '3px solid';

/**
 * The frame's highlight style, injected as `<style data-qits-builder>` (qits-2006): an outline in the
 * theme's `--color-accent` (qits-2086). The freeze's own value of the token wins, so the outline
 * follows the scheme the freeze was shot in; a freeze whose CSS does not define it (one frozen
 * before the theme) falls back to `accent`, this page's value of the token read at run time. It lies
 * around the element, or inside it where something would cut it (`cutsHighlight`, qits-4765).
 */
export const highlightCss = (accent: string) =>
  `[${HIGHLIGHT}] { outline: ${HIGHLIGHT_LINE} var(--color-accent, ${accent || 'currentColor'}) !important; outline-offset: 2px !important; } [${HIGHLIGHT}='inside'] { outline-offset: -3px !important; }`;

/** Highlights `element`: inside its box where an outline around it would be cut. */
export const highlight = (element: Element) =>
  element.setAttribute(HIGHLIGHT, cutsHighlight(element) ? 'inside' : '');
