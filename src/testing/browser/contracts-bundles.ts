/**
 * The contracts and entity pages' browser specs (qits-1994), with the links they lead on by (epic
 * qits-2000): qits-artifacts' recordings of qits-2041's contracts bundles, read as the pages read
 * them (`ContractsCatalog`'s catalog, then each site's files through `ContractsBundles`).
 *
 * - `a published contracts bundle with a golden-master index` (`INDEX`): a catalog listing
 *   `@contracts/qits-githost` and `@contracts/qits-projects`, githost's versions (2100.1.0, naming
 *   qits-githost-service) and its `golden-masters/index.json`: `a git project exists`, and `a git
 *   project with a repository` (`getGitRepository`), which depends on it and on qits-projects' `a
 *   project exists`.
 * - `a published contracts bundle a dependency points into` (`DEPENDENCY`): `@contracts/qits-projects`'s
 *   index, listing `a project exists`.
 * - `a published contracts bundle with a projection entity` (`PROJECTION`): githost's `entities.json`,
 *   GitProject (a projection of `qits-projects:Project`) and GitRepository (domain, handed out by
 *   `getGitRepository`).
 * - qits-projects' versions and `entities.json` are `a published contracts bundle with an entity
 *   map`'s (`ENTITY_MAP`), the same site and version, naming qits-projects-service.
 *
 * The excluded outbound calls (qits-3877), from qits-artifacts-goservice's recordings:
 *
 * - `a contracts site with excluded calls` (`EXCLUDED`): a catalog listing `@contracts/qits-events`
 *   and `@contracts/qits-stt`, qits-events' versions (2100.1.0, naming qits-events-goservice) and its
 *   `contracts.json`, whose `excluded` block counts 4 call sites and two provider operations the
 *   mirror leaves out (one of them every operation of qits-observability-service).
 * - `a contracts site with an excluded-calls report` (`EXCLUDED_REPORT`): its `excluded-calls.json`,
 *   the Go guard's four entries, one stale.
 * - `a contracts site with excluded calls and a golden-master index` (`EXCLUDED_INDEX`): its index.
 * - `a consumer-only contracts site` (`CONSUMER_ONLY`): qits-stt's versions (naming
 *   qits-stt-service) and its `contracts.json` (2 call sites, no mirror rows); its index is a 404.
 * - `a consumer-only contracts site with an excluded-calls report` (`CONSUMER_REPORT`): the Java
 *   guard's report.
 */
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { OpenedRoute } from './app-route';
import { goldenMaster } from './golden-master';

export const INDEX = 'a published contracts bundle with a golden-master index';
export const DEPENDENCY = 'a published contracts bundle a dependency points into';
export const PROJECTION = 'a published contracts bundle with a projection entity';
/** `@contracts/qits-projects` with its `entities.json` (qits-1950). */
export const ENTITY_MAP = 'a published contracts bundle with an entity map';

export const EXCLUDED = 'a contracts site with excluded calls';
export const EXCLUDED_REPORT = 'a contracts site with an excluded-calls report';
export const EXCLUDED_INDEX = 'a contracts site with excluded calls and a golden-master index';
export const CONSUMER_ONLY = 'a consumer-only contracts site';
export const CONSUMER_REPORT = 'a consumer-only contracts site with an excluded-calls report';

/** The repository `EXCLUDED`'s qits-events site names. */
export const EVENTS = 'qits-events-goservice';
/** The repository `CONSUMER_ONLY`'s qits-stt site names. */
export const STT = 'qits-stt-service';

/** The repository `INDEX`'s githost site names. */
export const GITHOST = 'qits-githost-service';

/**
 * Answers the catalog with `INDEX`'s two contracts sites, githost's versions from `INDEX` and
 * qits-projects' from the entity map's recording.
 */
