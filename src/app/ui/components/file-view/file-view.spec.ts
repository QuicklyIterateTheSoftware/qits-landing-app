import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FileView, type FileViewLine } from './file-view';

const LINES: readonly FileViewLine[] = [
  { number: 1, text: 'one' },
  { number: 2, text: 'two' },
  { number: 3, text: 'three' },
];

@Component({
  imports: [FileView],
  template: `<ui-file-view [lines]="lines" [startLine]="2" [endLine]="3" />`,
})
class Host {
  readonly lines = LINES;
}

describe('FileView', () => {
  it('numbers every line and marks the range', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const lines = [...fixture.nativeElement.querySelectorAll('[data-line]')] as HTMLElement[];
    expect(lines.map((line) => line.querySelector('span')?.textContent?.trim())).toEqual([
      '1',
      '2',
      '3',
    ]);
    expect(lines.map((line) => line.querySelector('code')?.textContent)).toEqual([
      'one',
      'two',
      'three',
    ]);
    expect(lines.map((line) => line.classList.contains('bg-warning-soft'))).toEqual([
      false,
      true,
      true,
    ]);
  });
});
