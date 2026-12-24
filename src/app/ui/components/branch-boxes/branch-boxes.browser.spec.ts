import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { branchBoxes, type BranchCommit } from '$core/release-requests/branch-boxes';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { page, userEvent } from 'vitest/browser';
import { testWorkLink } from '../../../../testing/work-link';
import { BranchBoxesView, type CommitEntry } from './branch-boxes';

/**
 * The branches of a release request, on synthetic commits: 23 chained fold merges, 25 bumps on
 * maintenance/dependencies, a ticket branch of two commits whose newest came after the last fold,
 * one of three with a branch of a single commit merged into it, and main without commits of its own.
 */
function commits(): BranchCommit[] {
  const list: BranchCommit[] = [{ hash: 'a2', parents: ['a1'], fold: false }];
  for (let k = 23; k >= 1; k--) {
    list.push({
      hash: `f${k}`,
      parents: k === 1 ? ['base', 'b3', 'a1', 'c3'] : [`f${k - 1}`, `b${k + 2}`],
      fold: true,
    });
    list.push({ hash: `b${k + 2}`, parents: [`b${k + 1}`], fold: false });
  }
  list.push({ hash: 'c3', parents: ['c2', 'd1'], fold: false });
  for (const [hash, parent] of [
    ['c2', 'c1'],
    ['b2', 'b1'],
    ['b1', 'old'],
    ['a1', 'old'],
    ['c1', 'old'],
    ['d1', 'old'],
  ]) {
    list.push({ hash, parents: [parent], fold: false });
  }
  return list;
}

const subjectOf = (hash: string) =>
  hash.startsWith('f')
    ? 'Release request r1: maintenance/dependencies'
    : hash.startsWith('b')
      ? `bump(dependencies): ${hash.slice(1)} dependencies`
      : `fix: the ${hash} part`;

@Component({
  imports: [BranchBoxesView],
  template: `
    <ui-branch-boxes
      [boxes]="sorted.boxes"
      [entries]="entries"
      [header]="head"
      [expanded]="expanded()"
      [expansion]="opened"
      (toggle)="press($event)"
    />
    <ng-template #head let-branch>
      <p class="m-0 truncate font-mono text-xs font-semibold" [title]="branch.label">
        {{ branch.label }}
      </p>
      @if (branch.kind === 'source') {
        <input
          class="mt-1 w-full border border-line text-xs"
          [attr.aria-label]="'Note on ' + branch.label"
        />
        @if (tall() === branch.label) {
          <p class="m-0 h-24 text-xs">Asked for a reason</p>
        }
      }
    </ng-template>
    <ng-template #opened let-hash
      ><p class="m-0 text-sm">The changes of {{ hash }}</p></ng-template
    >
  `,
  host: { class: 'block p-4' },
})
class Host {
  readonly sorted = branchBoxes({
    commits: commits(),
    mergedSha: 'f23',
    backingBranch: 'rel/r1',
    sources: [
      { name: 'main', tipSha: 'main-tip' },
      { name: 'maintenance/dependencies', tipSha: 'b25' },
      { name: 'ticket/a', tipSha: 'a2' },
      { name: 'ticket/remove-the-workspace-services-from-the-old-plane', tipSha: 'c3' },
      { name: 'ticket/d', tipSha: 'd1' },
    ],
  });
  readonly entries = commits().map(({ hash }): CommitEntry => ({
    hash,
    shortHash: hash.padEnd(7, '0'),
    subject: subjectOf(hash),
    author: 'dana.weber',
    when: '3h ago',
    title: '9 Oct 2026 12:00:00Z',
    label: this.sorted.notYetFolded.has(hash) ? 'not yet folded' : undefined,
  }));
  readonly expanded = signal<ReadonlySet<string>>(new Set());
  readonly tall = signal('');
  press(hash: string): void {
    this.expanded.set(new Set([hash]));
  }
}

