import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import type { BranchCommit } from '$core/code/history.consumes';
import type { RepositoryReleaseRequest } from '$core/release-requests/repository-release-requests.consumes';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { page } from 'vitest/browser';
import { testWorkLink } from '../../../../testing/work-link';
import { ReleaseHistory } from './release-history';

/**
 * A default branch's history on synthetic commits: a push newer than every release; a release of
 * three branches of 3, 8 and 1 commits, the last merged into the second; one of bumps only; and an
 * old one whose request did not keep its two branches' commits.
 */
const list: BranchCommit[] = [];
const commit = (hash: string, message: string, ...parents: string[]) =>
  list.push({
    hash,
    shortHash: hash.padEnd(7, '0'),
    author: 'dana.weber',
    date: '2026-10-09T12:00:00+02:00',
    message,
    files: ['a.ts', 'b.ts'],
    parents,
  });
commit('push', 'docs: say who approves', 'r3');
commit('r3', 'release(2026.1009.3): release request q-rr-3', 'shots');
commit('shots', 'chore: update screenshot baselines', 'm');
commit('m', 'Release request q-rr-3: ticket/three, epic/seven, ticket/one', 'r2', 'c3', 's8');
commit('c3', 'feat: the export, third part', 'c2');
commit('c2', 'feat: the export, second part', 'c1');
commit('c1', 'feat: the export, first part', 'r2');
commit('s8', 'fix: part 8', 's7');
commit('s7', 'fix: a very long subject that does not fit on the card and is cut at its end', 's6');
commit('s6', 'fix: part 6', 's5');
commit('s5', "Merge branch 'ticket/one' into epic/seven", 's4', 'i1');
commit('i1', 'fix: the rounding', 'r2');
for (let k = 4; k > 1; k--) commit(`s${k}`, `fix: part ${k}`, `s${k - 1}`);
commit('s1', 'fix: part 1', 'r2');
commit('r2', 'bump(platform): 2 dependencies', 'r1');
commit('r1', 'fix: the last of the old ones', 'o1');
commit('o1', 'fix: the first of the old ones', 'before');

const release = (
  n: number,
  at: string,
  sources: RepositoryReleaseRequest['sources'],
): RepositoryReleaseRequest =>
  ({
    qualifiedId: `q-rr-${n}`,
    projectSlug: 'q',
    state: 'FINALIZED',
    version: `2026.1009.${n}`,
    mergedSha: at,
    releasedSha: at,
    sources,
  }) as RepositoryReleaseRequest;
const RELEASES = [
  release(3, 'r3', [
    { name: 'main', headSha: 'r2' },
    { name: 'ticket/three', headSha: 'c3' },
    { name: 'epic/seven', headSha: 's8' },
    { name: 'ticket/one', headSha: 'i1' },
  ]),
  release(2, 'r2', [{ name: 'main', headSha: 'r1' }]),
  release(1, 'r1', [
    { name: 'main', headSha: null },
    { name: 'ticket/old', headSha: null },
    { name: 'ticket/older', headSha: null },
  ]),
];

@Component({
  imports: [ReleaseHistory],
  host: { class: 'block p-4' },
  template: `<app-release-history
    [commits]="commits()"
    [releases]="releases()"
    slug="q"
    repo="app"
    branch="main"
  />`,
})
class Host {
  readonly commits = signal<readonly BranchCommit[]>(list);
  readonly releases = signal<readonly RepositoryReleaseRequest[] | undefined>(RELEASES);
}
@Component({ template: '' })
class Blank {}

