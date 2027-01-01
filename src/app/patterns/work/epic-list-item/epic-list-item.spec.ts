import { Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { WorkEntry } from '$core/work/work.consumes';
import { WorkMoves } from '$core/work/work-moves';
import type { WorkNode } from '$core/work/work-tree';
import type { WorkListView } from '$patterns/work/work-list/work-list-view';
import { ReorderList } from '$ui/components/reorder/reorder';
import { testProjectScope } from '../../../../testing/project-scope';
import { EpicListItem } from './epic-list-item';

/** A list node for `entry`, as `WorkGraph` builds one: inline, the tree is not under test. */
const node = (entry: Partial<WorkEntry>, context = false): WorkNode => ({
  entry: { qualifiedId: 'qits-1', title: 'An item', archetype: 'EPIC', ...entry } as WorkEntry,
  children: [],
  context,
  tasks: { verified: 0, total: 0 },
});

/** The item in a list (by default Acceptance), as the work list draws it. */
@Component({
  imports: [EpicListItem],
  // The list the work list draws the item in (qits-753).
  hostDirectives: [ReorderList],
  template: `<app-epic-list-item [node]="node()" [view]="view()" />`,
})
class InAcceptance {
  readonly node = input.required<WorkNode>();
  readonly view = input<WorkListView>('acceptance');
}

describe('EpicListItem', () => {
  const finishLater = vi.fn();

  beforeEach(() => {
    finishLater.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: WorkMoves, useValue: { finishing: signal({}), finishLater } },
        testProjectScope(['qits']),
      ],
    });
  });

  function render(item: WorkNode, view: WorkListView = 'acceptance') {
    const fixture = TestBed.createComponent(InAcceptance);
    fixture.componentRef.setInput('node', item);
    fixture.componentRef.setInput('view', view);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const button = (element: HTMLElement) =>
    element.querySelector('button[aria-label="Mark qits-1 done"]') as HTMLButtonElement;

  it.each([
    ['EPIC', 'VERIFIED', false, true],
    ['EPIC', 'VERIFYING', false, false],
    ['EPIC', 'DONE', false, false],
    ['EPIC', 'VERIFIED', true, false],
  ] as const)(
    'shows the finish button on a %s in %s (context: %s): %s',
    (archetype, status, context, shown) => {
      const element = render(node({ archetype, status }, context));
      // Always rendered, switched by class.
      expect(button(element).classList.contains('hidden')).toBe(!shown);
    },
  );

  it('asks for a finish with Undo on a click', () => {
    const element = render(node({ status: 'VERIFIED' }));
    button(element).click();
    expect(finishLater).toHaveBeenCalledWith(expect.objectContaining({ qualifiedId: 'qits-1' }));
  });

  it('sums up a VERIFIED epic’s verified tasks, and starts expanded', () => {
    const task = (id: string) => node({ qualifiedId: id, archetype: 'TASK' });
    const feature = { ...node({ qualifiedId: 'qits-2', archetype: 'FEATURE' }) };
    // One of its two tasks is VERIFIED; the other is still on the board, in no child here.
    const epic = {
      ...node({ status: 'VERIFIED' }),
      children: [{ ...feature, children: [task('qits-3')] }],
      tasks: { verified: 1, total: 2 },
    };
    const element = render(epic);
    expect(element.querySelector('[lane-summary]')?.textContent).toBe('1 / 2 ✅');
    expect(element.querySelector('ui-expand-button button')?.getAttribute('aria-expanded')).toBe(
      'true',
    );
  });
  it('in a mixed list, shows its own status and no finish button', () => {
    const element = render(node({ status: 'VERIFIED' }), 'mixed');
    expect(button(element).classList.contains('hidden')).toBe(true);
    expect([...element.querySelectorAll('ui-tag')].map((t) => t.textContent?.trim())).toEqual([
      'verified',
    ]);
  });

  it('shows no status in Acceptance when unblocked', () => {
    const element = render(node({ status: 'VERIFIED' }));
    expect([...element.querySelectorAll('ui-tag')].map((t) => t.textContent?.trim())).toEqual([]);
  });

  it.each([
    ['backlog', 'REPORTED', 'reported (blocked)'],
    ['acceptance', 'VERIFIED', 'verified (blocked)'],
    ['board', 'IMPLEMENTING', 'implementing (blocked)'],
    ['mixed', 'READY_FOR_DEV', 'ready_for_dev (blocked)'],
  ] as const)(
    'shows <status> (blocked) in %s when blocked is true (qits-6175)',
    (view, status, expected) => {
      const element = render(node({ status, blocked: true }), view);
      expect([...element.querySelectorAll('ui-tag')].map((t) => t.textContent?.trim())).toEqual([
        expected,
      ]);
    },
  );

  it('shows no blocked status tag on context nodes', () => {
    const element = render(node({ status: 'REPORTED', blocked: true }, true), 'backlog');
    expect([...element.querySelectorAll('ui-tag')].map((t) => t.textContent?.trim())).toEqual([]);
  });

  // The board stacked below md (qits-1861): no columns, so every item says its own status, and
  // only the epic itself is dragged, as on the board.
  it('on the board, shows every item’s own status, and the drag handle on the epic only', () => {
    const child = (id: string, archetype: 'FEATURE' | 'TASK', status: string, context = false) =>
      node({ qualifiedId: id, archetype, status }, context);
    const epic = {
      ...node({ status: 'IMPLEMENTING' }),
      children: [
        {
          ...child('qits-2', 'FEATURE', 'IMPLEMENTING'),
          children: [
            child('qits-3', 'TASK', 'IMPLEMENTED'),
            child('qits-4', 'TASK', 'REPORTED', true),
          ],
        },
      ],
      tasks: { verified: 0, total: 2 },
    };
    const element = render(epic, 'board');
    expect([...element.querySelectorAll('ui-tag')].map((t) => t.textContent?.trim())).toEqual([
      'implementing',
      'implemented',
      'implementing',
    ]);
    const hidden = (id: string) =>
      element.querySelector(`button[aria-label="Move ${id}"]`)?.classList.contains('hidden');
    expect(hidden('qits-1')).toBe(false);
    expect(hidden('qits-2')).toBe(true);
    expect(hidden('qits-3')).toBe(true);
    expect(button(element).classList.contains('hidden')).toBe(true);
    expect(element.querySelector('[lane-summary]')?.textContent).toBe('2 tasks');
    expect(element.querySelector('ui-expand-button button')?.getAttribute('aria-expanded')).toBe(
      'true',
    );
  });

  it('in a mixed list, sums up a DONE epic’s verified tasks, and starts collapsed', () => {
    const task = (id: string) => node({ qualifiedId: id, archetype: 'TASK' });
    const epic = {
      ...node({ status: 'DONE' }),
      children: [task('qits-3')],
      tasks: { verified: 1, total: 1 },
    };
    const element = render(epic, 'mixed');
    expect(element.querySelector('[lane-summary]')?.textContent).toBe('1 / 1 ✅');
    expect(element.querySelector('ui-expand-button button')?.getAttribute('aria-expanded')).toBe(
      'false',
    );
  });
});
