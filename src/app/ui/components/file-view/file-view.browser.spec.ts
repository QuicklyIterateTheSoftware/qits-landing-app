import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { FileView, type FileViewLine } from './file-view';

/** Screenshots of the file view, on synthetic lines (`src/app/ui/`, no backend), two marked. */
const LINES: readonly FileViewLine[] = [
  'archetype: java-service',
  'artifacts:',
  '  - { type: docker, name: qits/qits-ci }',
  '  - { type: maven, name: eu.wohlben.qits:qits-ci-client }',
  '',
  'userflows: qits-ci',
].map((text, at) => ({ number: at + 1, text }));

@Component({
  imports: [FileView],
  host: { class: 'block w-[36rem] p-4' },
  template: `<ui-file-view [lines]="lines" [startLine]="3" [endLine]="4" />`,
})
class View {
  readonly lines = LINES;
}

describe('FileView (screenshots)', () => {
  it('numbers the lines and marks a range', async () => {
    const fixture = TestBed.createComponent(View);
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    await expect.element(view).toMatchTextContent('userflows: qits-ci');
    await expect.element(view).toMatchScreenshot('marked', { kind: 'DATA' });
  });
});
