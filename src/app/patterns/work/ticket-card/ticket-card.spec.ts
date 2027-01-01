import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { WorkEntry } from '$core/work/work.consumes';
import type { WorkNode } from '$core/work/work-tree';
import { ReorderList } from '$ui/components/reorder/reorder';
import { testProjectScope } from '../../../../testing/project-scope';
import { TicketCard } from './ticket-card';

const node = (entry: Partial<WorkEntry>, context = false): WorkNode => ({
  entry: { qualifiedId: 'qits-1', title: 'A ticket', archetype: 'TICKET', ...entry } as WorkEntry,
  children: [],
  context,
  column: 1,
  tasks: { verified: 0, total: 0 },
});

@Component({
  imports: [TicketCard],
  hostDirectives: [ReorderList],
  template: `<app-ticket-card [node]="node()" />`,
})
class Host {
  readonly node = input.required<WorkNode>();
}

describe('TicketCard', () => {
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

  it('shows no status tag when unblocked', () => {
    const element = render(node({ status: 'IMPLEMENTING', blocked: false }));
    expect([...element.querySelectorAll('ui-tag')].map((t) => t.textContent?.trim())).toEqual([]);
  });

  it('shows <status> (blocked) when blocked is true (qits-6175)', () => {
    const element = render(node({ status: 'IMPLEMENTING', blocked: true }));
    expect([...element.querySelectorAll('ui-tag')].map((t) => t.textContent?.trim())).toEqual([
      'implementing (blocked)',
    ]);
  });
});
