import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { pngFile } from '../../../../testing/image-paste';
import { TerminalScreen, type ScreenFrames } from './terminal-screen';

@Component({
  imports: [TerminalScreen],
  template: `<ui-terminal-screen
    [frames]="frames()"
    [attached]="attached()"
    [acceptImagePaste]="acceptImagePaste()"
    label="Agent terminal"
    (imagePaste)="pasted.push($event)"
  />`,
})
class Host {
  readonly screen = viewChild.required(TerminalScreen);
  readonly frames = signal<ScreenFrames>({ generation: 1, chunks: ['$ ls\r\n', 'README.md'] });
  readonly attached = signal(true);
  readonly acceptImagePaste = signal(false);
  readonly pasted: (readonly File[])[] = [];
}

/** Without `matchMedia` (jsdom, as on the server) xterm.js is not loaded: the frames show as text. */
describe('TerminalScreen', () => {
  it('shows the frames as text until a terminal can mount, under its label', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[aria-label="Agent terminal"]')).not.toBeNull();
    expect(element.querySelector('pre')?.textContent).toContain('README.md');
    expect(element.querySelector('.xterm')).toBeNull();

    fixture.componentInstance.frames.set({ generation: 2, chunks: ['again'] });
    fixture.detectChanges();
    expect(element.querySelector('pre')?.textContent?.trim()).toBe('again');
  });

  it('is drawn as soon as it gives up mounting xterm.js', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.componentInstance.screen().drawn();
    expect((fixture.nativeElement as HTMLElement).querySelector('.xterm')).toBeNull();
  });

  it('intercepts image pastes only when attached and acceptImagePaste is enabled', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    const group = (fixture.nativeElement as HTMLElement).querySelector('[role="group"]')!;
    const dispatchPaste = (files: readonly File[]) => {
      const event = new Event('paste', { cancelable: true, bubbles: true }) as ClipboardEvent;
      Object.defineProperty(event, 'clipboardData', { value: { files, items: [] } });
      group.dispatchEvent(event);
      return event;
    };

    const image = pngFile();
    // Disabled by default (non-agent terminals).
    expect(dispatchPaste([image]).defaultPrevented).toBe(false);
    expect(fixture.componentInstance.pasted).toEqual([]);

    // Enabled while detached: ignored.
    fixture.componentInstance.acceptImagePaste.set(true);
    fixture.componentInstance.attached.set(false);
    fixture.detectChanges();
    expect(dispatchPaste([image]).defaultPrevented).toBe(false);
    expect(fixture.componentInstance.pasted).toEqual([]);

    // Enabled and attached: prevented and emitted.
    fixture.componentInstance.attached.set(true);
    fixture.detectChanges();
    expect(dispatchPaste([image]).defaultPrevented).toBe(true);
    expect(fixture.componentInstance.pasted).toEqual([[image]]);

    // Plain text / non-image paste is left alone.
    expect(dispatchPaste([]).defaultPrevented).toBe(false);
    expect(fixture.componentInstance.pasted).toHaveLength(1);
  });
});
