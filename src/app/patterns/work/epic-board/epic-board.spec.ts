import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { WorkEntry } from '$core/work/work.consumes';
import type { WorkNode } from '$core/work/work-tree';
import { testProjectScope } from '../../../../testing/project-scope';
import { EpicBoard } from './epic-board';

const node = (entry: Partial<WorkEntry>): WorkNode => ({
  entry: { qualifiedId: 'qits-1', title: 'An epic', archetype: 'EPIC', ...entry } as WorkEntry,
  children: [],
  context: false,
  column: 1,
  tasks: { verified: 0, total: 0 },
});

@Component({
  imports: [EpicBoard],
  template: `<app-epic-board [node]="node()" />`,
})
class Host {
  readonly node = input.required<WorkNode>();
}

describe('EpicBoard', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), testProjectScope(['qits'])],
    });
  });

  function render(item: WorkNode) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentRef.setInput('node', item);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('renders plain status when unblocked and <status> (blocked) when blocked (qits-6175)', () => {
    const unblocked = render(node({ status: 'IMPLEMENTING', blocked: false }));
    expect(unblocked.querySelector('header ui-tag')?.textContent?.trim()).toBe('implementing');

    const blocked = render(node({ status: 'IMPLEMENTING', blocked: true }));
    expect(blocked.querySelector('header ui-tag')?.textContent?.trim()).toBe(
      'implementing (blocked)',
    );
  });
});
