import { releaseUrl } from '../../../../testing/release-url';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { client as artifactsClient } from '../../../api/artifacts/client.gen';
import { client as githostClient } from '../../../api/githost/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { goldenMaster, releaseGoldenMasters } from '../../../../testing/golden-masters';
import { resourceStub } from '../../../../testing/resource-stub';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import type { ReviewThread, ReviewThreads } from '$core/release-requests/release-threads.consumes';
import { provideWorkReferences } from '$core/work/work-briefs';
import { ReleaseChangesView } from './release-changes';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const STATE = 'a release request awaiting approval';
const request: ReleaseRequest = goldenMaster(STATE, 'getReleaseRequest').request;
const CHANGES = releaseUrl(request, '/changes');
const DEPENDENCIES = releaseUrl(request, '/dependency-changes');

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

/**
 * The recorded pin move, its README (MODIFIED) renamed to an image inside the sibling, whose
 * repository has another name than `.gitmodules` gives the submodule: the recording, still
 * qits-projects', is from before `repositoryName`, and qits-release's holds no moved pin.
 */
function pinWithImage(repositoryName: string | null = 'contract-service-renamed') {
  const moved = { ...goldenMaster(STATE, 'getReleaseRequestSubmoduleChanges'), repositoryName };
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

  async function render(
    path: string,
    slug = '',
    { asked = request, threads }: { asked?: ReleaseRequest; threads?: ReviewThread[] } = {},
  ) {
    const query = new BehaviorSubject(convertToParamMap({ path }));
    const read = threads && resourceStub<ReviewThreads>({ threads });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: query } },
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
    fixture.componentRef.setInput('request', asked);
    fixture.componentRef.setInput('repository', { project: 'contract', name: 'contract-service' });
    fixture.componentRef.setInput('threads', read);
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
    const choosePath = (next: string) => query.next(convertToParamMap({ path: next }));
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, element, step, steps, read, choosePath };
  }

  /** The raw reads in flight, as `<project>/<name>@rev#path` (`<id>@…` where only the id is known). */
  const rawReads = async () => {
    // The generated client asks for the bearer first, which takes one more turn.
    await settle();
    return http
      .match((req) => req.url.includes('/githost/api/repositories/'))
      .map((req) => {
        const url = new URL(req.request.urlWithParams, 'http://githost');
        const project = url.searchParams.get('project');
        const repository = (project ? `${project}/` : '') + url.pathname.split('/')[4];
        const read = `${repository}@${url.searchParams.get('rev')}#${url.searchParams.get('path')}`;
        return { read, req };
      });
  };

  it('shows a fold’s image before and after, read at the base release and the fold', async () => {
    const { element, step } = await render('docs/shot.png');
    const changes = foldWithImage();
    http.expectOne(CHANGES).flush(changes);
    await step();

    const reads = await rawReads();
    expect(reads.map((r) => r.read)).toEqual([
      `contract/contract-service@${changes.base}#docs/shot.png`,
      `contract/contract-service@${changes.mergedSha}#docs/shot.png`,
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
    const { element, step } = await render(`${gitlink}/docs/logo.png`, 'contract');
    http.expectOne(CHANGES).flush(goldenMaster(STATE, 'listReleaseRequestChanges'));
    await step();
    await step();
    const moved = pinWithImage();
    http.expectOne(`${CHANGES}/submodule?path=${encodeURIComponent(gitlink)}`).flush(moved);
    await step();

    const reads = await rawReads();
    expect(reads.map((r) => r.read)).toEqual([
      `contract/${moved.repositoryName}@${moved.oldSha}#docs/logo.png`,
      `contract/${moved.repositoryName}@${moved.newSha}#docs/logo.png`,
    ]);
    http.expectNone((req) => req.url.split('?')[0].endsWith('/changes/submodule/diff'));
    reads[0].req.flush(png('old'));
    reads[1].req.flush(null, { status: 404, statusText: 'Not Found' });
    await step();
    await step();

    const panes = [...element.querySelectorAll('ui-image-diff figure')];
    expect(panes[0].querySelector('img')).not.toBeNull();
    expect(panes[1].textContent).toContain('The image is not in the repository at this revision.');
    expect(panes[1].querySelector('img')).toBeNull();
  });

  it('reads no image inside a pin that names no repository, and says none is there', async () => {
    const gitlink = 'components/contract/contract-service';
    const { element, step } = await render(`${gitlink}/docs/logo.png`, 'contract');
    http.expectOne(CHANGES).flush(goldenMaster(STATE, 'listReleaseRequestChanges'));
    await step();
    await step();
    http
      .expectOne(`${CHANGES}/submodule?path=${encodeURIComponent(gitlink)}`)
      .flush(pinWithImage(null));
    await step();
    await step();

    expect(await rawReads()).toEqual([]);
    expect(element.querySelector('ui-image-diff')).not.toBeNull();
    expect(element.querySelector('ui-image-diff img')).toBeNull();
    http.expectNone((req) => req.url.split('?')[0].endsWith('/changes/submodule/diff'));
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
    const refs = await rawReads();
    expect(refs.map((r) => r.read)).toEqual([
      `contract/contract-service@${changes.base}#${BASELINE_REF}`,
      `contract/contract-service@${changes.mergedSha}#${BASELINE_REF}`,
    ]);
    http.expectNone((req) => req.url.split('?')[0].endsWith('/changes/diff'));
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
      hint: `Baseline from the artifact store; git holds its reference, ${BASELINE_REF}.`,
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

    const refs = await rawReads();
    expect(refs.map((r) => r.read)).toEqual([
      `contract/contract-service@${changes.mergedSha}#${BASELINE_REF}`,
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
    const refs = await rawReads();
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
    expect(await rawReads()).toEqual([]);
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
    expect(await rawReads()).toEqual([]);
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

  describe('review threads (qits-3668)', () => {
    const FOLD = request.mergedSha!;
    const OTHER_FOLD = 'f01d000000000000000000000000000000000009';
    const THREADS = releaseUrl(request, '/threads');
    const REFOLDED = 'The request folded again; the lines may have moved.';

    /** The recorded thread, anchored in the recorded README's patch, whose new lines are 1 to 5. */
    function thread(id: string, anchor: Partial<NonNullable<ReviewThread['anchor']>> = {}) {
      const recorded = releaseGoldenMasters.body<ReviewThread>(
        'a folded release request with two branches',
        'startReleaseRequestThread',
      );
      const at = { path: 'README.md', lineStart: 3, lineEnd: 4, sha: FOLD, outdated: false };
      return { ...recorded, id, anchor: { ...at, ...anchor } } as ReviewThread;
    }

    async function readme(threads: ReviewThread[], asked = request) {
      const shown = await render('README.md', '', { threads, asked });
      http.expectOne(CHANGES).flush(goldenMaster(STATE, 'listReleaseRequestChanges'));
      await shown.steps(2);
      http
        .expectOne(`${CHANGES}/diff?path=README.md`)
        .flush(goldenMaster(STATE, 'getReleaseRequestChangeDiff'));
      await shown.step();
      // Focus works in the document only.
      document.body.append(shown.element);
      const { element, step } = shown;
      const line = (n: number) =>
        element.querySelector<HTMLButtonElement>(`[aria-label="Comment on line ${n}"]`)!;
      const press = async (n: number) => {
        line(n).click();
        await step();
      };
      const box = () =>
        element.querySelector<HTMLTextAreaElement>('app-release-thread-start textarea');
      const type = async (text: string) => {
        box()!.value = text;
        box()!.dispatchEvent(new Event('input'));
        await step();
      };
      const button = (name: string) =>
        [...element.querySelectorAll<HTMLButtonElement>('app-release-thread-start button')].find(
          (b) => b.textContent?.trim() === name,
        )!;
      const chosen = () =>
        [...element.querySelectorAll('[data-new-line][aria-pressed="true"]')].map((b) =>
          b.textContent?.trim(),
        );
      return { ...shown, line, press, box, type, button, chosen };
    }

    const ids = (root: Element | null | undefined) =>
      [...(root?.querySelectorAll('app-release-thread') ?? [])].map((t) => t.id);
    const listed = (element: Element) => ids(element.querySelector('[data-listed-threads]'));
    /** What is drawn under the new line `n`. */
    const under = (element: Element, n: number) =>
      [...element.querySelectorAll('ui-diff-viewer li')]
        .find((li) => li.querySelector('[data-new-line]')?.textContent?.trim() === `${n}`)
        ?.querySelector('[data-below]');
    const note = (element: Element) =>
      element.querySelector('[data-refolded]')?.textContent?.trim();

    it('draws a thread under its last line and lists the ones it cannot place', async () => {
      const { element } = await readme([
        thread('here'),
        thread('outdated', { outdated: true }),
        thread('other-fold', { sha: OTHER_FOLD }),
        thread('not-shown', { lineStart: 40, lineEnd: 41 }),
        thread('other-file', { path: 'src/app.go' }),
      ]);
      expect(ids(under(element, 4))).toEqual(['thread-here']);
      expect(listed(element)).toEqual(['thread-outdated', 'thread-other-fold', 'thread-not-shown']);
      expect(ids(element)).toHaveLength(4);
      const list = element.querySelector('[data-listed-threads]')!;
      expect(list.querySelector('h3')?.textContent?.trim()).toBe(
        'Comments on this file outside the diff',
      );
      expect(list.querySelector('ui-chip')?.textContent?.trim()).toBe('outdated');
      expect(list.textContent).toContain('README.md:40-41');
      expect(element.querySelector('[data-anchor]')?.tagName).toBe('SPAN');
    });

    it('places no thread, and offers no line, by a request newer than the patch', async () => {
      const { element, line } = await readme(
        [thread('older'), thread('newer', { sha: OTHER_FOLD })],
        { ...request, mergedSha: OTHER_FOLD },
      );
      // The files' answer, and so the patch, is of FOLD.
      expect(ids(under(element, 4))).toEqual(['thread-older']);
      expect(listed(element)).toEqual(['thread-newer']);
      expect(line(3)).toBeNull();
    });

    it('lists the threads of a file the fold no longer changes, and of an image', async () => {
      const { element, step, choosePath } = await render('gone.md', '', {
        threads: [thread('gone', { path: 'gone.md' }), thread('shot', { path: 'docs/shot.png' })],
      });
      expect(ids(element)).toEqual([]);
      http.expectOne(CHANGES).flush(foldWithImage());
      await step();
      expect(element.textContent).toContain('gone.md is not changed by this fold.');
      expect(listed(element)).toEqual(['thread-gone']);
      choosePath('docs/shot.png');
      await step();
      await rawReads();
      expect(listed(element)).toEqual(['thread-shot']);
    });

    it('lists a manifest’s threads beside its dependency changes, and draws them in its diff', async () => {
      const { element, step } = await render('pom.xml', '', {
        threads: [thread('pom', { path: 'pom.xml' })],
      });
      http.expectOne(CHANGES).flush(foldWithPom());
      http.expectOne(DEPENDENCIES).flush(goldenMaster(BUMP, 'listReleaseRequestDependencyChanges'));
      await step();
      await step();
      expect(element.querySelector('app-release-dependency-changes')).not.toBeNull();
      expect(listed(element)).toEqual(['thread-pom']);
      [...element.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Show the text diff')!
        .click();
      await step();
      // Nothing is listed while the patch is read.
      expect(ids(element)).toEqual([]);
      http
        .expectOne(`${CHANGES}/diff?path=pom.xml`)
        .flush(goldenMaster(STATE, 'getReleaseRequestChangeDiff'));
      await step();
      expect(listed(element)).toEqual([]);
      expect(ids(under(element, 4))).toEqual(['thread-pom']);
    });

    it('shows no threads and no buttons on a pin or inside one', async () => {
      const gitlink = 'components/contract/contract-service';
      const path = `${gitlink}/src/export.txt`;
      const { element, step, choosePath } = await render(path, '', {
        threads: [
          thread('inside', { path, lineStart: 1, lineEnd: 1 }),
          thread('pin', { path: gitlink }),
        ],
      });
      http.expectOne(CHANGES).flush(goldenMaster(STATE, 'listReleaseRequestChanges'));
      await step();
      await step();
      http
        .expectOne(`${CHANGES}/submodule?path=${encodeURIComponent(gitlink)}`)
        .flush(goldenMaster(STATE, 'getReleaseRequestSubmoduleChanges'));
      await step();
      await step();
      http
        .expectOne((req) => req.url.includes('/changes/submodule/diff'))
        .flush(goldenMaster(STATE, 'getReleaseRequestSubmoduleChangeDiff'));
      await step();
      expect(element.querySelector('ui-diff-viewer li')).not.toBeNull();
      expect(element.querySelector('button[data-new-line]')).toBeNull();
      expect(ids(element)).toEqual([]);
      choosePath(gitlink);
      await step();
      expect(ids(element)).toEqual([]);
    });

    it('shows a closed request’s threads without offering lines', async () => {
      const { element } = await readme([thread('here')], { ...request, state: 'WITHDRAWN' });
      expect(ids(under(element, 4))).toEqual(['thread-here']);
      expect(element.querySelector('button[data-new-line]')).toBeNull();
    });

    it('starts a thread on the chosen lines, then closes the box', async () => {
      const { element, press, box, type, button, step, steps, chosen, line } = await readme([
        thread('here'),
      ]);
      await press(3);
      expect(document.activeElement).toBe(box());
      await press(4);
      expect(chosen()).toEqual(['3', '4']);
      // The box comes after the line's own threads.
      expect([...under(element, 4)!.firstElementChild!.children].map((c) => c.localName)).toEqual([
        'app-release-thread',
        'app-release-thread-start',
      ]);
      await type('Why?');
      button('Comment').click();
      await steps(2);
      // The lines stay as they were sent.
      await press(5);
      expect(chosen()).toEqual(['3', '4']);
      const call = http.expectOne(THREADS);
      expect(call.request.body).toEqual({
        body: 'Why?',
        anchor: { path: 'README.md', lineStart: 3, lineEnd: 4 },
      });
      call.flush(thread('new'), { status: 201, statusText: 'Created' });
      await step();
      await step();
      expect(box()).toBeNull();
      expect(chosen()).toEqual([]);
      expect(ids(under(element, 4))).toEqual(['thread-here', 'thread-new']);
      expect(note(element)).toBe('');
      expect(document.activeElement).toBe(line(4));
    });

    it('closes the box and drops the text on Cancel', async () => {
      const { press, box, type, button, step, chosen, line } = await readme([]);
      await press(3);
      await type('Never mind');
      button('Cancel').click();
      await step();
      expect(box()).toBeNull();
      expect(chosen()).toEqual([]);
      expect(document.activeElement).toBe(line(3));
      await press(4);
      expect(box()!.value).toBe('');
    });

    it('keeps the typed text when the range grows', async () => {
      const { element, press, box, type } = await readme([]);
      await press(2);
      await type('Half a thought');
      await press(5);
      expect(under(element, 2)).toBeNull();
      expect(under(element, 5)?.textContent).toContain('README.md:2-5');
      expect(box()!.value).toBe('Half a thought');
    });

    it('keeps the box and its text when the threads and the request are read again', async () => {
      const { fixture, element, press, box, type, step, read } = await readme([]);
      await press(3);
      await type('Half a thought');
      const before = box();
      read!.set({ threads: [thread('here', { lineStart: 3, lineEnd: 3 })] });
      fixture.componentRef.setInput('request', { ...request });
      await step();
      expect(ids(under(element, 3))).toEqual(['thread-here']);
      expect(box()).toBe(before);
      expect(box()!.value).toBe('Half a thought');
      expect(document.activeElement).toBe(before);
    });

    it('drops the range for a new fold, and has the text again on the next lines', async () => {
      const { fixture, press, box, type, step, steps, chosen } = await readme([]);
      await press(3);
      await type('Half a thought');
      fixture.componentRef.setInput('request', { ...request, mergedSha: OTHER_FOLD });
      await step();
      expect(box()).toBeNull();
      const changes = goldenMaster(STATE, 'listReleaseRequestChanges');
      http.expectOne(CHANGES).flush({ ...changes, mergedSha: OTHER_FOLD });
      await steps(2);
      http
        .expectOne(`${CHANGES}/diff?path=README.md`)
        .flush(goldenMaster(STATE, 'getReleaseRequestChangeDiff'));
      await step();
      expect(chosen()).toEqual([]);
      await press(4);
      expect(box()!.value).toBe('Half a thought');
    });

    it('says the request folded again until other lines are chosen', async () => {
      const { element, press, type, button, step, steps } = await readme([]);
      await press(3);
      await type('Why?');
      button('Comment').click();
      await steps(2);
      http
        .expectOne(THREADS)
        .flush(thread('moved', { sha: OTHER_FOLD }), { status: 201, statusText: 'Created' });
      await steps(2);
      expect(note(element)).toBe(REFOLDED);
      expect(listed(element)).toEqual(['thread-moved']);
      await press(4);
      expect(note(element)).toBe('');
    });

    it('says so too when the new fold closes the box before the answer comes', async () => {
      const { fixture, element, press, box, type, button, steps, choosePath, step } = await readme(
        [],
      );
      await press(3);
      await type('Why?');
      button('Comment').click();
      await steps(2);
      fixture.componentRef.setInput('request', { ...request, mergedSha: OTHER_FOLD });
      await step();
      expect(box()).toBeNull();
      const changes = http.expectOne(CHANGES);
      http
        .expectOne(THREADS)
        .flush(thread('moved', { sha: OTHER_FOLD }), { status: 201, statusText: 'Created' });
      await steps(2);
      expect(note(element)).toBe(REFOLDED);
      choosePath('gone.md');
      changes.flush(goldenMaster(STATE, 'listReleaseRequestChanges'));
      await steps(2);
      expect(note(element)).toBe('');
    });
  });
});
