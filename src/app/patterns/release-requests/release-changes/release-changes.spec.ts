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
import {
  addedInPinDiff,
  changedFile,
  movedPin,
  readmeDiff,
  recordedChanges,
  recordedDependencyChanges,
  releaseChanges,
  submoduleChanges,
} from '../../../../testing/release-changes';
import { releaseRequest } from '../../../../testing/release-request';
import { resourceStub } from '../../../../testing/resource-stub';
import type {
  ReleaseChanges,
  ReleaseDependencyChanges,
} from '$core/release-requests/changes.consumes';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import type { ReviewThread, ReviewThreads } from '$core/release-requests/release-threads.consumes';
import { provideWorkReferences } from '$core/work/work-briefs';
import { ReleaseChangesView } from './release-changes';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** The recorded request, at the fold whose changes are recorded. */
const request = releaseRequest({ mergedSha: recordedChanges().mergedSha });
const CHANGES = releaseUrl(request, '/changes');
/** Where the patch of the fold's file `path` is read. */
const diffUrl = (path: string) => releaseUrl(request, '/changes/diff', { path });
/** Where the pin at `path` is expanded. */
const pinUrl = (path: string) => releaseUrl(request, '/changes/submodule', { path });
const DEPENDENCIES = releaseUrl(request, '/dependency-changes');

/** The submodule pin the fold moves. */
const PIN = 'components/contract/contract-service';

/** The recorded fold, changing `first` (its README unless given) and a submodule pin. */
const fold = (first = changedFile('README.md')): ReleaseChanges =>
  releaseChanges([first, movedPin(PIN)]);

/** The fold changing the root `package.json`, whose bump is recorded. */
const foldWithManifest = () => fold(changedFile('package.json'));

/**
 * What the fold's dependency bumps moved (qits-2913): the recorded `@qits/ui-components` in the
 * root `package.json`, and beside it a dependency of another manifest.
 */
function dependencyChanges(): ReleaseDependencyChanges {
  const recorded = recordedDependencyChanges();
  const other = {
    ...recorded.dependencies[0],
    manifestPath: 'service/pom.xml',
    name: 'eu.wohlben.qits:contract-javalib',
  };
  return { ...recorded, dependencies: [other, ...recorded.dependencies] };
}

/** The fold changing an image. */
const foldWithImage = () => fold(changedFile('docs/shot.png'));

/** The moved pin: three files changed in the sibling. */
const pin = (first = changedFile('README.md')) =>
  submoduleChanges([
    first,
    changedFile('src/export.txt', { changeType: 'ADDED', oldSha: null }),
    changedFile('src/invoice.txt'),
  ]);

/**
 * The moved pin changing an image inside the sibling, whose repository has another name than
 * `.gitmodules` gives the submodule.
 */
const pinWithImage = (repositoryName: string | null = 'contract-service-renamed') => ({
  ...pin(changedFile('docs/logo.png')),
  repositoryName,
});

const png = (name: string) => new Blob([name], { type: 'image/png' });

/** A baseline's reference (qits-3013) to `bytes` stored under `digest`, as git holds it. */
const reference = (digest: string, bytes: Blob) =>
  new Blob([`sha256:${digest} ${bytes.size}\n`], { type: 'text/plain' });

/** The baseline the specs change: its image's path and its reference's path. */
const BASELINE = 'src/app/x/__screenshots__/x.browser.spec.ts/a-light-chromium-linux.png';
const BASELINE_REF = `.baselines/${BASELINE}.ref`;

/**
 * The fold changing a baseline reference (qits-3013), as `changeType` says (an added one has no
 * old blob, a deleted one no new one).
 */
