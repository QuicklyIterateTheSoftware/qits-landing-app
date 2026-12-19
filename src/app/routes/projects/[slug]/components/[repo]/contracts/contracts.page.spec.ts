import type { HttpTestingController } from '@angular/common/http/testing';
import { client as artifactsClient } from '../../../../../../api/artifacts/client.gen';
import { provideHeyApiClient } from '../../../../../../api/artifacts/client/client.gen';
import type { GoldenIndex } from '$core/ui-builder/golden-masters';
import {
  artifactsGoldenMasters,
  projectsGoldenIndex,
} from '../../../../../../../testing/golden-masters';
import {
  annotateLoadingPage,
  configureContractsPage,
  openContractsPage,
  REPO,
  SITE,
  SLUG,
  text,
  VERSION,
  versionsAt,
} from '../../../../../../../testing/contracts-pages';
import { ContractsPage } from './contracts.page';

/**
 * The contracts list against qits-projects' own published index (its golden-masters package, the
 * file `@contracts/qits-projects` carries), which no qits-artifacts recording holds, so the
 * browser spec cannot show it.
 */
const INDEX = projectsGoldenIndex<GoldenIndex>();

describe('ContractsPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    http = configureContractsPage(
      'projects/:slug/components/:repo/contracts',
      ContractsPage,
      provideHeyApiClient(artifactsClient),
    );
  });

  afterEach(() => http.verify());

  const url = (repo = REPO) => `/projects/${SLUG}/components/${repo}/contracts`;

  it('lists every state with its operations, links each, and filters by name', async () => {
    const { element, answer, update } = await openContractsPage(http, url());
    await answer('golden-masters/index.json', INDEX);
    // A version without contracts.json counts no excluded call (qits-3877).
    await answer('contracts.json', null, undefined, 404);
    expect(element.querySelector('.excluded-count')).toBeNull();

    expect(text(element.querySelector('.site'))).toBe(`${SITE} ${VERSION}`);
    expect(element.querySelector('a.docs')).toBeNull();
    const rows = element.querySelectorAll('tr.state');
    expect(rows).toHaveLength(INDEX.states!.length);
    const exists = [...rows].find((r) => text(r.querySelector('a')) === 'a project exists')!;
    const recorded = INDEX.states!.find((s) => s.slug === 'a-project-exists')!;
    expect(text(exists.children[1])).toBe(String(recorded.operations.length));
    expect(text(exists.children[2])).toContain('deleteProject');
    expect(exists.querySelector('a')?.getAttribute('href')).toBe(
      `/projects/${SLUG}/components/${REPO}/contracts/a-project-exists`,
    );

    const filter = element.querySelector<HTMLInputElement>('input[type="search"]')!;
    filter.value = 'A PROJECT EXISTS';
    filter.dispatchEvent(new Event('input'));
    await update();
    const shown = [...element.querySelectorAll('tr.state')].map((r) => text(r.querySelector('a')));
    expect(shown).toContain('a project exists');
    expect(shown.every((name) => name.includes('a project exists'))).toBe(true);
    expect(text(element.querySelector('.count'))).toBe(
      `${shown.length} of ${INDEX.states!.length} states`,
    );

    filter.value = 'no state is named like this';
    filter.dispatchEvent(new Event('input'));
    await update();
    expect(text(element)).toContain('No state matches the filter.');
  });

  it('counts the excluded calls on the Excluded calls tab (qits-3877)', async () => {
    const { element, answer } = await openContractsPage(http, url(), versionsAt('2100.1.2'));
    await answer('golden-masters/index.json', INDEX, '2100.1.2');
    await answer(
      'contracts.json',
      artifactsGoldenMasters.body('a contracts site with excluded calls', 'getDocsFile'),
      '2100.1.2',
    );
    const tab = [...element.querySelectorAll('a.section')].find((a) =>
      text(a).startsWith('Excluded calls'),
    );
    expect(text(tab?.querySelector('.excluded-count'))).toBe('6');
    expect(tab?.getAttribute('href')).toBe(
      `/projects/${SLUG}/components/${REPO}/contracts/excluded`,
    );
    expect(element.querySelectorAll('tr.state')).toHaveLength(INDEX.states!.length);
  });

  it('says a version without golden masters records no states, not an error (qits-3877)', async () => {
    const { element, answer } = await openContractsPage(http, url(), versionsAt('2100.1.3'));
    await answer('golden-masters/index.json', null, '2100.1.3', 404);
    await answer(
      'contracts.json',
      artifactsGoldenMasters.body('a consumer-only contracts site', 'getDocsFile'),
      '2100.1.3',
    );
    expect(text(element.querySelector('.no-index'))).toBe(
      `${SITE} 2100.1.3 publishes no golden masters: ${REPO} records no provider states.`,
    );
    expect(element.querySelector('.index-error')).toBeNull();
    expect(text(element.querySelector('.excluded-count'))).toBe('2');
  });

  it('says so when no contracts bundle names the repository', async () => {
    const { element } = await openContractsPage(http, url('contract-frontend'));
    expect(text(element.querySelector('.none'))).toBe(
      'No contracts bundle is published for contract-frontend.',
    );
  });

  it('says so when the index cannot be read', async () => {
    const { element, answer } = await openContractsPage(http, url(), versionsAt('2100.1.1'));
    await answer('golden-masters/index.json', null, '2100.1.1', 500);
    await answer('contracts.json', null, '2100.1.1', 404);
    expect(text(element.querySelector('.index-error'))).toBe(
      `Could not read the golden masters of ${SITE} 2100.1.1.`,
    );
  });

  it('says which sites could not be read when none names the repository', async () => {
    const { element } = await openContractsPage(http, url('contract-frontend'), 'error');
    expect(text(element.querySelector('.unreadable'))).toBe(
      `Could not read ${SITE}, so whether contract-frontend publishes a contracts bundle is not known.`,
    );
  });

  // The server render (qits-2504).
  it('serializes for hydration while the bundle is still loading', async () => {
    await expect(annotateLoadingPage(http, url())).resolves.toBeUndefined();
  });
});
