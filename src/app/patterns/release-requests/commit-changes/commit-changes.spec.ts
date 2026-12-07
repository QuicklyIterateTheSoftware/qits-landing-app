import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client as artifactsClient } from '../../../api/artifacts/client.gen';
import { client as githostClient } from '../../../api/githost/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { goldenMaster, projectsGoldenMasters } from '../../../../testing/golden-masters';
import { CommitChangesView } from './commit-changes';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** A root commit (`parent` null) that adds one file, `src/export.txt`. */
const STATE = 'a released release request';
const REPO = projectsGoldenMasters.operation(STATE, 'listCommitChanges').params['repositoryId'];
const SHA: string = goldenMaster(STATE, 'listCommitChanges').commit;
const CHANGES = `/projects/api/repositories/${REPO}/commits/${SHA}/changes`;

describe('CommitChangesView', () => {
  let http: HttpTestingController;
  const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };

  beforeEach(() => {
    // jsdom has no object URLs.
    URL.createObjectURL = () => 'blob:1';
    URL.revokeObjectURL = () => undefined;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(githostClient),
        provideHeyApiClient(artifactsClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
  });

  async function render(parent?: string) {
    const fixture = TestBed.createComponent(CommitChangesView);
    fixture.componentRef.setInput('repoId', REPO);
    fixture.componentRef.setInput('sha', SHA);
    if (parent) fixture.componentRef.setInput('parent', parent);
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
    return { element: fixture.nativeElement as HTMLElement, step, steps };
  }

  it('shows an added image after only, read at the commit, and asks for no diff', async () => {
    const { element, step } = await render();
    // The recorded commit, its one added file renamed to an image.
    const changes = goldenMaster(STATE, 'listCommitChanges');
    changes.files[0].path = 'docs/shot.png';
    http.expectOne(CHANGES).flush(changes);
    await step();

    // A root commit has no parent, and an added image no before: one read, at the commit.
    const read = http.expectOne(
      `/githost/api/repositories/${REPO}/raw?rev=${SHA}&path=docs%2Fshot.png`,
    );
    http.expectNone((req) => req.url.includes('/diff'));
    read.flush(new Blob(['png'], { type: 'image/png' }));
    await step();
    await step();

    expect(element.querySelector('ui-diff-viewer')).toBeNull();
    const panes = [...element.querySelectorAll('ui-image-diff figure')];
    expect(panes.map((pane) => pane.querySelector('figcaption')?.textContent?.trim())).toEqual([
      'After',
    ]);
    expect(panes[0].querySelector('img')?.getAttribute('src')).toBe('blob:1');
    // A real image in git (older history) gets no baseline heading, and nothing from the store.
    expect(element.querySelector('h3')).toBeNull();
    http.expectNone((req) => req.url.startsWith('/artifacts/'));
  });

  it('reads a deleted image before at the parent the page names, as qits-projects names none', async () => {
    const parent = 'a'.repeat(40);
    const { element, step } = await render(parent);
    // qits-projects answers `parent` null when none is asked for, even for a commit that has one.
    const changes = goldenMaster(STATE, 'listCommitChanges');
    changes.parent = null;
    changes.files[0] = {
      ...changes.files[0],
      path: 'docs/shot.png',
      changeType: 'DELETED',
      oldSha: 'b'.repeat(40),
      newSha: null,
    };
    http.expectOne(CHANGES).flush(changes);
    await step();

    http
      .expectOne(`/githost/api/repositories/${REPO}/raw?rev=${parent}&path=docs%2Fshot.png`)
      .flush(new Blob(['png'], { type: 'image/png' }));
    await step();
    await step();

    const panes = [...element.querySelectorAll('ui-image-diff figure')];
    expect(panes.map((pane) => pane.querySelector('figcaption')?.textContent?.trim())).toEqual([
      'Before',
    ]);
    expect(panes[0].querySelector('img')?.getAttribute('src')).toBe('blob:1');
  });

  it('keeps the text diff for a file that is no image', async () => {
    const { element, step } = await render();
    http.expectOne(CHANGES).flush(goldenMaster(STATE, 'listCommitChanges'));
    await step();
    await step();
    http
      .expectOne(`/projects/api/repositories/${REPO}/commits/${SHA}/diff?path=src%2Fexport.txt`)
      .flush(goldenMaster(STATE, 'getCommitFileDiff'));
    await step();
    http.expectNone((req) => req.url.includes('/githost/'));
    expect(element.querySelector('ui-image-diff')).toBeNull();
  });

  describe('a screenshot baseline held as a store reference (qits-3013)', () => {
    const IMAGE = 'src/app/x/__screenshots__/x.browser.spec.ts/a-light-chromium-linux.png';
    const REF = `.baselines/${IMAGE}.ref`;
    const DIGEST = 'c'.repeat(64);
    const parent = 'a'.repeat(40);

    /** The recorded commit, its one file a deleted baseline reference. */
    function deletedBaseline() {
      const changes = goldenMaster(STATE, 'listCommitChanges');
      changes.parent = null;
      changes.files[0] = {
        ...changes.files[0],
        path: REF,
        changeType: 'DELETED',
        oldSha: 'b'.repeat(40),
        newSha: null,
      };
      return changes;
    }

    it('shows a deleted reference before only, its image read from the store', async () => {
      const { element, step, steps } = await render(parent);
      http.expectOne(CHANGES).flush(deletedBaseline());
      await step();

      const old = new Blob(['old baseline'], { type: 'image/png' });
      http
        .expectOne(
          `/githost/api/repositories/${REPO}/raw?rev=${parent}&path=${encodeURIComponent(REF)}`,
        )
        .flush(new Blob([`sha256:${DIGEST} ${old.size}\n`]));
      http.expectNone((req) => req.url.includes('/diff'));
      await steps(4);
      const blob = http.expectOne(`/artifacts/api/repositories/ci-baselines/blobs/${DIGEST}`);
      expect(blob.request.responseType).toBe('blob');
      blob.flush(old);
      await step();
      await step();

      const panes = [...element.querySelectorAll('ui-image-diff figure')];
      expect(panes.map((pane) => pane.querySelector('figcaption')?.textContent?.trim())).toEqual([
        'Before',
      ]);
      expect(panes[0].querySelector('img')?.getAttribute('src')).toBe('blob:1');
      expect(element.querySelector('h3')?.textContent?.trim()).toBe(IMAGE);
      expect(element.querySelector('h3 + p')?.textContent?.trim()).toBe(
        `Screenshot baseline from the artifact store; git holds its reference, ${REF}.`,
      );
      const row = element.querySelector('ui-change-list li button')!;
      expect(row.textContent?.replace(/\s+/g, ' ').trim()).toBe(`D ${IMAGE}`);
    });

    it('says a malformed reference is malformed, and asks the store for nothing', async () => {
      const { element, step, steps } = await render(parent);
      http.expectOne(CHANGES).flush(deletedBaseline());
      await step();
      http
        .expectOne(
          `/githost/api/repositories/${REPO}/raw?rev=${parent}&path=${encodeURIComponent(REF)}`,
        )
        .flush(new Blob(['version https://git-lfs.github.com/spec/v1\n']));
      await steps(4);

      http.expectNone((req) => req.url.startsWith('/artifacts/'));
      const pane = element.querySelector('ui-image-diff figure')!;
      expect(pane.querySelector('img')).toBeNull();
      expect(pane.querySelector('[role="status"]')?.textContent?.trim()).toBe(
        'The baseline reference at this revision is malformed, so its image cannot be shown.',
      );
    });
  });
});
