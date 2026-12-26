import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { provideQitsMermaid } from '$ui/components/mermaid-diagram/provide-mermaid';
import { commands, page, userEvent } from 'vitest/browser';
import {
  goldenMaster,
  goldenMasterText,
} from '../../../../../../../../testing/browser/golden-master';
import { leftFor } from '../../../../../../../../testing/browser/contracts-bundles';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../../testing/browser/shell-menus';
import { provideTestPlatformOrigins } from '../../../../../../../../testing/platform-origins';
import { trailText } from '../../../../../../../../testing/browser/trail';

/** qits-artifacts' origin, for the Storybook frame's address (configuration, not data). */
const REGISTRY = 'https://registry.qits.example.test';
/** The idp's, as `provideAppRoute()` gives it, which this spec's origins replace. */
const IDP = 'https://idp.qits.example.test';

const MARKDOWN = 'a published markdown docs bundle';
const APIDOCS = 'a published apidocs bundle';
const CHANGELOG = 'a repository with published changelogs';
const EVERY_KIND = 'a docs catalog of every kind';
const STORYBOOK = 'a published docs site';
const HANDOFFS = 'a docs catalog naming contract repositories';
/** The githost's project with `qits-ci-service`, `@contracts/qits-ci`'s publisher. */
const WRAPPER = 'a project with a wrapper repository, asked for by its slug';
/** The githost's project with `contract-frontend`, `@routes/contract-frontend`'s publisher. */
const FRONTEND = 'a project with a frontend repository, asked for by its slug';

const DOCS_STORE = '/artifacts/docs/docs';

/** The repository the reader is opened under (qits-2486): its address's, not read. */
const REPO = 'qits-ci-service';

/** A site as this app's links name it: one segment, its `/` escaped, `@` literal. */
const segment = (site: string) => encodeURIComponent(site).replace(/%40/g, '@');

/**
 * Screenshots of the docs reader (qits-2337) inside the shell (`openRoute`), at the recorded
 * project's slug, each body against qits-artifacts' recordings:
 *
 * - `userflows`: "a published markdown docs bundle" (`@userflows/contract-userflows`, two versions
 *   on `main` and `feature/other`), its newest of `main` read in place; its file list's four pages,
 *   the one the state records (`alpha/first-story/user-story.md`, with a mermaid fence and a
 *   relative screenshot) answered with its text, the other three refused (an error answer is only
 *   a status), each saying it could not be read in its place; `category` at `?category=alpha`.
 * - `changelog`: "a repository with published changelogs" (`@changelog/contract-repository`).
 * - `apidocs`: "a published apidocs bundle", its `openapi.yml` drawn by swagger-ui.
 * - `contracts`: `@contracts/qits-ci` in "a docs catalog of every kind", whose newest version
 *   `qits-ci-service` published, one of the githost's "a project with a wrapper repository"
 *   repositories; and `routes`: `@routes/contract-frontend` in "a docs catalog naming contract
 *   repositories", handed to `contract-frontend` of the githost's "a project with a frontend
 *   repository" (qits-3753; the providers' ids are unrelated: the repositories are answered under
 *   the open project's id).
 * - `storybook`: "a published docs site" (`contract-docs-site`, no scope, one version holding
 *   `index.html`), its `index.html` framed from the docs pages (qits-4628), in a block of its own
 *   that gives the store an origin. The frame gets a fixed stand-in document once its address is
 *   checked, as the IdP admin pages' do.
 * - `unknown` (the versions refused with 404), `unknown-version` (the version refused with 404),
 *   `loading` and `error`.
 *
 * Its exits are followed once each: “← Docs” (`leave-docs-site` `docs`), a Branch pick
 * (`pick-docs-version` `version`), an unknown version's newest (`leave-docs-site` `newest`), the
 * hand-offs (`open-docs-handoff` `contracts`, `builder`).
 */
