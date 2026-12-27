import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client as artifactsClient } from '../../../api/artifacts/client.gen';
import { client as githostClient } from '../../../api/githost/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as projectsClient } from '../../../api/projects/client.gen';
import {
  githostGoldenMaster as goldenMaster,
  githostGoldenMasters,
} from '../../../../testing/golden-masters';
import { CommitChangesView } from './commit-changes';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/**
 * The githost's recording of a commit (qits-3387): `pom.xml` modified and `src/Feature.java` added
 * against its first parent, which the answer names.
 */
const STATE = 'a repository with a branch off main, asked for by its name';
const ASKED = githostGoldenMasters.operation(STATE, 'listCommitChanges').params;
const REPO = ASKED['repoName'];
const PROJECT = ASKED['projectSlug'];
const SHA: string = goldenMaster(STATE, 'listCommitChanges').commit;
const PARENT: string = goldenMaster(STATE, 'listCommitChanges').parent;
const CHANGES = `/githost/api/repositories/${REPO}/commits/${SHA}/changes?project=${PROJECT}`;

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
    fixture.componentRef.setInput('repository', { project: PROJECT, name: REPO });
    fixture.componentRef.setInput('sha', SHA);
    if (parent) fixture.componentRef.setInput('parent', parent);
    fixture.detectChanges();
    await settle();
    const step = async () => {
      fixture.detectChanges();
      await settle();
      // The generated client asks for the bearer first, which takes one more turn.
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
    // The recorded commit, its added file renamed to an image and listed first.
    const changes = goldenMaster(STATE, 'listCommitChanges');
    changes.files = [{ ...changes.files[1], path: 'docs/shot.png' }];
    http.expectOne(CHANGES).flush(changes);
    await step();

    // An added image has no before: one read, at the commit.
    const read = http.expectOne(
      `/githost/api/repositories/${REPO}/raw?project=${PROJECT}&rev=${SHA}&path=docs%2Fshot.png`,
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

  it('reads a deleted image before at the parent the answer names', async () => {
    const { element, step } = await render('a'.repeat(40));
    const changes = goldenMaster(STATE, 'listCommitChanges');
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
      .expectOne(
        `/githost/api/repositories/${REPO}/raw?project=${PROJECT}&rev=${PARENT}&path=docs%2Fshot.png`,
      )
      .flush(new Blob(['png'], { type: 'image/png' }));
    await step();
    await step();

    const panes = [...element.querySelectorAll('ui-image-diff figure')];
    expect(panes.map((pane) => pane.querySelector('figcaption')?.textContent?.trim())).toEqual([
      'Before',
    ]);
    expect(panes[0].querySelector('img')?.getAttribute('src')).toBe('blob:1');
  });

  it('reads a deleted image before at the parent the page names, when the answer names none', async () => {
    const parent = 'a'.repeat(40);
    const { step } = await render(parent);
    const changes = goldenMaster(STATE, 'listCommitChanges');
    changes.parent = null;
    changes.files = [
      { ...changes.files[0], path: 'docs/shot.png', changeType: 'DELETED', newSha: null },
    ];
    http.expectOne(CHANGES).flush(changes);
    await step();

    http
      .expectOne(
        `/githost/api/repositories/${REPO}/raw?project=${PROJECT}&rev=${parent}&path=docs%2Fshot.png`,
      )
      .flush(new Blob(['png'], { type: 'image/png' }));
    await step();
  });

  it('keeps the text diff for a file that is no image', async () => {
    const { element, step } = await render();
    http.expectOne(CHANGES).flush(goldenMaster(STATE, 'listCommitChanges'));
    await step();
    await step();
    http
      .expectOne(
        `/githost/api/repositories/${REPO}/commits/${SHA}/diff?project=${PROJECT}&path=pom.xml`,
      )
      .flush(goldenMaster(STATE, 'getCommitFileDiff'));
    await step();
    http.expectNone((req) => req.url.includes('/raw'));
    expect(element.querySelector('ui-image-diff')).toBeNull();
    expect(element.querySelector('ui-diff-viewer')?.textContent).toContain('1.1.0');
    expect(element.querySelector('[data-truncated]')?.classList.contains('hidden')).toBe(true);
    expect(element.querySelector('[data-diff-truncated]')?.classList.contains('hidden')).toBe(true);
  });

  it('says a commit with no files changes none', async () => {
    const { element, step } = await render();
    const changes = goldenMaster(STATE, 'listCommitChanges');
    changes.files = [];
    changes.total = 0;
    http.expectOne(CHANGES).flush(changes);
    await step();
    http.expectNone((req) => req.url.includes('/diff'));
    expect(element.textContent).toContain('This commit changes no files');
  });

  it('says a cut list is cut, and a patch over 1 MiB is not shown', async () => {
    const { element, step } = await render();
    const changes = goldenMaster(STATE, 'listCommitChanges');
    changes.truncated = true;
    changes.total = 2400;
    http.expectOne(CHANGES).flush(changes);
    await step();
    await step();
    const diff = goldenMaster(STATE, 'getCommitFileDiff');
    http
      .expectOne(
        `/githost/api/repositories/${REPO}/commits/${SHA}/diff?project=${PROJECT}&path=pom.xml`,
      )
      .flush({ ...diff, diff: '', truncated: true });
    await step();
    const cut = element.querySelector('[data-truncated]')!;
    expect(cut.classList.contains('hidden')).toBe(false);
    expect(cut.textContent?.trim()).toBe('The list was cut: 2 of 2400 files are shown.');
    const big = element.querySelector('[data-diff-truncated]')!;
    expect(big.classList.contains('hidden')).toBe(false);
    expect(big.textContent?.trim()).toBe(
      'This patch is over 1 MiB, so the git host does not show it.',
    );
  });

  it('says why the githost refused the commit, in words', async () => {
    const { element, step } = await render();
    http
      .expectOne(CHANGES)
      .flush(
        { error: 'no-such-rev', detail: 'no commit abc' },
        { status: 404, statusText: 'Not Found' },
      );
    await step();
    const refusal = element.querySelector('[data-refusal]')!;
    expect(refusal.classList.contains('hidden')).toBe(false);
    expect(refusal.textContent?.trim()).toBe(
      'This commit’s files could not be read. The git host has no such branch, tag or commit. No commit abc.',
    );
  });

  it('says why the githost refused a file’s patch', async () => {
    const { element, step } = await render();
    http.expectOne(CHANGES).flush(goldenMaster(STATE, 'listCommitChanges'));
    await step();
    await step();
    http
      .expectOne(
        `/githost/api/repositories/${REPO}/commits/${SHA}/diff?project=${PROJECT}&path=pom.xml`,
      )
      .flush({ error: 'no-such-repository' }, { status: 404, statusText: 'Not Found' });
    await step();
    expect(element.querySelector('[data-diff-refusal]')?.textContent?.trim()).toBe(
      'This file’s patch could not be read. The git host has no such repository.',
    );
  });

  describe('a screenshot baseline held as a store reference (qits-3013)', () => {
    const IMAGE = 'src/app/x/__screenshots__/x.browser.spec.ts/a-light-chromium-linux.png';
    const REF = `.baselines/${IMAGE}.ref`;
    const DIGEST = 'c'.repeat(64);
    const parent = 'a'.repeat(40);

    /** The recorded commit, its one file a deleted baseline reference. */
    function deletedBaseline(path = REF) {
      const changes = goldenMaster(STATE, 'listCommitChanges');
      changes.parent = null;
      changes.files[0] = {
        ...changes.files[0],
        path,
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
          `/githost/api/repositories/${REPO}/raw?project=${PROJECT}&rev=${parent}&path=${encodeURIComponent(REF)}`,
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
        `Baseline from the artifact store; git holds its reference, ${REF}.`,
      );
      const row = element.querySelector('ui-change-list li button')!;
      expect(row.textContent?.replace(/\s+/g, ' ').trim()).toBe(`D ${IMAGE}`);
    });

    it('shows a deleted frozen page before only, drawn as the page (qits-5501)', async () => {
      const path = '.baselines/src/testing/browser/freezes/x.browser.spec.ts/a-light.html.ref';
      const { element, step, steps } = await render(parent);
      http.expectOne(CHANGES).flush(deletedBaseline(path));
      await step();
      const old = new Blob(['<p>old</p>'], { type: 'text/html' });
      http
        .expectOne((req) => req.urlWithParams.endsWith(encodeURIComponent(path)))
        .flush(new Blob([`sha256:${DIGEST} ${old.size}\n`]));
      await steps(4);
      http.expectOne(`/artifacts/api/repositories/ci-baselines/blobs/${DIGEST}`).flush(old);
      await steps(4);
      const frames = [...element.querySelectorAll('ui-image-diff figure iframe')];
      expect(frames.map((frame) => frame.getAttribute('srcdoc'))).toEqual(['<p>old</p>']);
      expect(element.querySelector('ui-diff-viewer')).toBeNull();
    });

    it('says a malformed reference is malformed, and asks the store for nothing', async () => {
      const { element, step, steps } = await render(parent);
      http.expectOne(CHANGES).flush(deletedBaseline());
      await step();
      http
        .expectOne(
          `/githost/api/repositories/${REPO}/raw?project=${PROJECT}&rev=${parent}&path=${encodeURIComponent(REF)}`,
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
