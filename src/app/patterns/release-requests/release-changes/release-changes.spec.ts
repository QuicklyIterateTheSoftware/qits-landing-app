import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { client as artifactsClient } from '../../../api/artifacts/client.gen';
import { client as githostClient } from '../../../api/githost/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { goldenMaster } from '../../../../testing/golden-masters';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { provideWorkReferences } from '$core/work/work-briefs';
import { ReleaseChangesView } from './release-changes';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const STATE = 'a release request awaiting approval';
const request: ReleaseRequest = goldenMaster(STATE, 'getReleaseRequest').request;
const CHANGES = `/release/api/repositories/${request.repoId}/release-requests/${request.id}/changes`;
const DEPENDENCIES = `/release/api/repositories/${request.repoId}/release-requests/${request.id}/dependency-changes`;

/**
 * What the fold's dependency bumps moved (qits-2913): qits-projects' recording of a fold carrying a
 * bump, at the same request and repository ids as {@link STATE}'s. It moves the external Quarkus BOM
 * in the root `pom.xml` and `contract-javalib` in `service/pom.xml`.
 */
const BUMP = 'a release request whose fold carries a dependency bump';

/** The recorded fold, its README (MODIFIED) renamed to the root `pom.xml` the bump moves. */
function foldWithPom() {
  const changes = goldenMaster(STATE, 'listReleaseRequestChanges');
  changes.files[0].path = 'pom.xml';
  return changes;
}

/** The recorded fold, its README (MODIFIED) renamed to an image. */
function foldWithImage() {
  const changes = goldenMaster(STATE, 'listReleaseRequestChanges');
  changes.files[0].path = 'docs/shot.png';
  return changes;
}

/** The recorded pin move, its README (MODIFIED) renamed to an image inside the sibling. */
function pinWithImage() {
  const moved = goldenMaster(STATE, 'getReleaseRequestSubmoduleChanges');
  moved.files[0].path = 'docs/logo.png';
  return moved;
}

const png = (name: string) => new Blob([name], { type: 'image/png' });

/** A baseline's reference (qits-3013) to `bytes` stored under `digest`, as git holds it. */
const reference = (digest: string, bytes: Blob) =>
  new Blob([`sha256:${digest} ${bytes.size}\n`], { type: 'text/plain' });

/** The baseline the specs change: its image's path and its reference's path. */
const BASELINE = 'src/app/x/__screenshots__/x.browser.spec.ts/a-light-chromium-linux.png';
const BASELINE_REF = `.baselines/${BASELINE}.ref`;

/**
 * The recorded fold, its README (MODIFIED) renamed to a baseline reference (qits-3013), changed as
 * `changeType` says (an added one has no old blob, a deleted one no new one).
 */
function foldWithBaseline(changeType = 'MODIFIED', path = BASELINE_REF) {
  const changes = goldenMaster(STATE, 'listReleaseRequestChanges');
  changes.files[0] = {
    ...changes.files[0],
    path,
    changeType,
    ...(changeType === 'ADDED' ? { oldSha: null } : {}),
    ...(changeType === 'DELETED' ? { newSha: null } : {}),
  };
  return changes;
}

const BEFORE_DIGEST = 'a'.repeat(64);
const AFTER_DIGEST = 'b'.repeat(64);