describe('ReleaseHistory', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Blank }]),
        testWorkLink,
        provideQitsWorkBriefs(async () => []),
      ],
    });
  });
  afterEach(() => page.viewport(800, 600));

  async function render(width: number, height = 1000) {
    await page.viewport(width, height);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    return { fixture, host, view: page.elementLocator(host) };
  }

  it('puts each of a release’s branches in a row to its right, its commits running to the right', async () => {
    const { host, view } = await render(1180);
    const cards = (name: string) =>
      view.getByRole('list', { name: `Commits of ${name}`, exact: true }).getByRole('listitem');
    await expect.element(cards('ticket/three').first()).toBeVisible();
    expect(cards('ticket/three').elements()).toHaveLength(3);
    expect(cards('epic/seven').elements()).toHaveLength(7);
    expect(cards('ticket/one').elements()).toHaveLength(1);
    expect(cards('ticket/old, ticket/older').elements()).toHaveLength(1);
    const at = (element: Element) => element.getBoundingClientRect();
    const row = (name: string) => host.querySelector(`section[aria-label="${name}"]`)!;
    const name = (branch: string) => at(row(branch).querySelector('h3')!);
    const first = (branch: string) => at(row(branch).querySelector('li')!);
    // One below the other, close together; each branch's commits right of its name, side by side.
    for (const [upper, lower] of [
      ['ticket/three', 'epic/seven'],
      ['epic/seven', 'ticket/one'],
    ]) {
      const gap = name(lower).top - at(row(upper)).bottom;
      expect(gap).toBeGreaterThanOrEqual(-1);
      expect(gap).toBeLessThan(16);
    }
    for (const branch of ['ticket/three', 'epic/seven', 'ticket/one', 'ticket/old, ticket/older']) {
      expect(first(branch).left).toBeGreaterThan(name(branch).right);
      expect(first(branch).top).toBeCloseTo(name(branch).top, 0);
      // The same column in every release.
      expect(first(branch).left).toBeCloseTo(first('ticket/three').left, 0);
    }
    const [newest, next] = [...row('ticket/three').querySelectorAll('li')].map(at);
    expect(next.top).toBe(newest.top);
    expect(next.left).toBeGreaterThan(newest.right);
    // ticket/one was merged into epic/seven: indented under it.
    expect(name('ticket/one').left).toBeGreaterThan(name('epic/seven').left);
    const release = at(host.querySelector('[data-release="q-rr-3"] a')!);
    expect(name('ticket/three').left).toBeGreaterThan(release.right);
    await expect.element(view).toMatchScreenshot('releases', { kind: 'DATA' });
  });

  it('shows the rest of a branch and the platform’s own commits on request', async () => {
    const { host, view } = await render(1180);
    await view.getByRole('button', { name: '1 older commit', exact: true }).click();
    await view.getByRole('button', { name: 'Show 3 by the platform' }).click();
    await expect.element(view.getByText('chore: update screenshot baselines')).toBeVisible();
    await expect.element(view).toMatchScreenshot('releases-whole', { kind: 'DATA' });
    for (const button of host.querySelectorAll<HTMLElement>('[aria-expanded="false"]')) {
      button.click();
    }
    await expect
      .poll(
        () =>
          new Set(
            [...host.querySelectorAll('a[href*="/commits/"]')].map((a) => a.getAttribute('href')),
          ).size,
      )
      .toBe(list.length);
  });

  it('stacks everything on a phone, nothing wider than the screen', async () => {
    const { host, view } = await render(390, 1400);
    await expect.element(view.getByText('2026.1009.3')).toBeVisible();
    expect(host.scrollWidth).toBeLessThanOrEqual(390);
    await expect.element(view).toMatchScreenshot('releases-phone', { kind: 'DATA' });
  });

  it('is one stack without releases, a hundred commits at first', async () => {
    const { fixture, view } = await render(1180);
    fixture.componentInstance.releases.set(undefined);
    fixture.componentInstance.commits.set(
      Array.from({ length: 130 }, (_, k) => ({
        ...list[0],
        hash: `n${k}`,
        message: `commit ${k}`,
      })),
    );
    fixture.detectChanges();
    const links = () => view.getByRole('link').elements().length;
    await expect.poll(links).toBe(100);
    await view.getByRole('button', { name: '30 older commits', exact: true }).click();
    await expect.poll(links).toBe(130);
  });

  it('open-history-release request: a release opens its release request', async () => {
    const { view } = await render(1180);
    const link = view.getByRole('link', { name: '2026.1009.3' });
    await expect
      .element(link)
      .toHaveAttribute('href', '/projects/q/components/app/release-requests/q-rr-3');
    await link.click();
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-history-release:request',
    ]);
  });
});
