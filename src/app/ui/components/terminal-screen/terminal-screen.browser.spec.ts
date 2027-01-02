import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { QitsTerminalScreen, type ScreenFrames, type ScreenSize } from '@qits/angular/terminal';
import { TERMINAL_SCREEN_CLASS } from '$core/workspaces/terminal-socket';

/** Screenshots of a terminal screen showing a shell session, in a fixed box. */
@Component({
  imports: [QitsTerminalScreen],
  host: { class: 'block w-[36rem] h-[20rem] overflow-auto p-4' },
  template: `<qits-terminal-screen
    [frames]="frames()"
    [attached]="attached()"
    [acceptImagePaste]="acceptImagePaste()"
    [screenClass]="terminalScreenClass"
    label="Agent terminal"
    (data)="typed.push($event)"
    (resized)="sizes.push($event)"
    (openLink)="links.push($event)"
    (activeAgentChange)="agents.push($event)"
    (openImages)="images.push($event)"
    (imagePaste)="pasted.push($event)"
  />`,
})
class Screen {
  readonly screen = viewChild.required(QitsTerminalScreen);
  readonly terminalScreenClass = TERMINAL_SCREEN_CLASS;
  readonly attached = signal(true);
  readonly acceptImagePaste = signal(false);
  readonly sizes: ScreenSize[] = [];
  readonly typed: string[] = [];
  readonly links: string[] = [];
  readonly agents: string[] = [];
  readonly images: string[] = [];
  readonly pasted: (readonly File[])[] = [];
  readonly frames = signal<ScreenFrames>({
    generation: 1,
    chunks: [
      '\x1b[1;32magent@workspace\x1b[0m:\x1b[1;34m~/wrapper\x1b[0m$ git status\r\n',
      'On branch ticket/qits-1240\r\n',
      'nothing to commit, working tree clean\r\n',
      '\x1b[1;32magent@workspace\x1b[0m:\x1b[1;34m~/wrapper\x1b[0m$ ',
    ],
  });
}

