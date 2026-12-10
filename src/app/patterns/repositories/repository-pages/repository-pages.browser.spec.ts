import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { RepositoryPages } from './repository-pages';

/** The router navigates after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/**
 * Screenshots of a repository's page links (`RepositoryPages`): a service's (Contracts, Entities,
 * Docs) and a frontend's (UI builder, Docs), each in its own row. The archetypes are inputs, so the
 * frontend needs no recording: no qits-githost recording holds one. The UI builder link is followed
 * once, to a stub of the page it opens; the repository page's spec follows the others.
 */
@Component({
  imports: [RepositoryPages],
  host: { class: 'flex w-[40rem] flex-col gap-3 p-4' },
  template: `
    <nav class="flex flex-wrap gap-2" aria-label="Service pages">
      <app-repository-pages slug="qits" repo="qits-ci-service" archetype="SERVICE" />
    </nav>
    <nav class="flex flex-wrap gap-2" aria-label="Frontend pages">
      <app-repository-pages slug="qits" repo="qits-landing-app" archetype="APP" />
    </nav>
  `,
})
class Pages {}

describe('RepositoryPages (screenshots)', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'projects/:slug/components/:repo/ui-builder', children: [] }]),
      ],
    });
  });

  async function shown() {
    const fixture = TestBed.createComponent(Pages);
    fixture.detectChanges();
    await fixture.whenStable();
    return page.elementLocator(fixture.nativeElement as HTMLElement);
  }

  it('linked', async () => {
    const locator = await shown();
    const service = locator.getByRole('navigation', { name: 'Service pages' });
    await expect.element(service.getByRole('link', { name: 'Contracts →' })).toBeVisible();
    await expect.element(service.getByRole('link', { name: 'Entities →' })).toBeVisible();
    expect(service.getByRole('link', { name: 'UI builder →' }).query()).toBeNull();
    const frontend = locator.getByRole('navigation', { name: 'Frontend pages' });
    await expect.element(frontend.getByRole('link', { name: 'UI builder →' })).toBeVisible();
    expect(frontend.getByRole('link', { name: 'Contracts →' }).query()).toBeNull();
    expect(locator.getByRole('link', { name: 'Docs →' }).elements()).toHaveLength(2);
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('linked', { kind: 'DATA' });
  });

  it('open-repository-pages uiBuilder: a frontend’s UI builder link opens its UI builder', async () => {
    const locator = await shown();
    await userEvent.click(locator.getByRole('link', { name: 'UI builder →' }));
    await settle();
    expect(TestBed.inject(Router).url).toBe(
      '/projects/qits/components/qits-landing-app/ui-builder',
    );
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-repository-pages:uiBuilder',
    ]);
  });
});
