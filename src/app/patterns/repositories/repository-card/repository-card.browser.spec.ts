import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import type { LineTotals } from '$core/loc/lines-of-code';
import type { RepositoryFacts } from '$core/repositories/component-facts';
import type { RepositoryEntry } from '$core/repositories/repository-records.consumes';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { RepositoryCard } from './repository-card';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const REPOSITORIES = 'a project whose components back up to twins, asked for by its slug';

/** What the Components page knows of `contract-service` beside its row (qits-3653). */
const FACTS: RepositoryFacts = {
  lines: {
    main: 152_400,
    test: 160_300,
    uncounted: false,
    unreadable: 0,
    languages: [
      { language: 'Java', main: 140_000, test: 155_000 },
      { language: 'TypeScript', main: 12_400, test: 5_300 },
    ],
  },
  artifacts: 3,
  services: [{ name: 'qits-contract-service', state: { label: 'Running', tone: 'ok' } }],
  release: { label: '2026.1209.104500', tone: 'ok', seconds: 1800 },
  adoption: undefined,
  unmatched: 2,
};

/** A library's facts: its pipeline, an open request by its id, and its newest release's adoption. */
const LIBRARY_FACTS: RepositoryFacts = {
  lines: { main: 800, test: 1_400, uncounted: false, unreadable: 0, languages: [] },
  artifacts: 1,
  services: [],
  release: { label: 'rr-4', tone: 'waiting', seconds: undefined },
  adoption: { version: '2026.905.1', adopted: 1, adopters: 2 },
};

/** A service the git host cannot read, with the lines it last counted (qits-4766). */
const UNREADABLE_FACTS: RepositoryFacts = {
  ...FACTS,
  lines: { ...(FACTS.lines as LineTotals), unreadable: 1 },
};

/** One the git host cannot read and never counted. */
const NEVER_COUNTED_FACTS: RepositoryFacts = {
  ...FACTS,
  lines: { main: 0, test: 0, uncounted: false, unreadable: 1, languages: [] },
};

/**
 * Screenshots of repository cards, 40rem wide, from qits-githost's "a project whose components back
 * up to twins" (`listProjectRepositoryRecords`, qits-3653): `qits-ci-service`, backed up, with every
 * fact a service's tile shows (`FACTS`: its backup and pipeline in the top corners, its release and
 * deployment in the row, its unmatched parity count and its lines of code in the bottom corners); `qits-release-service`, whose
 * last backup failed 3 commits behind, with no facts known; and `contract-ui-jslib`, a library
 * derived from that row (its id, name and archetype changed), counting its adoption where a
 * service shows its deployment (`LIBRARY_FACTS`). `unreadable` shows the first two opened, as the git
 * host cannot read them: one with its last count, one never counted (qits-4766). The cards and facts are inputs, not answers, so
 * the golden-master guard does not see them. The slug is the recorded project's ("a project
 * exists").
 *
 * The links are declared exits (`open-repository-facts`, qits-3653), followed once each to a stub
 * of the page they open.
 */
@Component({
  imports: [RepositoryCard],
  host: { class: 'grid w-[40rem] grid-cols-2 gap-4 p-4' },
  template: `
    @for (entry of entries(); track entry.repository?.id; let index = $index) {
      <app-repository-card [entry]="entry" [slug]="slug()" [facts]="facts()[index]" />
    }
  `,
})
class Cards {
  readonly entries = input.required<readonly RepositoryEntry[]>();
  readonly slug = input.required<string>();
  readonly facts = input<readonly (RepositoryFacts | undefined)[]>([
    FACTS,
    undefined,
    LIBRARY_FACTS,
  ]);
}

