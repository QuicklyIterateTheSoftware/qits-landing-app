import { By } from '@angular/platform-browser';
import { TerminalScreen } from '$ui/components/terminal-screen/terminal-screen';
import type { OpenedRoute } from './app-route';

/**
 * The text of the page's terminal screen once every frame given to it is drawn
 * (`TerminalScreen.drawn()`): xterm.js's own steps, never a poll's clock, so a busy machine only
 * makes it slower (qits-3981).
 */
export async function terminalText(opened: OpenedRoute): Promise<string> {
  const found = opened.harness.fixture.debugElement.query(By.directive(TerminalScreen));
  if (!found) throw new Error('terminalText: the page shows no terminal screen');
  await (found.componentInstance as TerminalScreen).drawn();
  return found.nativeElement.querySelector('.xterm-rows')?.textContent ?? '';
}