describe('DocsReaderPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideAppRoute(),
        provideTestPlatformOrigins({}, { idp: IDP }),
        // The stories' diagrams drawn, as `app.config.ts` provides it (configuration, not data).
        provideQitsMermaid(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /**
   * Skips the test while the installed golden masters lack a state it shows (qits-2337: the
   * states qits-artifacts records for the reader land with the `@qits/artifacts-golden-masters`
   * bump; the browser side cannot read the package, so it asks the guarded command).
   */
  async function recordedOrSkip(
    skip: (note?: string) => void,
    pairs: readonly (readonly [string, string])[],
  ): Promise<void> {
    for (const [state, operationId] of pairs) {
      try {
        await goldenMaster(state, operationId, 'qits-artifacts');
      } catch {
        skip(`'${state}' / ${operationId} is not in the installed golden masters yet`);
      }
    }
  }

  /** The reader of `site` (and `version`) at `query`, its reads still open. */
  async function open(site: string, query = '', version?: string): Promise<OpenedRoute> {
    await page.viewport(1140, 1000);
    const at = version ? `/-/${encodeURIComponent(version)}` : '';
    return openRoute(
      (project) =>
        `/projects/${project.slug}/components/${REPO}/docs/${segment(site)}${at}${query}`,
    );
  }

  /** The recorded site and version of `state`'s `getDocsVersion`. */
  async function bundleOf(state: string) {
    const detail = await goldenMaster(state, 'getDocsVersion', 'qits-artifacts');
    return { site: detail.name as string, version: detail.version as string };
  }

  /** Answers a Markdown bundle's reads: its versions, the version, and each page. */
  async function markdown(opened: OpenedRoute, state: string) {
    const { site, version } = await bundleOf(state);
    http
      .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}`)
      .flush(await goldenMaster(state, 'listDocsVersions', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}/-/${version}`)
      .flush(await goldenMaster(state, 'getDocsVersion', 'qits-artifacts'));
    await opened.settled();
    const text = await goldenMasterText(state, 'getDocsFile', 'qits-artifacts');
    for (const request of http.match((req) =>
      req.url.startsWith(`${DOCS_STORE}/${encodeURIComponent(site)}/-/`),
    )) {
      if (request.request.url.endsWith('/alpha%2Ffirst-story%2Fuser-story.md')) request.flush(text);
      // The pages no recording holds: refused, each says so in its place.
      else request.flush(null, { status: 404, statusText: 'Not Found' });
    }
    await opened.settled();
    return { site, version };
  }

  /** The stories the page shows, by path. */
  const stories = (opened: OpenedRoute) =>
    [...opened.page.querySelectorAll('[data-story]')].map((s) => s.getAttribute('data-story'));

  /** The outcomes the test reached, as their marks name them. */
  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it.for(['userflows', 'shell menus'])(
    'reads a userflows site’s newest of main in place: every story, the legend and a diagram (%s)',
    async (picture, { skip }) => {
      await recordedOrSkip(skip, [[MARKDOWN, 'getDocsVersion']]);
      const opened = await open('@userflows/contract-userflows');
      const { version } = await markdown(opened, MARKDOWN);
      const view = page.elementLocator(opened.page);
      // The page's own title; a story's `# …` is a level-1 heading too, inside the story.
      await expect
        .element(view.getByRole('heading', { level: 1, name: 'contract-userflows', exact: true }))
        .toBeVisible();
      expect(stories(opened)).toEqual([
        'README.md',
        'alpha/first-story/user-story.md',
        'beta/second-story/user-story.md',
        'third-story/user-story.md',
      ]);
      // The legend, the recorded story by its own title.
      const legend = view.getByRole('navigation', { name: 'Stories' });
      await expect.element(legend.getByRole('link', { name: 'First story' })).toBeVisible();
      await expect.element(view.getByText('This page could not be read.').first()).toBeVisible();
      // The Version select shows main's versions, the newest read; the Branch select both branches.
      const versions = view.getByRole('combobox', { name: 'Version' });
      await expect.element(versions).toHaveValue(version);
      await expect.element(view.getByRole('combobox', { name: 'Branch' })).toHaveValue('main');
      // The relative screenshot is the docs store's file beside the story, spelled as the generated
      // client spells it (qits-2409), which `ui-markdown` fetches with the bearer where the app signs
      // in with one (not in this spec: its own address).
      await vi.waitFor(() =>
        expect(opened.page.querySelector('img[alt="screenshot"]')?.getAttribute('src')).toMatch(
          /\/artifacts\/docs\/docs\/%40userflows%2Fcontract-userflows\/-\/[0-9a-f]+\/alpha%2Ffirst-story%2Fscreenshot\.png$/,
        ),
      );
      // mermaid loads lazily on the first diagram, then draws it: slower than the default second.
      await vi.waitFor(
        () => expect(opened.page.querySelector('qits-mermaid-diagram svg')).not.toBeNull(),
        { timeout: 10_000 },
      );
      // The sidebar's Docs entry stays current.
      await expect
        .element(page.getByRole('navigation', { name: 'qits' }).getByRole('link', { name: 'Docs' }))
        .toHaveAttribute('aria-current', 'page');
      if (picture === 'userflows') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('userflows', { kind: 'DATA' });
      } else {
        await shootShellMenus(opened, 'userflows');
      }
    },
  );

  it('keeps one category’s stories at ?category=', async ({ skip }) => {
    await recordedOrSkip(skip, [[MARKDOWN, 'getDocsVersion']]);
    const opened = await open('@userflows/contract-userflows', '?category=alpha');
    await markdown(opened, MARKDOWN);
    expect(stories(opened)).toEqual(['alpha/first-story/user-story.md']);
    const view = page.elementLocator(opened.page);
    await expect
      .element(
        view.getByRole('navigation', { name: 'Categories' }).getByRole('link', { name: 'alpha' }),
      )
      .toHaveAttribute('aria-current', 'true');
    // One story: no legend.
    expect(opened.page.querySelector('nav[aria-label="Stories"]')).toBeNull();
    // The story's diagram, drawn by the lazily loaded mermaid, before the screenshot.
    await vi.waitFor(
      () => expect(opened.page.querySelector('qits-mermaid-diagram svg')).not.toBeNull(),
      { timeout: 10_000 },
    );
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('category', { kind: 'DATA' });
  });

  it('pick-docs-version version: a Branch pick reads that branch’s newest, keeping the category', async ({
    skip,
  }) => {
    await recordedOrSkip(skip, [[MARKDOWN, 'getDocsVersion']]);
    const opened = await open('@userflows/contract-userflows', '?category=alpha');
    await markdown(opened, MARKDOWN);
    const versions = await goldenMaster(MARKDOWN, 'listDocsVersions', 'qits-artifacts');
    const other = versions.versions.find(
      (v: { metadata: Record<string, string> }) => v.metadata['git.branch.name'] !== 'main',
    );
    await userEvent.selectOptions(
      page.elementLocator(opened.page).getByRole('combobox', { name: 'Branch' }),
      other.metadata['git.branch.name'],
    );
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/${REPO}/docs/${segment(versions.name)}/-/${other.version}?category=alpha`,
    );
    expect(reached()).toEqual(['pick-docs-version:version']);
  });

  it('reads a changelog’s one page, with no chips and no legend', async ({ skip }) => {
    await recordedOrSkip(skip, [[CHANGELOG, 'getDocsVersion']]);
    const { site, version } = await bundleOf(CHANGELOG);
    const opened = await open(site);
    http
      .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}`)
      .flush(await goldenMaster(CHANGELOG, 'listDocsVersions', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}/-/${version}`)
      .flush(await goldenMaster(CHANGELOG, 'getDocsVersion', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}/-/${version}/CHANGELOG.md`)
      .flush(await goldenMasterText(CHANGELOG, 'getDocsFile', 'qits-artifacts'));
    await opened.settled();
    expect(stories(opened)).toEqual(['CHANGELOG.md']);
    expect(opened.page.querySelector('nav[aria-label="Stories"]')).toBeNull();
    expect(opened.page.querySelector('nav[aria-label="Categories"]')?.className).toContain(
      'hidden',
    );
    // Not userflows: no Branch select.
    expect(opened.page.querySelector('select[aria-label="Branch"]')).toBeNull();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('changelog', { kind: 'DATA' });
  });

  /** An apidocs site's document, drawn by swagger-ui. */
  async function apidocs(skip: (note?: string) => never) {
    await recordedOrSkip(skip, [[APIDOCS, 'getDocsVersion']]);
    const { site, version } = await bundleOf(APIDOCS);
    const opened = await open(site);
    http
      .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}`)
      .flush(await goldenMaster(APIDOCS, 'listDocsVersions', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}/-/${version}`)
      .flush(await goldenMaster(APIDOCS, 'getDocsVersion', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}/-/${version}/openapi.yml`)
      .flush(await goldenMasterText(APIDOCS, 'getDocsFile', 'qits-artifacts'));
    await opened.settled();
    // swagger-ui loads lazily, then fetches the document from its blob: URL.
    await vi.waitFor(() => expect(opened.page.textContent).toContain('Lists the things'), {
      timeout: 10_000,
    });
    expect(opened.page.querySelector('.try-out__btn')).toBeNull();
    return opened;
  }

  /** The document with an operation open: its parameters and responses. */
  async function apidocsOperation(skip: (note?: string) => never) {
    const opened = await apidocs(skip);
    await page
      .elementLocator(opened.page)
      .getByRole('button', { name: /Lists the things/ })
      .click();
    await commands.parkPointer();
    await vi.waitFor(() => expect(opened.page.textContent).toContain('Responses'));
    await opened.settled();
    return opened;
  }

  it('draws an apidocs site’s OpenAPI document with swagger-ui, without Try it out', async ({
    skip,
  }) => {
    const opened = await apidocs(skip);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('apidocs', { kind: 'DATA' });
  });

  it('opens an operation of an OpenAPI document', async ({ skip }) => {
    const opened = await apidocsOperation(skip);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('apidocs-operation', { kind: 'DATA' });
  });

  it('shows the schema of a response beside its example', async ({ skip }) => {
    const opened = await apidocsOperation(skip);
    await page.elementLocator(opened.page).getByRole('tab', { name: 'Schema' }).first().click();
    // Its models folded open, too.
    const folded = () => opened.page.querySelector('.model-container [aria-expanded="false"]');
    while (folded()) await userEvent.click(folded()!);
    await commands.parkPointer();
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('apidocs-schema', { kind: 'DATA' });
  });

  /**
   * A hand-off's reads: the catalog of `catalog`, the project's repositories of the githost's
   * `repositories`.
   */
  async function handOff(site: string, catalog: string, repositories?: string) {
    const opened = await open(site);
    http
      .expectOne(DOCS_STORE)
      .flush(await goldenMaster(catalog, 'listDocsSites', 'qits-artifacts'));
    if (repositories) {
      http
        .expectOne(`/githost/api/projects/${opened.project.slug}/repositories`)
        .flush(await goldenMaster(repositories, 'listProjectRepositoryRecords', 'qits-githost'));
    }
    await opened.settled();
    return opened;
  }

  it('hands a contracts site to its repository’s Contracts page', async () => {
    const opened = await handOff('@contracts/qits-ci', EVERY_KIND, WRAPPER);
    const view = page.elementLocator(opened.page);
    await expect
      .element(view)
      .toMatchTextContent('Contracts are read on qits-ci-service’s Contracts page.');
    // A hand-off reads no version: no Version to pick.
    expect(opened.page.querySelectorAll('select[aria-label="Version"] option')).toHaveLength(0);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('contracts', { kind: 'DATA' });
  });

  it('open-docs-handoff contracts: the hand-off opens the repository’s Contracts page', async () => {
    const opened = await handOff('@contracts/qits-ci', EVERY_KIND, WRAPPER);
    await page
      .elementLocator(opened.page)
      .getByRole('link', { name: 'Open the Contracts page' })
      .click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/qits-ci-service/contracts`,
    );
    expect(reached()).toEqual(['open-docs-handoff:contracts']);
  });

  it('says a site whose publisher is not the project’s names no repository of it', async () => {
    const opened = await handOff('@routes/qits-landing', EVERY_KIND, WRAPPER);
    await expect
      .element(page.elementLocator(opened.page))
      .toMatchTextContent('@routes/qits-landing names no repository of this project.');
  });

  it('hands a routes site to its repository’s UI builder', async ({ skip }) => {
    await recordedOrSkip(skip, [[HANDOFFS, 'listDocsSites']]);
    const opened = await handOff('@routes/contract-frontend', HANDOFFS, FRONTEND);
    await expect
      .element(page.elementLocator(opened.page))
      .toMatchTextContent('Routes are explored in contract-frontend’s UI builder.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('routes', { kind: 'DATA' });
  });

  it('open-docs-handoff builder: the hand-off opens the repository’s UI builder', async ({
    skip,
  }) => {
    await recordedOrSkip(skip, [[HANDOFFS, 'listDocsSites']]);
    const opened = await handOff('@routes/contract-frontend', HANDOFFS, FRONTEND);
    await page
      .elementLocator(opened.page)
      .getByRole('link', { name: 'Open in the UI builder' })
      .click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/contract-frontend/ui-builder`,
    );
    expect(reached()).toEqual(['open-docs-handoff:builder']);
  });

  it('says there is no such site, with a link back to Docs', async () => {
    const opened = await open('@userflows/no-such-site');
    http
      .expectOne(`${DOCS_STORE}/%40userflows%2Fno-such-site`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('No docs site @userflows/no-such-site.');
    await expect.element(view.getByRole('link', { name: 'Back to Docs' })).toBeVisible();
    expect(opened.page.querySelector('[role="alert"]')?.closest('.hidden')).not.toBeNull();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('unknown', { kind: 'NO_DATA' });
  });

  it('leave-docs-site docs: “← Docs” goes back to the repository’s Docs page', async () => {
    const opened = await open('@userflows/no-such-site');
    http
      .expectOne(`${DOCS_STORE}/%40userflows%2Fno-such-site`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
    await page.elementLocator(opened.page).getByRole('link', { name: '← Docs' }).click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/${REPO}/docs`,
    );
    expect(reached()).toEqual(['leave-docs-site:docs']);
  });

  it('says the site has no such version, linking its newest (leave-docs-site newest)', async ({
    skip,
  }) => {
    await recordedOrSkip(skip, [[MARKDOWN, 'listDocsVersions']]);
    const site = '@userflows/contract-userflows';
    const opened = await open(site, '', 'no-such-version');
    // Both reads start at once: the URL names the version.
    http
      .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}`)
      .flush(await goldenMaster(MARKDOWN, 'listDocsVersions', 'qits-artifacts'));
    http
      .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}/-/no-such-version`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent(`${site} has no version no-such-version.`);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('unknown-version', { kind: 'NO_DATA' });
    await shootShellMenus(opened, 'unknown-version', 'NO_DATA');
    await view.getByRole('link', { name: 'Read the newest' }).click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/${REPO}/docs/${segment(site)}`,
    );
    expect(reached()).toEqual(['leave-docs-site:newest']);
  });

  it.each(['loading', 'error'])(
    'marks the page as loading, then says it failed, with Retry (%s)',
    async (picture) => {
      const site = '@userflows/contract-userflows';
      const opened = await open(site);
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' })).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      http
        .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}`)
        .flush(null, { status: 500, statusText: 'Server Error' });
      await opened.settled();
      await expect
        .element(view.getByRole('alert'))
        .toMatchTextContent('This site’s versions could not be read.');
      if (picture === 'error') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('error', { kind: 'ERROR' });
      }
      await view.getByRole('button', { name: 'Retry' }).click();
      await opened.settled();
      http
        .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}`)
        .flush(null, { status: 404, statusText: 'Not Found' });
      await opened.settled();
      await expect.element(view).toMatchTextContent(`No docs site ${site}.`);
    },
  );

  it('names the repository’s layer in the trail, not the page: Qits › <project> › <repo> (qits-2570)', async ({
    skip,
  }) => {
    await recordedOrSkip(skip, [[CHANGELOG, 'listDocsVersions']]);
    const { site } = await bundleOf(CHANGELOG);
    const opened = await open(site);
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect.poll(trailText).toBe(`Qits›${opened.project.name}›${REPO}`);
    await expect.element(breadcrumb).not.toMatchTextContent('Docs');
    // The last crumb names the layer, not this page within it; the sidebar's highlight shows that.
    await expect
      .element(breadcrumb.getByText(REPO, { exact: true }).last())
      .toHaveAttribute('aria-current', 'location');
    await expect
      .element(
        page
          .getByRole('navigation', { name: 'qits' })
          .getByRole('link', { name: 'Docs', exact: true }),
      )
      .toHaveAttribute('aria-current', 'page');
    // The site's read, left unanswered above: answered so nothing stays open.
    http
      .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
  });
});

describe('DocsReaderPage, a Storybook site (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideAppRoute(),
        provideTestPlatformOrigins({}, { idp: IDP, artifacts: REGISTRY }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  it('frames a Storybook site’s index.html from the docs pages, with its versions', async () => {
    await page.viewport(1140, 1000);
    const detail = await goldenMaster(STORYBOOK, 'getDocsVersion', 'qits-artifacts');
    const site = detail.name as string;
    const version = detail.version as string;
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/components/${REPO}/docs/${segment(site)}`,
    );
    http
      .expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}`)
      .flush(await goldenMaster(STORYBOOK, 'listDocsVersions', 'qits-artifacts'));
    await opened.settled();
    http.expectOne(`${DOCS_STORE}/${encodeURIComponent(site)}/-/${version}`).flush(detail);
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('combobox', { name: 'Version' })).toHaveValue(version);
    // Not userflows: no Branch select. Not a hand-off: no catalog read.
    expect(opened.page.querySelector('select[aria-label="Branch"]')).toBeNull();
    const frame = opened.page.querySelector<HTMLIFrameElement>('[data-storybook] iframe');
    // From the registry's docs pages (qits-4628), with the site's `/` kept.
    expect(frame?.getAttribute('src')).toBe(
      `${REGISTRY}/docs/${site.split('/').map(encodeURIComponent).join('/').replace(/%40/g, '@')}/-/${encodeURIComponent(version)}/index.html`,
    );
    expect(frame?.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');
    // The store's document is not this test's: a fixed stand-in, the same pixels on every machine.
    const loaded = new Promise((resolve) =>
      frame!.addEventListener('load', resolve, { once: true }),
    );
    frame!.setAttribute(
      'srcdoc',
      `<p style="font: 14px sans-serif; margin: 24px">The ${site} Storybook</p>`,
    );
    await loaded;
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('storybook', { kind: 'DATA' });
  });
});