// Each test waits for `drawn()`, xterm.js's own steps, not for a poll's one second: on a busy
// release slot the lazy import, the parse and the paint took longer, and the poll saw an empty
// screen (qits-3981).
describe('TerminalScreen (screenshots)', () => {
  afterEach(() => document.documentElement.removeAttribute('data-theme'));

  it('draws the session in xterm.js, fitted to its box', async () => {
    const fixture = TestBed.createComponent(Screen);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    await fixture.componentInstance.screen().drawn();
    expect(element.querySelector('.xterm-rows')?.textContent).toContain('working tree clean');
    expect(fixture.componentInstance.sizes.length).toBeGreaterThan(0);
    await expect
      .element(page.elementLocator(element))
      .toMatchScreenshot('session', { kind: 'DATA' });
  });

  it('lets the box paint the background and repaints the text when the scheme changes (qits-2086)', async () => {
    document.documentElement.setAttribute('data-theme', 'light');
    const fixture = TestBed.createComponent(Screen);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    await fixture.componentInstance.screen().drawn();
    expect(element.querySelector('.xterm-rows')?.textContent).toContain('working tree clean');
    // xterm.js paints no background of its own, so a scheme switch never waits on it.
    const background = getComputedStyle(
      element.querySelector<HTMLElement>('.xterm-scrollable-element')!,
    ).backgroundColor;
    expect(background).toBe('rgba(0, 0, 0, 0)');
    // The text is xterm.js's own, in the box's text colour.
    const text = () => getComputedStyle(element.querySelector<HTMLElement>('.xterm-rows')!).color;
    const light = text();

    document.documentElement.setAttribute('data-theme', 'dark');
    await expect.poll(text).not.toBe(light);
    const dark = text();

    document.documentElement.setAttribute('data-theme', 'light');
    await expect.poll(text).toBe(light);
    expect(dark).not.toBe(light);
  });

  it('cancels and forwards F1-F12, Shift+F1-F12 and Escape under screenReaderMode without blocking Alt/Meta/Ctrl+Shift shortcuts (qits-6045, qits-6094, qits-6108)', async () => {
    const fixture = TestBed.createComponent(Screen);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    await fixture.componentInstance.screen().drawn();
    const textarea = element.querySelector<HTMLTextAreaElement>('textarea.xterm-helper-textarea')!;
    textarea.focus();

    const bubbled: string[] = [];
    const onParentKey = (event: KeyboardEvent) => bubbled.push(event.key);
    element.addEventListener('keydown', onParentKey);
    try {
      const bareExpected: readonly (readonly [string, number, string])[] = [
        ['F1', 112, '\x1bOP'],
        ['F2', 113, '\x1bOQ'],
        ['F3', 114, '\x1bOR'],
        ['F4', 115, '\x1bOS'],
        ['F5', 116, '\x1b[15~'],
        ['F6', 117, '\x1b[17~'],
        ['F7', 118, '\x1b[18~'],
        ['F8', 119, '\x1b[19~'],
        ['F9', 120, '\x1b[20~'],
        ['F10', 121, '\x1b[21~'],
        ['F11', 122, '\x1b[23~'],
        ['F12', 123, '\x1b[24~'],
        ['Escape', 27, '\x1b'],
      ];
      for (const [key, keyCode, seq] of bareExpected) {
        const before = fixture.componentInstance.typed.length;
        const event = new KeyboardEvent('keydown', {
          key,
          keyCode,
          which: keyCode,
          bubbles: true,
          cancelable: true,
        });
        textarea.dispatchEvent(event);
        expect(event.defaultPrevented, `${key} should be prevented`).toBe(true);
        expect(fixture.componentInstance.typed.slice(before)).toEqual([seq]);
      }

      const shiftedExpected: readonly (readonly [string, number, string])[] = [
        ['F1', 112, '\x1b[1;2P'],
        ['F2', 113, '\x1b[1;2Q'],
        ['F3', 114, '\x1b[1;2R'],
        ['F4', 115, '\x1b[1;2S'],
        ['F5', 116, '\x1b[15;2~'],
        ['F6', 117, '\x1b[17;2~'],
        ['F7', 118, '\x1b[18;2~'],
        ['F8', 119, '\x1b[19;2~'],
        ['F9', 120, '\x1b[20;2~'],
        ['F10', 121, '\x1b[21;2~'],
        ['F11', 122, '\x1b[23;2~'],
        ['F12', 123, '\x1b[24;2~'],
      ];
      for (const [key, keyCode, seq] of shiftedExpected) {
        const before = fixture.componentInstance.typed.length;
        const event = new KeyboardEvent('keydown', {
          key,
          keyCode,
          which: keyCode,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        });
        textarea.dispatchEvent(event);
        expect(event.defaultPrevented, `Shift+${key} should be prevented`).toBe(true);
        expect(fixture.componentInstance.typed.slice(before)).toEqual([seq]);
      }
      const ctrlExpected: readonly (readonly [string, number, string])[] = [
        ['F1', 112, '\x1b[1;5P'],
        ['F2', 113, '\x1b[1;5Q'],
        ['F5', 116, '\x1b[15;5~'],
      ];
      for (const [key, keyCode, seq] of ctrlExpected) {
        const before = fixture.componentInstance.typed.length;
        const event = new KeyboardEvent('keydown', {
          key,
          keyCode,
          which: keyCode,
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        });
        textarea.dispatchEvent(event);
        expect(event.defaultPrevented, `Ctrl+${key} should be prevented`).toBe(true);
        expect(fixture.componentInstance.typed.slice(before)).toEqual([seq]);
      }
      expect(bubbled).toEqual([]);

      const passthrough: readonly (readonly [string, number, KeyboardEventInit])[] = [
        ['F4', 115, { altKey: true }],
        ['F12', 123, { metaKey: true }],
        ['F12', 123, { ctrlKey: true, shiftKey: true }],
      ];
      for (const [key, keyCode, mods] of passthrough) {
        const before = fixture.componentInstance.typed.length;
        const event = new KeyboardEvent('keydown', {
          key,
          keyCode,
          which: keyCode,
          ...mods,
          bubbles: true,
          cancelable: true,
        });
        textarea.dispatchEvent(event);
        expect(
          event.defaultPrevented,
          `${key} with ${JSON.stringify(mods)} should not be prevented`,
        ).toBe(false);
        expect(fixture.componentInstance.typed.slice(before)).toEqual([]);
      }
    } finally {
      element.removeEventListener('keydown', onParentKey);
    }
  });

  it('emits openLink, activeAgentChange, and openImages from private OSC 5113 frames (qits-6045, qits-6094)', async () => {
    const fixture = TestBed.createComponent(Screen);
    fixture.detectChanges();
    await fixture.componentInstance.screen().drawn();

    fixture.componentInstance.frames.set({
      generation: 1,
      chunks: [
        ...fixture.componentInstance.frames().chunks,
        '\x1b]5113;agent;agent-42\x1b\\',
        '\x1b]5113;open;https://qits.example/work/detail/qits-6045\x1b\\',
        '\x1b]5113;images;agent-42\x1b\\',
        '\x1b]5113;images;\x1b\\',
      ],
    });
    fixture.detectChanges();
    await fixture.componentInstance.screen().drawn();

    expect(fixture.componentInstance.agents).toEqual(['agent-42']);
    expect(fixture.componentInstance.links).toEqual(['https://qits.example/work/detail/qits-6045']);
    expect(fixture.componentInstance.images).toEqual(['agent-42']);
  });

  it('captures image pastes on xterm’s textarea before xterm stops propagation (qits-6045)', async () => {
    const fixture = TestBed.createComponent(Screen);
    fixture.componentInstance.acceptImagePaste.set(true);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    await fixture.componentInstance.screen().drawn();
    const textarea = element.querySelector<HTMLTextAreaElement>('textarea.xterm-helper-textarea')!;
    textarea.focus();

    const image = new File([new Uint8Array([137, 80, 78, 71])], 'clip.png', { type: 'image/png' });
    const dt = new DataTransfer();
    dt.items.add(image);
    const paste = new ClipboardEvent('paste', {
      clipboardData: dt,
      bubbles: true,
      cancelable: true,
    });
    textarea.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.pasted).toHaveLength(1);
    expect(fixture.componentInstance.pasted[0][0].name).toBe('clip.png');
    expect(fixture.componentInstance.typed).toEqual([]);
  });
});
