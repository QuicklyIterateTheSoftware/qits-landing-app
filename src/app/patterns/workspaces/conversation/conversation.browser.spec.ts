import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { buildConversation } from '$core/workspaces/chat-model';
import { Conversation } from './conversation';

/**
 * What a reader is at stays where it is while the conversation grows (qits-5544): the scroll
 * position, marked text and an open result. It takes a real browser's layout; no screenshot, as
 * nothing here looks other than the Chat tab's own (`agent-chat.page.browser.spec.ts`).
 */
describe('Conversation, growing', () => {
  const line = (type: string, block: object) =>
    JSON.stringify({ type, message: { role: type, content: [block] } });
  const text = (value: string) => line('assistant', { type: 'text', text: value });
  const result = (id: string, content: string) =>
    line('user', { type: 'tool_result', tool_use_id: id, content });

  afterEach(async () => {
    getSelection()?.removeAllRanges();
    await page.viewport(800, 600);
  });

  it('keeps scroll position, marked text and an open result', async () => {
    await page.viewport(800, 300);
    const turns = [
      ...Array.from({ length: 30 }, (_, i) => text(`Step ${i}`)),
      result('t1', 'class Login {}'),
      ...Array.from({ length: 30 }, (_, i) => text(`Later step ${i}`)),
    ];
    const fixture = TestBed.createComponent(Conversation);
    const show = (lines: readonly string[]) => {
      fixture.componentRef.setInput('items', buildConversation(lines).items);
      fixture.detectChanges();
    };
    show(turns);
    const element = fixture.nativeElement as HTMLElement;
    const opened = element.querySelector('details')!;
    opened.open = true;
    const output = opened.querySelector('pre')!;
    output.scrollIntoView({ block: 'center' });
    getSelection()!.selectAllChildren(output);
    // The browser picks what it anchors the scroll position to when it draws.
    const drawn = () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await drawn();
    const top = output.getBoundingClientRect().top;

    const error = JSON.stringify({ type: 'result', is_error: true, result: 'It broke.' });
    show([error, ...turns, text('The newest step')]);
    await drawn();

    expect(element.firstElementChild?.textContent).toContain('It broke.');
    expect(element.lastElementChild?.textContent).toContain('The newest step');
    expect(opened.isConnected && opened.open).toBe(true);
    expect(getSelection()!.toString()).toBe('class Login {}');
    expect(Math.abs(output.getBoundingClientRect().top - top)).toBeLessThan(2);
  });
});
