import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FileTree, type FileTreeRow } from './file-tree';

const ROWS: readonly FileTreeRow[] = [
  { path: 'src/main', name: 'main', dir: true, prefix: ['src'], depth: 0, open: true },
  { path: 'src/main/App.java', name: 'App.java', dir: false, prefix: [], depth: 1, open: false },
  { path: 'README.md', name: 'README.md', dir: false, prefix: [], depth: 0, open: false },
];

@Component({
  imports: [FileTree],
  template: `<ui-file-tree
    [rows]="rows"
    selected="README.md"
    (openFile)="opened = $event"
    (toggleDir)="toggled = $event.path"
  />`,
})
class Host {
  readonly rows = ROWS;
  opened = '';
  toggled = '';
}

describe('FileTree', () => {
  it('draws one tree item per row, levelled, the chosen file selected', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const items = [...fixture.nativeElement.querySelectorAll('[role="treeitem"]')] as HTMLElement[];
    expect(items.map((item) => item.getAttribute('aria-level'))).toEqual(['1', '2', '1']);
    expect(items[0].getAttribute('aria-expanded')).toBe('true');
    expect(items[2].getAttribute('aria-selected')).toBe('true');
    expect(items[0].textContent).toContain('src /');
  });

  it('emits a file’s path, and a directory’s row', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const buttons = fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLElement>;
    buttons[1].click();
    buttons[0].click();
    expect(fixture.componentInstance.opened).toBe('src/main/App.java');
    expect(fixture.componentInstance.toggled).toBe('src/main');
  });
});