describe('BranchBoxesView', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [testWorkLink, provideQitsWorkBriefs(async () => [])],
    });
  });
  afterEach(() => page.viewport(800, 600));

  async function render(width: number, height = 1000) {
    await page.viewport(width, height);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const view = page.elementLocator(host);
    await expect.element(view.getByRole('region', { name: 'rel/r1' })).toBeVisible();
    const box = (name: string) =>
      host.querySelector(`[data-branch="${name}"]`)!.getBoundingClientRect();
    return { fixture, host, view, box };
  }

  const NAMES = [
    'rel/r1',
    'maintenance/dependencies',
    'ticket/a',
    'ticket/remove-the-workspace-services-from-the-old-plane',
    'ticket/d',
    'main',
  ];
  const overlap = (a: DOMRect, b: DOMRect) =>
    a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const overlaps = (box: (name: string) => DOMRect) =>
    NAMES.flatMap((a, i) =>
      NAMES.slice(i + 1).flatMap((b) => (overlap(box(a), box(b)) ? [`${a} / ${b}`] : [])),
    );

  it('holds each branch’s commits in its own box, around the release’s', async () => {
    const { view, box } = await render(1120);
    const bumps = view.getByRole('list', { name: 'Commits of maintenance/dependencies' });
    await expect.element(bumps.getByRole('listitem').nth(4)).toBeVisible();
    expect(bumps.getByRole('listitem').elements()).toHaveLength(5);
    await expect.element(view.getByText('not yet folded')).toBeVisible();
    await expect.poll(() => overlaps(box)).toEqual([]);
    // The release in the middle; main, which brought nothing, above it and the others at its sides.
    const release = box('rel/r1');
    expect(box('main').bottom).toBeLessThan(release.top);
    expect(box('maintenance/dependencies').right).toBeLessThan(release.left);
    expect(box('ticket/remove-the-workspace-services-from-the-old-plane').left).toBeGreaterThan(
      release.right,
    );
    // ticket/d was merged into the branch over it, and is joined to that one.
    const outer = box('ticket/remove-the-workspace-services-from-the-old-plane');
    expect(box('ticket/d').left).toBe(outer.left);
    expect(box('ticket/d').top).toBeGreaterThan(outer.bottom);
    const inner = view.getByRole('list', { name: 'Commits of ticket/d', exact: true });
    await expect.element(inner).toMatchTextContent('fix: the d1 part');
    await expect.element(view).toMatchScreenshot('boxes', { kind: 'DATA' });
  });

  it('shows the rest of a branch on request, and hides it again', async () => {
    const { view, box } = await render(1120);
    const bumps = view.getByRole('list', { name: 'Commits of maintenance/dependencies' });
    await view.getByRole('button', { name: '20 older commits', exact: true }).click();
    await expect.poll(() => bumps.getByRole('listitem').elements().length).toBe(25);
    await expect.poll(() => overlaps(box)).toEqual([]);
    await expect.element(view).toMatchScreenshot('whole-branch', { kind: 'DATA' });
    const hide = view.getByRole('button', { name: 'Hide 20 older commits' });
    (hide.element() as HTMLElement).click();
    await expect.poll(() => bumps.getByRole('listitem').elements().length).toBe(5);
    await view.getByRole('button', { name: '22 earlier folds', exact: true }).click();
    const folds = view.getByRole('list', { name: 'Commits of rel/r1' });
    await expect.poll(() => folds.getByRole('listitem').elements().length).toBe(23);
  });

  it('makes room for a box that grows, and keeps what was typed in the others', async () => {
    const { fixture, view, box } = await render(720);
    const note = view.getByRole('textbox', { name: 'Note on main', exact: true });
    (note.element() as HTMLInputElement).value = 'kept';
    await expect.poll(() => overlaps(box)).toEqual([]);
    const before = box('ticket/a').height;
    fixture.componentInstance.tall.set('ticket/a');
    fixture.detectChanges();
    await expect.poll(() => box('ticket/a').height).toBeGreaterThan(before + 50);
    await expect.poll(() => overlaps(box)).toEqual([]);
    expect((note.element() as HTMLInputElement).value).toBe('kept');
  });

  it('stands in one column on a phone, whole boxes wide', async () => {
    const { host, view, box } = await render(390, 844);
    await expect.poll(() => overlaps(box)).toEqual([]);
    const canvas = host.querySelector('vflow')!.getBoundingClientRect();
    for (const name of NAMES) {
      expect(box(name).left).toBeGreaterThanOrEqual(canvas.left);
      expect(box(name).right).toBeLessThanOrEqual(canvas.right);
    }
    await expect.element(view).toMatchScreenshot('phone', { kind: 'DATA' });
  });

  it('opens a commit below the canvas, and brings a focused card into view', async () => {
    const { view, host } = await render(390, 844);
    await userEvent.click(view.getByRole('button', { name: /25 dependencies/ }));
    await expect.element(view).toMatchTextContent('The changes of b25');
    const last = host.querySelector<HTMLElement>('[data-commit="c1"]')!;
    last.focus();
    const canvas = host.querySelector('vflow')!.getBoundingClientRect();
    await expect.poll(() => last.getBoundingClientRect().bottom).toBeLessThanOrEqual(canvas.bottom);
    expect(last.getBoundingClientRect().top).toBeGreaterThanOrEqual(canvas.top);
  });
});
