import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { BranchBox } from '$core/release-requests/branch-boxes';
import { SelectedProject } from '$core/projects/selected-project';
import { provideQitsWorkBriefs, type QitsWorkBrief } from '$core/work/work-briefs';
import { commands, page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { resourceStub } from '../../../../testing/resource-stub';
import { testWorkLink } from '../../../../testing/work-link';
import { BranchBoxesView, type CommitEntry } from './branch-boxes';

const entry = (hash: string, subject: string, label?: string): CommitEntry => ({
  hash,
  shortHash: hash.padEnd(7, '0'),
  subject,
  author: 'dana.weber',
  when: '3h ago',
  title: '9 Oct 2026 12:00:00Z',
  label,
});

/** The briefs door's recording: a ticket and an epic of the project `contract-00000001`. */
const BRIEFS = 'a project with work to brief';
/** An hour and a half after the recorded `updatedAt`, so the brief reads "1h ago" on every run. */
const NOW = new Date('2026-01-01T01:30:00Z');

/** A row whose subject names the recorded ticket, inside a link, as a commit row in a list is. */
@Component({
  imports: [BranchBoxesView],
  host: { class: 'block h-64 w-[40rem] p-4' },
  template: `
    <a id="around" href="#followed" class="block">
      <ui-branch-boxes
        [boxes]="boxes"
        [entries]="entries"
        [project]="project"
        (toggle)="toggled.push($event)"
      />
    </a>
    <p id="outside" class="m-0 mt-24 text-sm">Somewhere else on the page</p>
  `,
})
class Referenced {
  project = '';
  readonly boxes: readonly BranchBox[] = [{ label: 'rel/r1', kind: 'backing', hashes: ['b', 'a'] }];
  entries: CommitEntry[] = [];
  readonly toggled: string[] = [];
}

describe('BranchBoxesView with work references (browser)', () => {
  let ticket: QitsWorkBrief;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const recorded = await goldenMaster(BRIEFS, 'listProjectWorkBriefs');
    const briefs: readonly QitsWorkBrief[] = recorded.briefs;
    ticket = briefs[0];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: SelectedProject, useValue: { projects: resourceStub({ entries: [] }) } },
        // The briefs as qits-projects recorded them, without the HTTP read `workBriefSource` makes.
        testWorkLink,
        provideQitsWorkBriefs(async (_project, ids) =>
          briefs.filter((brief) => ids.includes(brief.qualifiedId)),
        ),
      ],
    });
    history.replaceState(null, '', location.pathname + location.search);
  });

  afterEach(async () => {
    await commands.touch('cancel', 0, 0);
    await commands.parkPointer();
    vi.useRealTimers();
    history.replaceState(null, '', location.pathname + location.search);
  });

  async function render() {
    const fixture = TestBed.createComponent(Referenced);
    fixture.componentInstance.project = ticket.qualifiedId.replace(/-\d+$/, '');
    fixture.componentInstance.entries = [
      entry('b', `feat(${ticket.qualifiedId}): show the status beside the link`),
      entry('a', 'chore: start'),
    ];
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    const ref = view.getByText(ticket.qualifiedId, { exact: true }).first();
    await expect.element(ref).toHaveClass('qits-work-ref');
    // The brief's title is in the panel only; the panel is in the accessibility tree only open.
    const panel = view.getByText(ticket.title);
    const centre = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    };
    const tap = async (element: Element) => {
      const at = centre(element);
      await commands.touch('down', at.x, at.y);
      await commands.touch('up', at.x, at.y);
    };
    return { fixture, view, ref, panel, tap };
  }

  it('opens the brief on hover: the id, its status, when it changed, its title', async () => {
    const { view, ref, panel } = await render();
    await expect.element(panel).not.toBeVisible();
    await userEvent.hover(ref);
    await expect.element(panel).toBeVisible();
    const tooltip = view.getByRole('tooltip');
    await expect.element(tooltip.getByRole('link', { name: ticket.qualifiedId })).toBeVisible();
    const status = ticket.status.toLowerCase().replace(/_/g, ' ');
    await expect
      .element(tooltip)
      .toHaveTextContent(`${ticket.qualifiedId}${status}1h ago${ticket.title}`);
    await expect.element(ref).toHaveAccessibleDescription(new RegExp(ticket.title));
    await expect.element(view).toMatchScreenshot('work-ref-open', { kind: 'DATA' });
  });

  it('on a finger, a tap opens the brief without following the row or the link around it', async () => {
    const { fixture, ref, panel, tap } = await render();
    await tap(ref.element());
    await expect.element(panel).toBeVisible();
    expect(location.hash).toBe('');
    expect(fixture.componentInstance.toggled).toEqual([]);

    // A second tap on the id closes it, and follows nothing either.
    await tap(ref.element());
    await expect.element(panel).not.toBeVisible();
    expect(location.hash).toBe('');
    expect(fixture.componentInstance.toggled).toEqual([]);

    // A tap anywhere outside closes it too.
    await tap(ref.element());
    await expect.element(panel).toBeVisible();
    await tap(document.querySelector('#outside')!);
    await expect.element(panel).not.toBeVisible();
    expect(location.hash).toBe('');
  });
});

/** A row whose subject names an idea, whose link sits in the row's button. */
@Component({
  imports: [BranchBoxesView],
  host: { class: 'block w-[40rem] p-4' },
  template: `<ui-branch-boxes
    [boxes]="boxes"
    [entries]="entries"
    project="qits"
    (toggle)="toggled.push($event)"
  />`,
})
class Linked {
  readonly boxes: readonly BranchBox[] = [{ label: 'rel/r1', kind: 'backing', hashes: ['b', 'a'] }];
  readonly entries = [entry('a', 'feat: qits-i-12')];
  readonly toggled: string[] = [];
}

describe('BranchBoxesView with a link in a subject (browser)', () => {
  for (const how of ['click', 'Enter'] as const) {
    it(`follows the link on ${how} without pressing the row`, async () => {
      TestBed.configureTestingModule({
        providers: [
          provideRouter([{ path: '**', children: [] }]),
          { provide: SelectedProject, useValue: { projects: resourceStub({ entries: [] }) } },
        ],
      });
      const fixture = TestBed.createComponent(Linked);
      fixture.detectChanges();
      const link = page
        .elementLocator(fixture.nativeElement)
        .getByRole('link', { name: 'qits-i-12' });
      // The canvas shows its cards once it has measured them.
      await expect.element(link).toBeVisible();
      if (how === 'click') await userEvent.click(link);
      else {
        (link.element() as HTMLElement).focus();
        await userEvent.keyboard('{Enter}');
      }
      await expect
        .poll(() => TestBed.inject(Router).url)
        .toBe('/projects/qits/ideas/detail/qits-i-12');
      expect(fixture.componentInstance.toggled).toEqual([]);
    });
  }
});
