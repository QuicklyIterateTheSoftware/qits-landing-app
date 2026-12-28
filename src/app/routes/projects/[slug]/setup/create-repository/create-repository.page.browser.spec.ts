import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../testing/browser/shell-menus';

const COMPONENTS = 'a project with a wrapper repository, asked for by its slug';
/** qits-githost records a creation in this state only (its request goes by the project's slug). */
const CREATED = 'a project with a wrapper repository';

/**
 * Screenshots of the new repository form (qits-3054) inside the shell, for the recorded project
 * ("a project exists"). Add it to the project sends the form (a blank SERVICE `contract-service` in
 * component `contract`) to the githost (qits-3841) and is answered with qits-githost's recorded
 * create in "a project with a wrapper repository"; the page then opens the Components page,
 * answered with the same state's rows (qits-3387), its tiles' facts (qits-3653: lines, artifacts,
 * deployments, swarm services, releases) answered 404, as this spec shows the form, not the tiles.
 * A refusal is a 409 and the service's `detail`.
 */
describe('CreateRepositoryPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    try {
      http.verify();
    } finally {
      await page.viewport(800, 600);
    }
  });

  async function open(): Promise<OpenedRoute> {
    await page.viewport(1140, 900);
    return openRoute((project) => `/projects/${project.slug}/setup/create-repository`);
  }

  /** Answers the Components page's facts reads (qits-3653) with 404, until none is left open. */
  async function withoutFacts(opened: OpenedRoute) {
    for (let round = 0; round < 5; round++) {
      const pending = http.match(() => true).filter((request) => !request.cancelled);
      if (!pending.length) return;
      for (const request of pending) request.flush(null, { status: 404, statusText: 'Not Found' });
      await opened.settled();
    }
  }

  /** Fills the form as the recording's request: a blank service with a component. */
  async function fill(opened: OpenedRoute) {
    const view = page.elementLocator(opened.page);
    await userEvent.selectOptions(view.getByRole('combobox', { name: 'Type' }), 'SERVICE');
    await userEvent.fill(view.getByRole('textbox', { name: 'Name' }), 'contract-service');
    await userEvent.fill(view.getByRole('textbox', { name: 'Component' }), 'contract');
    await opened.settled();
  }

  it.each(['filled', 'shell menus'])(
    'offers both ways to add a repository, and previews where it is mounted (%s)',
    async (picture) => {
      const opened = await open();
      await fill(opened);
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { level: 1 }))
        .toHaveTextContent('New repository');
      await expect.element(view).toMatchTextContent('components/contract/contract-service');
      await expect
        .element(view.getByRole('button', { name: 'Add it to the project' }))
        .toBeEnabled();
      if (picture === 'filled') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('filled', { kind: 'NO_DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'filled');
      }
    },
  );

  it('attaches an existing repository', async () => {
    const opened = await open();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Attach an existing one' }).click();
    await commands.parkPointer();
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('attach', { kind: 'NO_DATA' });
  });

  it('create-repository created: adds the repository and opens the Components page', async () => {
    const opened = await open();
    await fill(opened);
    await page
      .elementLocator(opened.page)
      .getByRole('button', { name: 'Add it to the project' })
      .click();
    await opened.idle();
    const post = http.expectOne(
      (r) =>
        r.method === 'POST' &&
        r.url === `/githost/api/projects/${opened.project.slug}/repositories`,
    );
    expect(post.request.body).toEqual({
      archetype: 'SERVICE',
      name: 'contract-service',
      component: 'contract',
    });
    post.flush(await goldenMaster(CREATED, 'createProjectRepository', 'qits-githost'));
    await opened.idle();
    http
      .expectOne(`/githost/api/projects/${opened.project.slug}/repositories`)
      .flush(await goldenMaster(COMPONENTS, 'listProjectRepositoryRecords', 'qits-githost'));
    await opened.settled();
    await withoutFacts(opened);
    expect(TestBed.inject(Router).url).toBe(`/projects/${opened.project.slug}/components`);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'create-repository:created',
    ]);
  });

  it('create-repository refused: keeps the form and shows the service’s reason', async () => {
    const opened = await open();
    await fill(opened);
    await page
      .elementLocator(opened.page)
      .getByRole('button', { name: 'Add it to the project' })
      .click();
    await opened.idle();
    http
      .expectOne((r) => r.method === 'POST')
      .flush(
        {
          error: 'name-taken',
          detail: 'contract-service is already a repository of this project',
        },
        { status: 409, statusText: 'Conflict' },
      );
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect
      .element(view.getByRole('alert'))
      .toMatchTextContent('contract-service is already a repository of this project');
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'create-repository:refused',
    ]);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('refused', { kind: 'ERROR' });
  });

  it('cancel-repository-create back: Cancel goes back to Setup', async () => {
    const opened = await open();
    await page.elementLocator(opened.page).getByRole('button', { name: 'Cancel' }).click();
    await opened.idle();
    for (const request of http.match(() => true).filter((r) => !r.cancelled)) {
      request.flush(await goldenMaster('a project exists', 'getProject'));
    }
    await opened.settled();
    // Setup then reads the project's repositories, for the ones its wrapper does not name.
    http
      .expectOne(`/githost/api/projects/${opened.project.slug}/repositories`)
      .flush(await goldenMaster(COMPONENTS, 'listProjectRepositoryRecords', 'qits-githost'));
    // And where the project is copied to (qits-5776).
    http
      .expectOne(`/githost/api/projects/${opened.project.slug}/backup-address`)
      .flush(
        await goldenMaster(
          'a project whose wrapper can get a copy',
          'getProjectBackupAddress',
          'qits-githost',
        ),
      );
    await opened.settled();
    expect(TestBed.inject(Router).url).toBe(`/projects/${opened.project.slug}/setup`);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'cancel-repository-create:back',
    ]);
  });
});
