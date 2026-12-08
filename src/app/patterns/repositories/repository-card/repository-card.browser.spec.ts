import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import type { RepositoryEntry } from '$core/repositories/repository-records.consumes';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { RepositoryCard } from './repository-card';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const REPOSITORIES = 'a project with repository rows';

/**
 * Screenshots of the repository cards that link pages, 40rem wide, from qits-githost's "a project
 * with repository rows" (`listProjectRepositoryRecords`, qits-3387): `contract-frontend`, whose card
 * links its UI builder, and `contract-service` (SERVICE), whose card links its contracts and
 * entities. No githost recording holds a frontend, so `contract-frontend` is derived from the
 * recorded `contract-service` row: its id, name and archetype (FRONTEND) changed. The cards are inputs,
 * not answers, so the golden-master guard does not see them. The slug is the recorded project's ("a
 * project exists").
 *
 * Each link is a declared exit (`open-repository-pages`, epic qits-2000; every card's `Docs →`,
 * `open-repository-docs`, qits-2336), shown by `linked` and followed once, to a stub of the page it
 * opens.
 */
@Component({
  imports: [RepositoryCard],
  host: { class: 'grid w-[40rem] grid-cols-2 gap-4 p-4' },
  template: `
    @for (entry of entries(); track entry.repository?.id) {
      <app-repository-card [entry]="entry" [slug]="slug()" />
    }
  `,
})
class Cards {
  readonly entries = input.required<readonly RepositoryEntry[]>();
  readonly slug = input.required<string>();
}

describe('RepositoryCard (screenshots)', () => {
  let slug: string;

  beforeEach(async () => {
    slug = (await goldenMaster('a project exists', 'getProject')).project.slug;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects/:slug/components/:repo/ui-builder', children: [] },
          { path: 'projects/:slug/components/:repo/contracts', children: [] },
          { path: 'projects/:slug/components/:repo/entities', children: [] },
          { path: 'projects/:slug/components/:repo/docs', children: [] },
        ]),
      ],
    });
  });

  /** The cards of the recorded frontend and service. */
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
    fixture.componentRef.setInput('entries', [frontend, service]);
    fixture.componentRef.setInput('slug', slug);
    fixture.detectChanges();
    await fixture.whenStable();
    return page.elementLocator(fixture.nativeElement as HTMLElement);
  }

  /** The outcomes recorded so far, as `interaction:outcome`. */
  const fired = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it('linked', async () => {
    const locator = await shown();
    await expect.element(locator.getByRole('link', { name: 'UI builder →' })).toBeVisible();
    await expect.element(locator.getByRole('link', { name: 'Contracts →' })).toBeVisible();
    await expect.element(locator.getByRole('link', { name: 'Entities →' })).toBeVisible();
    expect(locator.getByRole('link', { name: 'Docs →' }).elements()).toHaveLength(2);
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('linked', { kind: 'DATA' });
  });

  it('open-repository-pages uiBuilder: a frontend’s card opens its UI builder', async () => {
    const locator = await shown();
    await userEvent.click(locator.getByRole('link', { name: 'UI builder →' }));
    await settle();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${slug}/components/contract-frontend/ui-builder`,
    );
    expect(fired()).toEqual(['open-repository-pages:uiBuilder']);
  });

  it('open-repository-pages contracts: a service’s card opens its contracts', async () => {
    const locator = await shown();
    await userEvent.click(locator.getByRole('link', { name: 'Contracts →' }));
    await settle();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${slug}/components/contract-service/contracts`,
    );
    expect(fired()).toEqual(['open-repository-pages:contracts']);
  });

  it('open-repository-pages entities: a service’s card opens its entity map', async () => {
    const locator = await shown();
    await userEvent.click(locator.getByRole('link', { name: 'Entities →' }));
    await settle();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${slug}/components/contract-service/entities`,
    );
    expect(fired()).toEqual(['open-repository-pages:entities']);
  });

  it('open-repository-docs repository: every card opens its repository’s Docs page', async () => {
    const locator = await shown();
    await userEvent.click(locator.getByRole('link', { name: 'Docs →' }).last());
    await settle();
    expect(TestBed.inject(Router).url).toBe(`/projects/${slug}/components/contract-service/docs`);
    expect(fired()).toEqual(['open-repository-docs:repository']);
  });
});
