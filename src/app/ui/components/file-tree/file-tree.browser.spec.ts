import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { FileTree, type FileTreeRow } from './file-tree';

/**
 * Screenshots of the file tree, on synthetic rows (`src/app/ui/`, no backend): a folded chain
 * open, a file in it, a closed directory and a chosen file.
 */
const ROWS: readonly FileTreeRow[] = [
  { path: '.config/qits', name: 'qits', dir: true, prefix: ['.config'], depth: 0, open: false },
  { path: 'src/main/java', name: 'java', dir: true, prefix: ['src', 'main'], depth: 0, open: true },
  {
    path: 'src/main/java/App.java',
    name: 'App.java',
    dir: false,
    prefix: [],
    depth: 1,
    open: false,
  },
  { path: 'README.md', name: 'README.md', dir: false, prefix: [], depth: 0, open: false },
  { path: 'pom.xml', name: 'pom.xml', dir: false, prefix: [], depth: 0, open: false },
];

@Component({
  imports: [FileTree],
  host: { class: 'block w-[20rem] p-4' },
  template: `<ui-file-tree [rows]="rows" selected="src/main/java/App.java" />`,
})
class Tree {
  readonly rows = ROWS;
}

describe('FileTree (screenshots)', () => {
  it('folds a chain into one row, open, with its chosen file', async () => {
    const fixture = TestBed.createComponent(Tree);
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    await expect.element(view).toMatchTextContent('App.java');
    await expect.element(view).toMatchScreenshot('tree', { kind: 'DATA' });
  });
});