export async function answerTwoSiteCatalog(opened: OpenedRoute): Promise<void> {
  const http = TestBed.inject(HttpTestingController);
  http
    .expectOne('/artifacts/docs/docs')
    .flush(await goldenMaster(INDEX, 'listDocsSites', 'qits-artifacts'));
  await opened.settled();
  http
    .expectOne((req) => req.url.endsWith('/artifacts/docs/docs/%40contracts%2Fqits-githost'))
    .flush(await goldenMaster(INDEX, 'listDocsVersions', 'qits-artifacts'));
  http
    .expectOne((req) => req.url.endsWith('/artifacts/docs/docs/%40contracts%2Fqits-projects'))
    .flush(await goldenMaster(ENTITY_MAP, 'listDocsVersions', 'qits-artifacts'));
  await opened.settled();
}

/**
 * Answers the catalog with `EXCLUDED`'s two contracts sites, qits-events' versions from `EXCLUDED`
 * and qits-stt's from `CONSUMER_ONLY` (qits-3877).
 */
export async function answerExcludedCatalog(opened: OpenedRoute): Promise<void> {
  const http = TestBed.inject(HttpTestingController);
  http
    .expectOne('/artifacts/docs/docs')
    .flush(await goldenMaster(EXCLUDED, 'listDocsSites', 'qits-artifacts'));
  await opened.settled();
  http
    .expectOne((req) => req.url.endsWith('/artifacts/docs/docs/%40contracts%2Fqits-events'))
    .flush(await goldenMaster(EXCLUDED, 'listDocsVersions', 'qits-artifacts'));
  http
    .expectOne((req) => req.url.endsWith('/artifacts/docs/docs/%40contracts%2Fqits-stt'))
    .flush(await goldenMaster(CONSUMER_ONLY, 'listDocsVersions', 'qits-artifacts'));
  await opened.settled();
}

/**
 * Answers the read of `file` of `site`'s bundle (as `answerFile`) with a 404: the version publishes
 * no such file (qits-3877: a consumer-only bundle's index, a release from before `contracts.json`).
 */
export async function answerMissing(
  opened: OpenedRoute,
  site: string,
  file: string,
): Promise<void> {
  TestBed.inject(HttpTestingController)
    .expectOne(
      (req) =>
        req.url.includes(`/${encodeURIComponent(`@contracts/${site}`)}/-/`) &&
        req.url.endsWith(`/${encodeURIComponent(file)}`),
    )
    .flush(null, { status: 404, statusText: 'Not Found' });
  await opened.settled();
}

/**
 * Answers the read of `file` of `site`'s bundle (`@contracts/<site>/-/<version>/<file>`), the site
 * and the file each one encoded segment, as the generated client sends them.
 */
export async function answerFile(
  opened: OpenedRoute,
  site: string,
  file: string,
  state: string,
): Promise<void> {
  TestBed.inject(HttpTestingController)
    .expectOne(
      (req) =>
        req.url.includes(`/${encodeURIComponent(`@contracts/${site}`)}/-/`) &&
        req.url.endsWith(`/${encodeURIComponent(file)}`),
    )
    .flush(await goldenMaster(state, 'getDocsFile', 'qits-artifacts'));
  await opened.settled();
}

/**
 * Lets the navigation an exit started finish, and answers every read the page it left for makes
 * (and every read still open) with a 404 (an error answer is only a status): that page is its own
 * spec's (`idle()`, not `settled()`, qits-2056). Answers in rounds, until a round leaves nothing
 * open.
 */
export async function leftFor(opened: OpenedRoute): Promise<void> {
  const http = TestBed.inject(HttpTestingController);
  for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
    await opened.idle();
    const open = http.match(() => true).filter((request) => !request.cancelled);
    for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
    quiet = open.length ? 0 : quiet + 1;
  }
}

/** Answers every read still open with a 404: reads no recording holds (a recorded response). */
export function refuseOpen(): void {
  const http = TestBed.inject(HttpTestingController);
  for (const request of http.match(() => true).filter((r) => !r.cancelled)) {
    request.flush(null, { status: 404, statusText: 'Not Found' });
  }
}
