import { page } from 'vitest/browser';
import type { OpenedRoute } from './app-route';

/**
 * The "Project" filter of a Work or Releases list (qits-5892) opened from its button, as a person
 * does, and photographed with its panel open (`project-filter`). `summary` is what the button says.
 * Each of the lists shows it once: its panel's states are the page's own (`--enforce-states`).
 */
export async function shootProjectFilter(opened: OpenedRoute, summary: string): Promise<void> {
  const frame = page.elementLocator(opened.frame);
  const button = frame.getByRole('button', { name: `Project: ${summary}`, exact: true }).first();
  await button.click();
  await expect.element(button).toHaveAttribute('aria-expanded', 'true');
  await expect.element(frame.getByRole('region', { name: 'Projects', exact: true })).toBeVisible();
  await opened.settled();
  await expect.element(frame).toMatchScreenshot('project-filter', { kind: 'DATA' });
}
