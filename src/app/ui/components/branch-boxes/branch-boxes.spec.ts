import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideQitsWorkBriefs, type QitsWorkBrief } from '$core/work/work-briefs';
import type { BranchBox } from '$core/release-requests/branch-boxes';
import { goldenMaster } from '../../../../testing/golden-masters';
import { BranchBoxesView, type CommitEntry } from './branch-boxes';
import { testWorkLink } from '../../../../testing/work-link';

/** The briefs qits-projects recorded: a ticket and an epic of the project `contract-00000001`. */
const BRIEFS: readonly QitsWorkBrief[] = goldenMaster(
  'a project with work to brief',
  'listProjectWorkBriefs',
).briefs;
const [TICKET] = BRIEFS;
const SLUG = TICKET.qualifiedId.replace(/-\d+$/, '');
const SUBJECT = `feat(${TICKET.qualifiedId}): show the status beside the link`;

const entry = (hash: string, subject: string): CommitEntry => ({
  hash,
  shortHash: hash.padEnd(7, '0'),
  subject,
  author: 'dana.weber',
  when: '3h ago',
  title: '9 Oct 2026 12:00:00Z',
});

@Component({
  imports: [BranchBoxesView],
  template: `<ui-branch-boxes
    [boxes]="boxes"
    [entries]="entries"
    [project]="project()"
    (toggle)="toggled.push($event)"
  />`,
})
class Host {
  readonly boxes: readonly BranchBox[] = [{ label: 'rel/r1', kind: 'backing', hashes: ['b', 'a'] }];
  readonly entries = [entry('b', SUBJECT), entry('a', 'chore: start')];
  readonly project = signal<string | undefined>(SLUG);
  readonly toggled: string[] = [];
}

describe('BranchBoxesView', () => {
  let asked: (readonly string[])[];

  beforeEach(() => {
    asked = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        testWorkLink,
        provideQitsWorkBriefs(async (_project, ids) => {
          asked.push(ids);
          return BRIEFS.filter((brief) => ids.includes(brief.qualifiedId));
        }),
      ],
    });
  });

  /** Renders, and lets the briefs' batch go out and its answer land. */
  async function render(project = SLUG) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.project.set(project);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const subject = element.querySelector<HTMLElement>('[data-commit="b"] span.truncate')!;
    return { fixture, element, subject };
  }

  it('draws a subject’s work ids as references, truncated, with the subject as its title', async () => {
    const { fixture, subject } = await render();
    expect(asked).toEqual([[TICKET.qualifiedId]]);
    expect(subject.getAttribute('title')).toBe(SUBJECT);
    expect(subject.classList).toContain('truncate');
    const ref = subject.querySelector<HTMLElement>(
      'qits-commit-message qits-work-ref .qits-work-ref',
    )!;
    expect(ref.textContent).toBe(TICKET.qualifiedId);
    expect(subject.querySelector('[role="tooltip"]')).toBeNull();
    ref.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, pointerType: 'mouse' }));
    fixture.detectChanges();
    const panel = subject.querySelector('[role="tooltip"]')!;
    expect(panel.textContent).toContain(TICKET.title);
  });

  it('draws the subject as plain text without a project', async () => {
    const { subject } = await render('');
    expect(asked).toEqual([]);
    expect(subject.querySelector('qits-work-ref')).toBeNull();
    expect(subject.textContent).toBe(SUBJECT);
  });

  it('pins the brief on mouse click and tap without toggling the card', async () => {
    const { fixture, subject } = await render();
    const ref = subject.querySelector<HTMLElement>('.qits-work-ref')!;

    ref.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    ref.dispatchEvent(click);
    fixture.detectChanges();
    expect(click.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.toggled).toEqual([]);
    expect(subject.querySelector('.qits-work-ref-panel-open')).not.toBeNull();

    // Second click closes it again.
    ref.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
    ref.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(subject.querySelector('.qits-work-ref-panel-open')).toBeNull();

    ref.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
    const tap = new MouseEvent('click', { bubbles: true, cancelable: true });
    ref.dispatchEvent(tap);
    fixture.detectChanges();
    expect(tap.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.toggled).toEqual([]);
    expect(subject.querySelector('.qits-work-ref-panel-open')).not.toBeNull();
  });
});
