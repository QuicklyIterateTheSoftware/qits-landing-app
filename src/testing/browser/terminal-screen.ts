import { By } from '@angular/platform-browser';
import { QitsTerminalScreen } from '@qits/angular/terminal';
import type { OpenedRoute } from './app-route';

/**
 * The text of the page's terminal screen once every frame given to it is drawn
 * (`QitsTerminalScreen.drawn()`): xterm.js's own steps, never a poll's clock, so a busy machine
 * only makes it slower (qits-3981).
 */
export async function terminalText(opened: OpenedRoute): Promise<string> {
  const found = opened.harness.fixture.debugElement.query(By.directive(QitsTerminalScreen));
  if (!found) throw new Error('terminalText: the page shows no terminal screen');
  await (found.componentInstance as QitsTerminalScreen).drawn();
  return found.nativeElement.querySelector('.xterm-rows')?.textContent ?? '';
}
