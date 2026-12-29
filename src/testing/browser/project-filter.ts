import { page } from 'vitest/browser';
import type { OpenedRoute } from './app-route';

/**
 * The "Project" filter of a Work or Releases list (qits-5892) opened from its button, as a person
 * does, and photographed with its panel open (`project-filter`). `summary` is what the button says.
 * Each of the lists shows it once: its panel's states are the page's own (`--enforce-states`).
 *
 * On a phone the panel is a sheet over the top of the page, where the page pins its actions and tabs:
 * first it is checked that none of them shows through it.
 */
export async function shootProjectFilter(opened: OpenedRoute, summary: string): Promise<void> {
  const frame = page.elementLocator(opened.frame);
  const button = frame.getByRole('button', { name: `Project: ${summary}`, exact: true }).first();
  await button.click();
  await expect.element(button).toHaveAttribute('aria-expanded', 'true');
  const panel = frame.getByRole('region', { name: 'Projects', exact: true });
  await expect.element(panel).toBeVisible();
  const { innerWidth, innerHeight } = window;
  await page.viewport(390, 844);
  await opened.settled();
  // The sheet, once the window's new size has reached the panel.
  await expect.poll(() => panel.element().getAttribute('style') || null).toBeNull();
  await expect.poll(() => panel.element().getBoundingClientRect().width).toBe(390);
  expectNothingOver(panel.element());
  await page.viewport(innerWidth, innerHeight);
  await expect.poll(() => window.innerWidth).toBe(innerWidth);
  await opened.settled();
  await expect.element(frame).toMatchScreenshot('project-filter', { kind: 'DATA' });
}

/** Asserts that `panel` is what the window shows at every point of a 10px grid over its box. */
function expectNothingOver(panel: Element): void {
  const box = panel.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  const over = new Set<string>();
  for (let y = box.top + 3; y < box.bottom; y += 10) {
    for (let x = box.left + 3; x < box.right; x += 10) {
      const hit = document.elementFromPoint(x, y);
      if (!hit || !panel.contains(hit)) over.add(hit?.outerHTML.slice(0, 80) ?? 'nothing');
    }
  }
  expect([...over], 'what shows through the open filter').toEqual([]);
}
