import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import type { RepositoryFacts } from '$core/repositories/component-facts';
import type { RepositoryEntry } from '$core/repositories/repository-records.consumes';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { RepositoryCard } from './repository-card';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const REPOSITORIES = 'a project with repository rows';

/** What the Components page knows of `contract-service` beside its row (qits-3653). */
const FACTS: RepositoryFacts = {
  lines: {
    main: 152_400,
    test: 160_300,
    uncounted: false,
    languages: [
      { language: 'Java', main: 140_000, test: 155_000 },
      { language: 'TypeScript', main: 12_400, test: 5_300 },
    ],
  },
  pipeline: 'java-service',
  artifacts: 3,
  services: [{ name: 'qits-contract-service', state: { label: 'Running', tone: 'ok' } }],
  release: { version: '2026.1209.104500', seconds: 1800 },
};

/**
 * Screenshots of repository cards, 40rem wide, from qits-githost's "a project with repository
 * rows" (`listProjectRepositoryRecords`, qits-3387): `contract-service` with every fact the
 * Components page shows (`FACTS`: its artifacts and pipeline in the top corners, its lines of code
 * in the bottom ones, its deployment beside its backup, its last release), and `contract-frontend`,
 * derived from the same row (its id, name and archetype changed), with no facts known. The cards
 * are inputs, not answers, so the golden-master guard does not see them. The slug is the recorded
 * project's ("a project exists").
 *
 * The badges' links are declared exits (`open-repository-facts`, qits-3653), followed once each to
 * a stub of the page they open.
 */
@Component({
  imports: [RepositoryCard],
  host: { class: 'grid w-[40rem] grid-cols-2 gap-4 p-4' },
  template: `
    @for (entry of entries(); track entry.repository?.id; let first = $first) {
      <app-repository-card [entry]="entry" [slug]="slug()" [facts]="first ? facts : undefined" />
    }
  `,
})
class Cards {
  readonly entries = input.required<readonly RepositoryEntry[]>();
  readonly slug = input.required<string>();
  protected readonly facts = FACTS;
}

describe('RepositoryCard (screenshots)', () => {
  let slug: string;

  beforeEach(async () => {
    slug = (await goldenMaster('a project exists', 'getProject')).project.slug;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects/:slug/components/:repo/artifacts', children: [] },
          { path: 'projects/:slug/releases/ci/:repo', children: [] },
        ]),
      ],
    });
  });

  /** The cards of the recorded service, with its facts, and a frontend without. */
  async function shown() {
    const listed = await goldenMaster(REPOSITORIES, 'listProjectRepositoryRecords', 'qits-githost');
    const service = listed.entries.find(
      (e: RepositoryEntry) => e.repository?.name === 'contract-service',
    ) as RepositoryEntry;
    const frontend: RepositoryEntry = {
      ...service,
      repository: {
        ...service.repository,
        id: '00000000-0000-4000-8000-000000000009',
        name: 'contract-frontend',
        archetype: 'FRONTEND',
      },
    };
    const fixture = TestBed.createComponent(Cards);
    fixture.componentRef.setInput('entries', [service, frontend]);
    fixture.componentRef.setInput('slug', slug);
    fixture.detectChanges();
    await fixture.whenStable();
    return page.elementLocator(fixture.nativeElement as HTMLElement);
  }

  /** The outcomes recorded so far, as `interaction:outcome`. */
  const fired = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it('facts', async () => {
    const locator = await shown();
    await expect.element(locator.getByRole('link', { name: 'Artifacts 3' })).toBeVisible();
    await expect.element(locator.getByRole('link', { name: 'java-service' })).toBeVisible();
    await expect.element(locator.getByText('loc 152k', { exact: true })).toBeVisible();
    await expect.element(locator.getByText('test loc 160k', { exact: true })).toBeVisible();
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('facts', { kind: 'DATA' });
  });

  it('open-repository-facts artifacts: the top left badge opens the Artifacts page', async () => {
    const locator = await shown();
    await userEvent.click(locator.getByRole('link', { name: 'Artifacts 3' }));
    await settle();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${slug}/components/contract-service/artifacts`,
    );
    expect(fired()).toEqual(['open-repository-facts:artifacts']);
  });

  it('open-repository-facts ci: the top right badge opens the repository’s CI runs', async () => {
    const locator = await shown();
    await userEvent.click(locator.getByRole('link', { name: 'java-service' }));
    await settle();
    expect(TestBed.inject(Router).url).toBe(`/projects/${slug}/releases/ci/contract-service`);
    expect(fired()).toEqual(['open-repository-facts:ci']);
  });
});
