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