describe('RepositoryCard (screenshots)', () => {
  let slug: string;

  beforeEach(async () => {
    slug = (await goldenMaster('a project exists', 'getProject')).project.slug;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects/:slug/components/:repo/artifacts', children: [] },
          { path: 'projects/:slug/components/:repo/adoption/:version', children: [] },
          { path: 'projects/:slug/components/:repo/parity', children: [] },
          { path: 'projects/:slug/components/:repo/release-requests', children: [] },
          { path: 'system/swarm/services/:id', children: [] },
          { path: 'nodes/-/services/:service', children: [] },
        ]),
      ],
    });
  });

  /** The recorded components' cards, and a library derived from the one behind. */
  async function shown(facts?: readonly RepositoryFacts[]) {
    const listed = await goldenMaster(REPOSITORIES, 'listProjectRepositoryRecords', 'qits-githost');
    const named = (name: string) =>
      listed.entries.find((e: RepositoryEntry) => e.repository?.name === name) as RepositoryEntry;
    const behind = named('qits-release-service');
    const library: RepositoryEntry = {
      ...behind,
      repository: {
        ...behind.repository,
        id: '00000000-0000-4000-8000-000000000009',
        name: 'contract-ui-jslib',
        archetype: 'LIBRARY',
      },
    };
    const fixture = TestBed.createComponent(Cards);
    const entries = [named('qits-ci-service'), behind, library];
    fixture.componentRef.setInput('entries', facts ? entries.slice(0, facts.length) : entries);
    if (facts) fixture.componentRef.setInput('facts', facts);
    fixture.componentRef.setInput('slug', slug);
    fixture.detectChanges();
    await fixture.whenStable();
    return page.elementLocator(fixture.nativeElement as HTMLElement);
  }

  /** The outcomes recorded so far, as `interaction:outcome`. */
  const fired = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it('facts', async () => {
    const locator = await shown();
    await expect.element(locator.getByRole('link', { name: '2026.1209.104500' })).toBeVisible();
    await expect.element(locator.getByText('loc: 152k, test: 160k', { exact: true })).toBeVisible();
    await expect.element(locator.getByRole('link', { name: '2 unmatched' })).toBeVisible();
    await expect.element(locator.getByText('Backup 1 Jan 2026', { exact: true })).toBeVisible();
    await expect
      .element(locator.getByText('Backup 3 unsynced', { exact: true }).first())
      .toBeVisible();
    await expect.element(locator.getByRole('link', { name: '1/2' })).toBeVisible();
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('facts', { kind: 'DATA' });
  });

  it('opened: the expandable section opens above the bottom badges', async () => {
    const locator = await shown();
    await userEvent.click(locator.getByRole('button', { name: 'Show more' }).first());
    await expect.element(locator.getByRole('link', { name: 'Artifacts 3 →' })).toBeVisible();
    await expect.element(locator.getByText('loc: 152k, test: 160k', { exact: true })).toBeVisible();
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('opened', { kind: 'DATA' });
  });

  it('unreadable: the lines say that the git host cannot read the repository', async () => {
    const locator = await shown([UNREADABLE_FACTS, NEVER_COUNTED_FACTS]);
    expect(locator.getByText('loc: unreadable', { exact: true }).elements()).toHaveLength(2);
    for (const button of locator.getByRole('button', { name: 'Show more' }).all()) {
      await userEvent.click(button);
    }
    await expect.element(locator).toMatchTextContent('these are its lines as last counted');
    await expect
      .element(locator.getByText('The git host cannot read this repository.', { exact: true }))
      .toBeVisible();
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('unreadable', { kind: 'DATA' });
  });

  it('open-repository-facts artifacts: the opened section’s link opens the Artifacts page', async () => {
    const locator = await shown();
    await userEvent.click(locator.getByRole('button', { name: 'Show more' }).first());
    await userEvent.click(locator.getByRole('link', { name: 'Artifacts 3 →' }));
    await settle();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${slug}/components/qits-ci-service/artifacts`,
    );
    expect(fired()).toEqual(['open-repository-facts:artifacts']);
  });

  it('open-repository-facts adoption: a library’s count opens its newest release’s adoption', async () => {
    const locator = await shown();
    await userEvent.click(locator.getByRole('link', { name: '1/2' }));
    await settle();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${slug}/components/contract-ui-jslib/adoption/2026.905.1`,
    );
    expect(fired()).toEqual(['open-repository-facts:adoption']);
  });

  it('open-repository-facts releases: the newest release opens the release requests', async () => {
    const locator = await shown();
    await userEvent.click(locator.getByRole('link', { name: '2026.1209.104500' }));
    await settle();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${slug}/components/qits-ci-service/release-requests`,
    );
    expect(fired()).toEqual(['open-repository-facts:releases']);
  });

  it('open-repository-facts service: the deployment opens its swarm service', async () => {
    const locator = await shown();
    await userEvent.click(locator.getByRole('link', { name: 'Running' }));
    await settle();
    expect(TestBed.inject(Router).url).toBe('/system/swarm/services/qits-contract-service');
    expect(fired()).toEqual(['open-repository-facts:service']);
  });

  it('open-repository-facts nodesService: one that nodes-control runs opens its page in Nodes (qits-5769)', async () => {
    const [service] = FACTS.services;
    const locator = await shown([{ ...FACTS, services: [{ ...service, id: 'a-service' }] }]);
    await expect.element(locator).toMatchScreenshot('nodes-service', { kind: 'DATA' });
    await userEvent.click(locator.getByRole('link', { name: 'Running' }));
    await settle();
    expect(TestBed.inject(Router).url).toBe('/nodes/-/services/a-service');
    expect(fired()).toEqual(['open-repository-facts:nodesService']);
  });

  it('open-repository-facts parity: the unmatched badge opens the Feature parity page', async () => {
    const locator = await shown();
    await userEvent.click(locator.getByRole('link', { name: '2 unmatched' }));
    await settle();
    expect(TestBed.inject(Router).url).toBe(`/projects/${slug}/components/qits-ci-service/parity`);
    expect(fired()).toEqual(['open-repository-facts:parity']);
  });
});