describe('ReleaseChangesView', () => {
  let http: HttpTestingController;
  const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };

  beforeEach(() => {
    // jsdom has no object URLs.
    let made = 0;
    URL.createObjectURL = () => `blob:${++made}`;
    URL.revokeObjectURL = () => undefined;
  });

  afterEach(() => {
    // The tab reads the fold's dependency changes beside its files; a spec about something else
    // leaves that read to an error answer, which shows nothing.
    for (const read of http.match(DEPENDENCIES)) {
      read.flush(null, { status: 500, statusText: 'Server Error' });
    }
    http.verify();
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
  });

  async function render(path: string, slug = '') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ path })) } },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(githostClient),
        provideHeyApiClient(artifactsClient),
        provideWorkReferences(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ReleaseChangesView);
    fixture.componentRef.setInput('request', request);
    fixture.componentRef.setInput('slug', slug);
    fixture.detectChanges();
    await settle();
    const step = async () => {
      fixture.detectChanges();
      await settle();
      fixture.detectChanges();
    };
    const steps = async (n: number) => {
      for (let i = 0; i < n; i++) await step();
    };
    return { fixture, element: fixture.nativeElement as HTMLElement, step, steps };
  }

  /** The raw reads in flight, as `repoId@rev#path`. */
  const rawReads = () =>
    http
      .match((req) => req.url.includes('/githost/api/repositories/'))
      .map((req) => {
        const url = new URL(req.request.urlWithParams, 'http://githost');
        const repoId = url.pathname.split('/')[4];
        const read = `${repoId}@${url.searchParams.get('rev')}#${url.searchParams.get('path')}`;
        return { read, req };
      });

  it('shows a fold’s image before and after, read at the base release and the fold', async () => {
    const { element, step } = await render('docs/shot.png');
    const changes = foldWithImage();
    http.expectOne(CHANGES).flush(changes);
    await step();

    const reads = rawReads();
    expect(reads.map((r) => r.read)).toEqual([
      `${request.repoId}@${changes.base}#docs/shot.png`,
      `${request.repoId}@${changes.mergedSha}#docs/shot.png`,
    ]);
    http.expectNone(`${CHANGES}/diff?path=docs%2Fshot.png`);
    for (const { req, read } of reads) req.flush(png(read));
    await step();

    expect(element.querySelector('ui-diff-viewer')).toBeNull();
    const panes = [...element.querySelectorAll('ui-image-diff figure')];
    expect(panes.map((pane) => pane.querySelector('figcaption')?.textContent?.trim())).toEqual([
      'Before',
      'After',
    ]);
    expect(panes.every((pane) => pane.querySelector('img'))).toBe(true);
    // A real image in git (older history) is titled by its own path, with no store line.
    expect(heading(element)).toEqual({ title: 'docs/shot.png', hint: undefined });
    expect(blobReads()).toEqual([]);
  });

  it('shows an image inside a submodule pin, read in the sibling at the two pins', async () => {
    const gitlink = 'components/contract/contract-service';
    const { element, step } = await render(`${gitlink}/docs/logo.png`);
    http.expectOne(CHANGES).flush(goldenMaster(STATE, 'listReleaseRequestChanges'));
    await step();
    await step();
    const moved = pinWithImage();
    http.expectOne(`${CHANGES}/submodule?path=${encodeURIComponent(gitlink)}`).flush(moved);
    await step();

    const reads = rawReads();
    expect(reads.map((r) => r.read)).toEqual([
      `${moved.repositoryId}@${moved.oldSha}#docs/logo.png`,
      `${moved.repositoryId}@${moved.newSha}#docs/logo.png`,
    ]);
    http.expectNone((req) => req.url.endsWith('/changes/submodule/diff'));
    reads[0].req.flush(png('old'));
    reads[1].req.flush(null, { status: 404, statusText: 'Not Found' });
    await step();
    await step();

    const panes = [...element.querySelectorAll('ui-image-diff figure')];
    expect(panes[0].querySelector('img')).not.toBeNull();
    expect(panes[1].textContent).toContain('The image is not in the repository at this revision.');
    expect(panes[1].querySelector('img')).toBeNull();
  });

  /** The artifact store's blob reads in flight, by digest. */
  const blobReads = () =>
    http
      .match((req) => req.url.startsWith('/artifacts/api/repositories/ci-baselines/blobs/'))
      .map((req) => ({ digest: req.request.url.split('/').pop() ?? '', req }));

  /** The heading and the line under it, above the images. */
  const heading = (element: HTMLElement) => ({
    title: element.querySelector('section h3')?.textContent?.trim(),
    hint: element.querySelector('section h3 + p')?.textContent?.trim(),
  });

  const captions = (element: HTMLElement) =>
    [...element.querySelectorAll('ui-image-diff figure')].map((pane) =>
      pane.querySelector('figcaption')?.textContent?.trim(),
    );

  it('shows a changed baseline reference as its image, before and after, from the store', async () => {
    const { element, step, steps } = await render(BASELINE_REF);
    const changes = foldWithBaseline();
    http.expectOne(CHANGES).flush(changes);
    await step();

    // The reference itself, at the base release and at the fold, through the raw read.
    const refs = rawReads();
    expect(refs.map((r) => r.read)).toEqual([
      `${request.repoId}@${changes.base}#${BASELINE_REF}`,
      `${request.repoId}@${changes.mergedSha}#${BASELINE_REF}`,
    ]);
    http.expectNone((req) => req.url.endsWith('/changes/diff'));
    const old = png('old baseline');
    const now = png('the new baseline');
    refs[0].req.flush(reference(BEFORE_DIGEST, old));
    refs[1].req.flush(reference(AFTER_DIGEST, now));
    await steps(4);

    // Then each image it names, from ci-baselines by its digest, as a Blob (so it carries the bearer).
    const blobs = blobReads();
    expect(blobs.map((b) => b.digest)).toEqual([BEFORE_DIGEST, AFTER_DIGEST]);
    expect(blobs.every((b) => b.req.request.responseType === 'blob')).toBe(true);
    blobs[0].req.flush(old);
    blobs[1].req.flush(now);
    await step();
    await step();

    expect(element.querySelector('ui-diff-viewer')).toBeNull();
    expect(captions(element)).toEqual(['Before', 'After']);
    const images = [...element.querySelectorAll('ui-image-diff figure img')];
    expect(images).toHaveLength(2);
    expect(heading(element)).toEqual({
      title: BASELINE,
      hint: `Screenshot baseline from the artifact store; git holds its reference, ${BASELINE_REF}.`,
    });
    // The list names the image too; choosing it still rides the reference's path.
    const row = element.querySelector('ui-change-list li button')!;
    expect(row.textContent?.replace(/\s+/g, ' ').trim()).toBe(`M ${BASELINE}`);
    expect(row.getAttribute('aria-current')).toBe('true');
  });

  it('shows an added baseline reference after only, from one read', async () => {
    const { element, step, steps } = await render(BASELINE_REF);
    const changes = foldWithBaseline('ADDED');
    http.expectOne(CHANGES).flush(changes);
    await step();

    const refs = rawReads();
    expect(refs.map((r) => r.read)).toEqual([
      `${request.repoId}@${changes.mergedSha}#${BASELINE_REF}`,
    ]);
    const now = png('a new baseline');
    refs[0].req.flush(reference(AFTER_DIGEST, now));
    await steps(4);
    http.expectOne(`/artifacts/api/repositories/ci-baselines/blobs/${AFTER_DIGEST}`).flush(now);
    await step();
    await step();

    expect(captions(element)).toEqual(['After']);
    expect(element.querySelector('ui-image-diff figure img')).not.toBeNull();
  });

  it('says so when the store does not hold a baseline, instead of a broken image', async () => {
    const { element, step, steps } = await render(BASELINE_REF);
    http.expectOne(CHANGES).flush(foldWithBaseline());
    await step();
    const old = png('old baseline');
    const now = png('the new baseline');
    const refs = rawReads();
    refs[0].req.flush(reference(BEFORE_DIGEST, old));
    refs[1].req.flush(reference(AFTER_DIGEST, now));
    await steps(4);
    const blobs = blobReads();
    blobs[0].req.flush(old);
    blobs[1].req.flush(null, { status: 404, statusText: 'Not Found' });
    await step();
    await step();

    const panes = [...element.querySelectorAll('ui-image-diff figure')];
    expect(captions(element)).toEqual(['Before', 'After']);
    expect(panes[0].querySelector('img')).not.toBeNull();
    expect(panes[1].querySelector('img')).toBeNull();
    expect(panes[1].querySelector('[role="status"]')?.textContent?.trim()).toBe(
      'The baseline image is not in the artifact store.',
    );
  });

  it('keeps the text diff for a reference to no image', async () => {
    const manifest = '.baselines/src/testing/browser/freezes/manifest.json.ref';
    const { element, step } = await render(manifest);
    http.expectOne(CHANGES).flush(foldWithBaseline('MODIFIED', manifest));
    await step();
    await step();
    http
      .expectOne(`${CHANGES}/diff?path=${encodeURIComponent(manifest)}`)
      .flush(goldenMaster(STATE, 'getReleaseRequestChangeDiff'));
    await step();
    expect(rawReads()).toEqual([]);
    expect(blobReads()).toEqual([]);
    expect(element.querySelector('ui-image-diff')).toBeNull();
    expect(element.querySelector('ui-diff-viewer li')).not.toBeNull();
    const row = element.querySelector('ui-change-list li button')!;
    expect(row.textContent?.replace(/\s+/g, ' ').trim()).toBe(`M ${manifest}`);
  });

  it('nests an expanded pin’s files directly after its row, relative to the submodule', async () => {
    const gitlink = 'components/contract/contract-service';
    const { element, step } = await render(gitlink);
    const changes = goldenMaster(STATE, 'listReleaseRequestChanges');
    changes.files = [
      ...changes.files,
      { path: 'zz-notes.md', changeType: 'ADDED', submodule: null },
    ];
    http.expectOne(CHANGES).flush(changes);
    await step();
    await step();
    const moved = goldenMaster(STATE, 'getReleaseRequestSubmoduleChanges');
    http.expectOne(`${CHANGES}/submodule?path=${encodeURIComponent(gitlink)}`).flush(moved);
    await step();

    const rows = [...element.querySelectorAll('ui-change-list li')];
    const texts = rows.map((li) =>
      li.querySelector('button')?.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(texts).toEqual([
      'M README.md',
      'M components/contract/contract-service',
      'M README.md',
      'A src/export.txt',
      'M src/invoice.txt',
      'A zz-notes.md',
    ]);
    expect(rows.map((li) => li.getAttribute('data-depth'))).toEqual([
      null,
      null,
      '1',
      '1',
      '1',
      null,
    ]);

    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    (rows[2].querySelector('button') as HTMLButtonElement).click();
    expect(navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ queryParams: { path: `${gitlink}/README.md` } }),
    );
  });

  it('keeps the text diff for a file that is no image', async () => {
    const { element, step } = await render('README.md');
    http.expectOne(CHANGES).flush(goldenMaster(STATE, 'listReleaseRequestChanges'));
    await step();
    await step();
    http
      .expectOne(`${CHANGES}/diff?path=README.md`)
      .flush(goldenMaster(STATE, 'getReleaseRequestChangeDiff'));
    await step();
    expect(rawReads()).toEqual([]);
    expect(element.querySelector('ui-image-diff')).toBeNull();
    expect(element.querySelector('ui-diff-viewer li')).not.toBeNull();
  });

  it('draws the work ids a pin’s commit messages name as references with their brief', async () => {
    const BRIEFS = 'a project with work to brief';
    const briefs = goldenMaster(BRIEFS, 'listProjectWorkBriefs');
    const ticket = briefs.briefs[0];
    const slug = ticket.qualifiedId.replace(/-\d+$/, '');
    const gitlink = 'components/contract/contract-service';
    const { element, step } = await render(gitlink, slug);
    http.expectOne(CHANGES).flush(goldenMaster(STATE, 'listReleaseRequestChanges'));
    await step();
    await step();
    // The recorded pin move, its newest commit's message naming the briefs recording's ticket
    // (the recorded messages name no work item).
    const moved = goldenMaster(STATE, 'getReleaseRequestSubmoduleChanges');
    moved.commits[0].message = `feat(${ticket.qualifiedId}): ${moved.commits[0].message}`;
    http.expectOne(`${CHANGES}/submodule?path=${encodeURIComponent(gitlink)}`).flush(moved);
    await step();

    // The briefs of one render go out together, a microtask after it, through the generated client.
    await step();
    const read = http.expectOne((req) => req.urlWithParams.includes('/work/briefs'));
    expect(read.request.urlWithParams).toBe(
      `/projects/api/projects/${slug}/work/briefs?id=${ticket.qualifiedId}`,
    );
    read.flush(briefs);
    await step();

    const message = element.querySelector('qits-commit-message')!;
    const ref = message.querySelector('qits-work-ref .qits-work-ref')!;
    expect(ref.textContent).toBe(ticket.qualifiedId);
    const panel = message.querySelector('[role="tooltip"]')!;
    expect(panel.textContent).toContain(ticket.title);
    expect(panel.querySelector('a')?.getAttribute('href')).toBe(
      `/projects/${slug}/work/detail/${ticket.qualifiedId}`,
    );
    // The panel is in the DOM (for aria-describedby); without it, the text is the message.
    const shown = message.cloneNode(true) as Element;
    shown.querySelectorAll('.qits-work-ref-panel').forEach((open) => open.remove());
    expect(shown.textContent).toBe(moved.commits[0].message);
  });

  it('shows a manifest’s dependency changes instead of its diff, with the diff a press away', async () => {
    const { element, step } = await render('pom.xml');
    http.expectOne(CHANGES).flush(foldWithPom());
    http.expectOne(DEPENDENCIES).flush(goldenMaster(BUMP, 'listReleaseRequestDependencyChanges'));
    await step();
    await step();

    http.expectNone(`${CHANGES}/diff?path=pom.xml`);
    expect(element.querySelector('ui-diff-viewer')).toBeNull();
    const view = element.querySelector('app-release-dependency-changes')!;
    expect(view).not.toBeNull();
    const shown = [...view.querySelectorAll('[data-dependency]')];
    expect(shown.map((li) => li.querySelector('span')?.textContent?.trim())).toEqual([
      'io.quarkus.platform:quarkus-bom',
    ]);

    const button = (name: string) =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
    button('Show the text diff')!.click();
    await step();
    http
      .expectOne(`${CHANGES}/diff?path=pom.xml`)
      .flush(goldenMaster(STATE, 'getReleaseRequestChangeDiff'));
    await step();
    expect(element.querySelector('app-release-dependency-changes')).toBeNull();
    expect(element.querySelector('ui-diff-viewer li')).not.toBeNull();

    button('Show the dependency changes')!.click();
    await step();
    expect(element.querySelector('app-release-dependency-changes')).not.toBeNull();
    expect(element.querySelector('ui-diff-viewer')).toBeNull();
  });

  it('keeps a manifest’s diff when the dependency changes could not be read', async () => {
    const { element, step } = await render('pom.xml');
    http.expectOne(CHANGES).flush(foldWithPom());
    http.expectOne(DEPENDENCIES).flush(null, { status: 500, statusText: 'Server Error' });
    await step();
    await step();
    http
      .expectOne(`${CHANGES}/diff?path=pom.xml`)
      .flush(goldenMaster(STATE, 'getReleaseRequestChangeDiff'));
    await step();
    expect(element.querySelector('app-release-dependency-changes')).toBeNull();
    expect(element.querySelector('ui-diff-viewer li')).not.toBeNull();
  });

  it('says why a manifest shows no dependency changes above its diff', async () => {
    const { element, step } = await render('pom.xml');
    http.expectOne(CHANGES).flush(foldWithPom());
    // The bump's recording as qits-projects answers when qits-maintenance does not: no
    // dependencies, and why.
    const none = goldenMaster(BUMP, 'listReleaseRequestDependencyChanges');
    none.dependencies = [];
    none.detail = 'qits-maintenance did not answer: connection refused';
    http.expectOne(DEPENDENCIES).flush(none);
    await step();
    await step();
    http
      .expectOne(`${CHANGES}/diff?path=pom.xml`)
      .flush(goldenMaster(STATE, 'getReleaseRequestChangeDiff'));
    await step();
    expect(element.querySelector('app-release-dependency-changes')).toBeNull();
    expect(element.textContent).toContain('qits-maintenance did not answer: connection refused');
    expect(element.querySelector('ui-diff-viewer li')).not.toBeNull();
  });
});