const foldWithBaseline = (changeType = 'MODIFIED', path = BASELINE_REF) =>
  fold(
    changedFile(path, {
      changeType,
      ...(changeType === 'ADDED' ? { oldSha: null } : {}),
      ...(changeType === 'DELETED' ? { newSha: null } : {}),
    }),
  );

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
        // The shell's list of the project's requests: one of them released 2026.1.1.
        {
          provide: ProjectReleaseRequests,
          useValue: {
            requests: () => [{ ...request, qualifiedId: 'csa-rr-9', version: '2026.1.1' }],
          },
        },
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
    const address = (params: Record<string, string>) => query.next(convertToParamMap(params));
    const choosePath = (next: string) => address({ path: next });
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, element, step, steps, read, choosePath, address };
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
    http.expectNone(diffUrl('docs/shot.png'));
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
    const gitlink = PIN;
    const { element, step } = await render(`${gitlink}/docs/logo.png`, 'contract');
    http.expectOne(CHANGES).flush(fold());
    await step();
    await step();
    const moved = pinWithImage();
    http.expectOne(pinUrl(gitlink)).flush(moved);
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
    const gitlink = PIN;
    const { element, step } = await render(`${gitlink}/docs/logo.png`, 'contract');
    http.expectOne(CHANGES).flush(fold());
    await step();
    await step();
    http.expectOne(pinUrl(gitlink)).flush(pinWithImage(null));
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
    subject: element.querySelector('section h3 + p')?.textContent?.trim(),
    hint: element.querySelector('section h3 + p + p')?.textContent?.trim(),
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
      title: 'a, light',
      subject: 'x',
      hint: `Baseline from the artifact store; git holds its reference, ${BASELINE_REF}.`,
    });
    // The list names the image too, under its component; choosing it still rides the reference's path.
    const row = element.querySelector('ui-change-list li button')!;
    expect(row.textContent?.replace(/\s+/g, ' ').trim()).toBe('M a, light');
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

  it('shows a changed frozen page as the page, before and after, from the store (qits-5501)', async () => {
    const path =
      '.baselines/src/testing/browser/freezes/src/app/x.browser.spec.ts/a-phone-light.html.ref';
    const { element, steps } = await render(path);
    http.expectOne(CHANGES).flush(foldWithBaseline('MODIFIED', path));
    await steps(1);
    const html = (text: string) => new Blob([`<p>${text}</p>`], { type: 'text/html' });
    const [old, now] = [html('old'), html('newer')];
    const refs = await rawReads();
    refs[0].req.flush(reference(BEFORE_DIGEST, old));
    refs[1].req.flush(reference(AFTER_DIGEST, now));
    await steps(4);
    const blobs = blobReads();
    expect(blobs.map((blob) => blob.digest)).toEqual([BEFORE_DIGEST, AFTER_DIGEST]);
    blobs[0].req.flush(old);
    blobs[1].req.flush(now);
    await steps(4);

    expect(element.querySelector('ui-diff-viewer')).toBeNull();
    expect(captions(element)).toEqual(['Before', 'After']);
    const frames = [...element.querySelectorAll('ui-image-diff figure iframe')];
    expect(frames.map((frame) => frame.getAttribute('srcdoc'))).toEqual([
      '<p>old</p>',
      '<p>newer</p>',
    ]);
    expect(frames.map((frame) => frame.getAttribute('sandbox'))).toEqual([
      'allow-same-origin',
      'allow-same-origin',
    ]);
    expect(heading(element).title).toBe('a, phone, light');
  });

  it('keeps the text diff for a reference to no image', async () => {
    const manifest = '.baselines/src/testing/browser/freezes/manifest.json.ref';
    const { element, step } = await render(manifest);
    http.expectOne(CHANGES).flush(foldWithBaseline('MODIFIED', manifest));
    await step();
    await step();
    http.expectOne(diffUrl(manifest)).flush(readmeDiff());
    await step();
    expect(await rawReads()).toEqual([]);
    expect(blobReads()).toEqual([]);
    expect(element.querySelector('ui-image-diff')).toBeNull();
    expect(element.querySelector('ui-diff-viewer li')).not.toBeNull();
    const row = element.querySelector('ui-change-list li button')!;
    expect(row.textContent?.replace(/\s+/g, ' ').trim()).toBe(`M ${manifest}`);
  });

  it('nests an expanded pin’s files directly after its row, relative to the submodule', async () => {
    const gitlink = PIN;
    const { element, step } = await render(gitlink);
    const changes = fold();
    const added = changedFile('zz-notes.md', { changeType: 'ADDED', oldSha: null });
    http.expectOne(CHANGES).flush({ ...changes, files: [...changes.files, added] });
    await step();
    await step();
    const moved = pin();
    http.expectOne(pinUrl(gitlink)).flush(moved);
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
      expect.objectContaining({ queryParams: { path: `${gitlink}/README.md`, lines: null } }),
    );
  });

  it('marks the lines the address names and brings the reader there, once', async () => {
    const { element, steps, address } = await render('README.md');
    document.body.append(element);
    address({ path: 'README.md', lines: '4-5' });
    http.expectOne(CHANGES).flush(fold());
    await steps(2);
    http.expectOne(diffUrl('README.md')).flush(readmeDiff());
    await steps(2);
    const marked = element.querySelector<HTMLElement>('[data-marked]')!;
    expect(marked.querySelector('[data-new-line]')?.textContent?.trim()).toBe('4');
    expect(element.querySelectorAll('li > .bg-warning-soft')).toHaveLength(2);
    expect(document.activeElement).toBe(marked);
    marked.blur();
    await steps(1);
    expect(document.activeElement).toBe(document.body);
    // Another file opens without them.
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    element.querySelector<HTMLButtonElement>('ui-change-list button')!.click();
    expect(navigate.mock.calls[0][1]?.queryParams).toMatchObject({ lines: null });
    element.remove();
  });

  it('leads from a file’s old name to the new one', async () => {
    const { element, steps } = await render('docs/old.md');
    http
      .expectOne(CHANGES)
      .flush(fold(changedFile('docs/new.md', { changeType: 'RENAMED', oldPath: 'docs/old.md' })));
    await steps(2);
    expect(element.textContent?.replace(/\s+/g, ' ')).toContain(
      'docs/old.md was renamed to docs/new.md',
    );
    const link = [...element.querySelectorAll('a')].find(
      (a) => a.textContent?.trim() === 'docs/new.md',
    );
    expect(link?.getAttribute('href')).toBe('/?path=docs%2Fnew.md');
  });

  it('keeps the text diff for a file that is no image', async () => {
    const { element, step } = await render('README.md');
    http.expectOne(CHANGES).flush(fold());
    await step();
    await step();
    http.expectOne(diffUrl('README.md')).flush(readmeDiff());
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
    const gitlink = PIN;
    const { element, step } = await render(gitlink, slug);
    http.expectOne(CHANGES).flush(fold());
    await step();
    await step();
    // The pin move, its newest commit's message naming the briefs recording's ticket.
    const moved = pin();
    moved.commits[0].message = `feat(${ticket.qualifiedId}): Round totals half to even`;
    http.expectOne(pinUrl(gitlink)).flush(moved);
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
    const ref = message.querySelector<HTMLElement>('qits-work-ref .qits-work-ref')!;
    expect(ref.textContent).toBe(ticket.qualifiedId);
    // Closed panel is not mounted, so the message text stays clean with no hidden panel DOM.
    expect(message.querySelector('[role="tooltip"]')).toBeNull();
    expect(message.textContent).toBe(moved.commits[0].message);

    ref.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await step();
    const panel = message.querySelector('[role="tooltip"]')!;
    expect(panel.textContent).toContain(ticket.title);
    expect(panel.querySelector('a')?.getAttribute('href')).toBe(
      `/work/detail/${ticket.qualifiedId}`,
    );
  });

  it('shows a manifest’s dependency changes instead of its diff, with the diff a press away', async () => {
    const { element, step } = await render('package.json');
    http.expectOne(CHANGES).flush(foldWithManifest());
    http.expectOne(DEPENDENCIES).flush(dependencyChanges());
    await step();
    await step();

    http.expectNone(diffUrl('package.json'));
    expect(element.querySelector('ui-diff-viewer')).toBeNull();
    const view = element.querySelector('app-release-dependency-changes')!;
    expect(view).not.toBeNull();
    const shown = [...view.querySelectorAll('[data-dependency]')];
    expect(shown.map((li) => li.querySelector('span')?.textContent?.trim())).toEqual([
      '@qits/ui-components',
    ]);

    const button = (name: string) =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
    button('Show the text diff')!.click();
    await step();
    http.expectOne(diffUrl('package.json')).flush(readmeDiff());
    await step();
    expect(element.querySelector('app-release-dependency-changes')).toBeNull();
    expect(element.querySelector('ui-diff-viewer li')).not.toBeNull();

    button('Show the dependency changes')!.click();
    await step();
    expect(element.querySelector('app-release-dependency-changes')).not.toBeNull();
    expect(element.querySelector('ui-diff-viewer')).toBeNull();
  });

  it('keeps a manifest’s diff when the dependency changes could not be read', async () => {
    const { element, step } = await render('package.json');
    http.expectOne(CHANGES).flush(foldWithManifest());
    http.expectOne(DEPENDENCIES).flush(null, { status: 500, statusText: 'Server Error' });
    await step();
    await step();
    http.expectOne(diffUrl('package.json')).flush(readmeDiff());
    await step();
    expect(element.querySelector('app-release-dependency-changes')).toBeNull();
    expect(element.querySelector('ui-diff-viewer li')).not.toBeNull();
  });

  it('says why a manifest shows no dependency changes above its diff', async () => {
    const { element, step } = await render('package.json');
    http.expectOne(CHANGES).flush(foldWithManifest());
    // The bump's recording as answered when qits-maintenance does not: no dependencies, and why.
    const detail = 'qits-maintenance did not answer: connection refused';
    http
      .expectOne(DEPENDENCIES)
      .flush({ ...recordedDependencyChanges(), dependencies: [], detail });
    await step();
    await step();
    http.expectOne(diffUrl('package.json')).flush(readmeDiff());
    await step();
    expect(element.querySelector('app-release-dependency-changes')).toBeNull();
    expect(element.textContent).toContain('qits-maintenance did not answer: connection refused');
    expect(element.querySelector('ui-diff-viewer li')).not.toBeNull();
  });

  describe('all files, and the pictures among them (qits-5227)', () => {
    const shot = (n: number) =>
      `.baselines/src/app/x/__screenshots__/x.browser.spec.ts/s${n}-phone-dark-chromium-linux.png.ref`;
    const FREEZE =
      '.baselines/src/testing/browser/freezes/src/app/x.browser.spec.ts/a-light.html.ref';
    const page = (at: number) => releaseUrl(request, '/changes', { offset: String(at) });
    const text = (element: HTMLElement, selector: string) =>
      element.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
    const rows = (element: HTMLElement) =>
      [...element.querySelectorAll('ui-change-list button')].map((row) =>
        row.textContent?.replace(/\s+/g, ' ').trim(),
      );
    const filters = (element: HTMLElement) =>
      [...element.querySelectorAll('nav a')].map((link) => ({
        label: link.textContent?.replace(/\s+/g, ' ').trim(),
        href: link.getAttribute('href'),
        current: link.getAttribute('aria-current') === 'true',
      }));
    /** Two screenshots, a frozen page and a source file. */
    const MIXED = [
      changedFile(shot(1)),
      changedFile(shot(2), { changeType: 'ADDED', oldSha: null }),
      changedFile(FREEZE),
      changedFile('src/a.ts'),
    ];

    it('reads the further pages, one after the other, and lists them all', async () => {
      const { element, steps } = await render('');
      const first = releaseChanges([changedFile(shot(1)), changedFile('a.ts')], {
        baseTag: '2026.1.1',
        truncated: true,
        total: 5,
        detail: 'This release touches 5 files; 1 to 2 are listed',
      });
      http.expectOne(CHANGES).flush(first);
      await steps(2);
      expect(text(element, '[data-lede]')).toBe('5 files changed since 2026.1.1.');
      expect(text(element, '[data-reading]')).toBe('Reading the list: 2 of 5 files.');
      const second = { ...first, files: [changedFile('b.ts'), changedFile('c.ts')] };
      http.expectOne(page(2)).flush(second);
      await steps(2);
      http.expectOne(page(4)).flush({ ...first, files: [changedFile('d.ts')], truncated: false });
      await steps(2);
      expect(rows(element)).toEqual(['M a.ts', 'M b.ts', 'M c.ts', 'M d.ts']);
      expect(text(element, '[data-reading]')).toBe('');
      const detail = [...element.querySelectorAll('aside p')].find((p) =>
        p.textContent?.includes('are listed'),
      );
      expect(detail?.classList).toContain('hidden');
    });

    it('links the release compared with to its request, when the list has it', async () => {
      const { element, fixture, steps } = await render('', 'contract');
      http.expectOne(CHANGES).flush(releaseChanges([], { baseTag: '2026.1.1' }));
      await steps(2);
      const link = () => element.querySelector('[data-lede] a')?.getAttribute('href');
      expect(link()).toBe('/releases/requests/csa-rr-9');
      fixture.componentRef.setInput('repo', 'contract-suite-app');
      await steps(1);
      expect(link()).toBe(
        '/projects/contract/components/contract-suite-app/release-requests/csa-rr-9',
      );
    });

    it('starts over when a page is of another fold', async () => {
      const { element, steps } = await render('');
      const old = releaseChanges([changedFile('a.ts')], { truncated: true, total: 2 });
      http.expectOne(CHANGES).flush(old);
      await steps(2);
      const moved = { ...old, base: 'f'.repeat(40) };
      http.expectOne(page(1)).flush({ ...moved, files: [changedFile('of-another-list.ts')] });
      await steps(2);
      http.expectOne(CHANGES).flush({ ...moved, files: [changedFile('b.ts')] });
      await steps(2);
      http.expectOne(page(1)).flush({ ...moved, files: [changedFile('c.ts')], truncated: false });
      await steps(2);
      expect(rows(element)).toEqual(['M b.ts', 'M c.ts']);
      expect(element.querySelector('[data-stopped]')).toBeNull();
    });

    it('stops after three starts, says what is missing and reads again when asked', async () => {
      const { element, steps } = await render('');
      const list = releaseChanges([changedFile('a.ts')], { truncated: true, total: 2 });
      for (let round = 0; round < 4; round++) {
        http.expectOne(CHANGES).flush({ ...list });
        await steps(2);
        http.expectOne(page(1)).flush({ ...list, mergedSha: 'f'.repeat(40) });
        await steps(2);
      }
      expect(text(element, '[data-stopped]')).toContain('Only 1 of 2 files could be read.');
      element.querySelector<HTMLButtonElement>('[data-stopped] button')!.click();
      await steps(2);
      http.expectOne(CHANGES).flush({ ...list });
      await steps(2);
      http.expectOne(page(1)).flush(null, { status: 503, statusText: 'Unavailable' });
      await steps(2);
      expect(text(element, '[data-stopped]')).toContain('Only 1 of 2 files could be read.');
      expect(rows(element)).toEqual(['M a.ts']);
    });

    it('does not say a file is unchanged while its page may still come', async () => {
      const { element, steps } = await render('late.ts');
      const first = releaseChanges([changedFile('a.ts')], { truncated: true, total: 2 });
      http.expectOne(CHANGES).flush(first);
      await steps(2);
      expect(element.textContent).not.toContain('is not changed by this fold');
      http.expectOne(page(1)).flush({ ...first, files: [changedFile('b.ts')], truncated: false });
      await steps(2);
      expect(element.textContent).toContain('late.ts is not changed by this fold');
    });

    it('lists the source files first, and the others by filters in the address', async () => {
      const { element, steps, address } = await render('');
      http.expectOne(CHANGES).flush(releaseChanges(MIXED));
      await steps(2);
      expect(rows(element)).toEqual(['M src/a.ts']);
      expect(text(element, '[data-picture-counts]')).toBe('Screenshots: 1 new, 1 changed.');
      expect(filters(element)).toEqual([
        { label: 'Source files 1', href: '/?files=source', current: true },
        { label: 'Screenshots 2', href: '/?files=screenshots', current: false },
        { label: 'Frozen pages 1', href: '/?files=pages', current: false },
        { label: 'All files 4', href: '/?files=all', current: false },
      ]);
      address({ files: 'pages' });
      await steps(1);
      expect(rows(element)).toEqual(['M a, light']);
      // The first page is open, as the first screenshot is (qits-5501).
      expect(text(element, '[data-stepper] [role="status"]')).toBe('1 of 1 a, light');
      expect(await rawReads()).toHaveLength(2);
      address({ files: 'all' });
      await steps(1);
      expect(rows(element)).toHaveLength(4);
    });

    it('shows no filter while every file is a source file', async () => {
      const { element, steps } = await render('');
      http.expectOne(CHANGES).flush(releaseChanges([changedFile('a.ts')]));
      await steps(2);
      expect(filters(element)).toEqual([]);
    });

    it('lists the screenshots when nothing else changed', async () => {
      const { element, steps } = await render('');
      http.expectOne(CHANGES).flush(releaseChanges(MIXED.slice(0, 3)));
      await steps(2);
      expect(filters(element)[0]).toMatchObject({ label: 'Screenshots 2', current: true });
    });

    it('goes through the screenshots by buttons and arrow keys, from the first one on', async () => {
      const { element, steps, address } = await render('');
      http.expectOne(CHANGES).flush(releaseChanges(MIXED));
      address({ files: 'screenshots' });
      await steps(2);
      const stepper = () => text(element, '[data-stepper] [role="status"]');
      expect(stepper()).toBe('1 of 2 s1, phone, dark');
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const asked = () => navigate.mock.calls.splice(0).map(([, extras]) => extras);
      const [previous, next] = element.querySelectorAll<HTMLButtonElement>('[data-stepper] button');
      expect(previous.getAttribute('aria-disabled')).toBe('true');
      previous.click();
      expect(asked()).toEqual([]);
      next.click();
      expect(asked()).toEqual([
        expect.objectContaining({
          queryParams: { path: shot(2), lines: null },
          replaceUrl: true,
        }),
      ]);

      const press = (
        key: string,
        target: Element = document.body,
        more: KeyboardEventInit = {},
      ) => {
        const event = new KeyboardEvent('keydown', {
          key,
          bubbles: true,
          cancelable: true,
          ...more,
        });
        target.dispatchEvent(event);
        return event.defaultPrevented;
      };
      document.body.append(element);
      const input = document.createElement('input');
      element.append(input);
      expect(press('ArrowRight', input)).toBe(false);
      expect(press('ArrowRight', document.body, { altKey: true })).toBe(false);
      expect(press('ArrowLeft')).toBe(false);
      expect(asked()).toEqual([]);
      expect(press('ArrowRight', next)).toBe(true);
      expect(asked()).toHaveLength(1);
      address({ files: 'screenshots', path: shot(2) });
      await steps(2);
      expect(stepper()).toBe('2 of 2 s2, phone, dark');
      expect(press('ArrowLeft')).toBe(true);
      expect(asked()[0]?.queryParams).toEqual({ path: shot(1), lines: null });
      element.remove();
      await rawReads();
    });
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
      http.expectOne(CHANGES).flush(fold());
      await shown.steps(2);
      http.expectOne(diffUrl('README.md')).flush(readmeDiff());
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
      const { element, step } = await render('package.json', '', {
        threads: [thread('manifest', { path: 'package.json' })],
      });
      http.expectOne(CHANGES).flush(foldWithManifest());
      http.expectOne(DEPENDENCIES).flush(dependencyChanges());
      await step();
      await step();
      expect(element.querySelector('app-release-dependency-changes')).not.toBeNull();
      expect(listed(element)).toEqual(['thread-manifest']);
      [...element.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Show the text diff')!
        .click();
      await step();
      // Nothing is listed while the patch is read.
      expect(ids(element)).toEqual([]);
      http.expectOne(diffUrl('package.json')).flush(readmeDiff());
      await step();
      expect(listed(element)).toEqual([]);
      expect(ids(under(element, 4))).toEqual(['thread-manifest']);
    });

    it('shows no threads and no buttons on a pin or inside one', async () => {
      const gitlink = PIN;
      const path = `${gitlink}/src/export.txt`;
      const { element, step, choosePath } = await render(path, '', {
        threads: [
          thread('inside', { path, lineStart: 1, lineEnd: 1 }),
          thread('pin', { path: gitlink }),
        ],
      });
      http.expectOne(CHANGES).flush(fold());
      await step();
      await step();
      http.expectOne(pinUrl(gitlink)).flush(pin());
      await step();
      await step();
      http
        .expectOne((req) => req.url.includes('/changes/submodule/diff'))
        .flush(addedInPinDiff('src/export.txt'));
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
      const changes = fold();
      http.expectOne(CHANGES).flush({ ...changes, mergedSha: OTHER_FOLD });
      await steps(2);
      http.expectOne(diffUrl('README.md')).flush(readmeDiff());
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
      changes.flush(fold());
      await steps(2);
      expect(note(element)).toBe('');
    });
  });
});
