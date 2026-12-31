import { releaseUrl } from '../../../../testing/release-url';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { commands, page } from 'vitest/browser';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import type { ReviewThread, ReviewThreads } from '$core/release-requests/release-threads.consumes';
import { provideWorkReferences } from '$core/work/work-briefs';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import {
  projectReleaseRequests,
  releaseRequestAnswer,
} from '../../../../testing/browser/release-requests';
import { resourceStub } from '../../../../testing/resource-stub';
import { ReleaseChangesView } from './release-changes';

/**
 * Screenshots of review threads on a file of the Changes tab (qits-3668). The files and the patch
 * are recordings, answered as they are. The threads come in as an input, as the page hands them in:
 * qits-release's recorded thread, moved onto the recorded `package.json`, because no recording holds a
 * thread on the lines of a recorded diff, nor an outdated one.
 */

const BUMP = 'a release request carrying a dependency bump';
const THREADED = 'a release request with a review thread';

describe('ReleaseChangesView (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: of(convertToParamMap({ path: 'package.json' })) },
        },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        provideWorkReferences(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /** package.json's diff in a tab `width` wide, with the recorded thread at each of `anchors`. */
  async function render(width: number, anchors: Partial<NonNullable<ReviewThread['anchor']>>[]) {
    await page.viewport(width, 900);
    const { request } = await releaseRequestAnswer('awaitingApproval');
    const recorded: ReviewThreads = await goldenMaster(
      THREADED,
      'listReleaseRequestThreads',
      'qits-release',
    );
    const [thread] = recorded.threads ?? [];
    const recordedAnchor = thread.anchor;
    if (!recordedAnchor) throw new Error('The recorded thread is on no lines.');
    const threads = anchors.map((anchor, n) => ({
      ...thread,
      id: `${thread.id}-${n}`,
      anchor: { ...recordedAnchor, path: 'package.json', ...anchor },
    }));
    const fixture = TestBed.createComponent(ReleaseChangesView);
    fixture.componentRef.setInput('request', request);
    fixture.componentRef.setInput('threads', resourceStub<ReviewThreads>({ threads }));
    const element = fixture.nativeElement as HTMLElement;
    element.style.padding = '0.5rem';
    const settled = async () => {
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
    };
    await settled();
    const at = (tail: string, query?: Record<string, string>) => releaseUrl(request, tail, query);
    for (const read of http.match('/release/api/release-requests')) {
      read.flush(await projectReleaseRequests('none'));
    }
    http.expectOne(at('/dependency-changes')).flush(null, { status: 404, statusText: 'Not Found' });
    http
      .expectOne(at('/changes'))
      .flush(await goldenMaster(BUMP, 'listReleaseRequestChanges', 'qits-release'));
    await settled();
    await settled();
    http
      .expectOne(at('/changes/diff', { path: 'package.json' }))
      .flush(await goldenMaster(BUMP, 'getReleaseRequestChangeDiff', 'qits-release'));
    await settled();
    return { frame: page.elementLocator(element), settled };
  }

  for (const [size, width] of [
    ['desktop', 1000],
    ['phone', 390],
  ] as const) {
    it(`draws a thread under its lines and the box after it (${size})`, async () => {
      const { frame, settled } = await render(width, [{ lineStart: 3, lineEnd: 4 }]);
      await frame.getByRole('button', { name: 'Comment on line 3' }).click();
      await expect
        .element(frame.getByRole('textbox', { name: 'Comment on package.json:3' }))
        .toHaveFocus();
      await frame.getByRole('button', { name: 'Comment on line 4' }).click();
      await commands.parkPointer();
      await settled();
      const thread = frame.getByRole('article', { name: 'Thread at package.json:3-4' });
      await expect.element(thread).toBeVisible();
      await expect
        .element(frame.getByRole('textbox', { name: 'Comment on package.json:3-4' }))
        .toBeVisible();
      await expect.element(frame).toMatchScreenshot(`inline-${size}`, { kind: 'DATA' });
    });
  }

  it('lists above the diff the threads it cannot place in it', async () => {
    const { frame } = await render(1000, [
      { lineStart: 1, lineEnd: 1 },
      { lineStart: 2, lineEnd: 3, outdated: true },
      { lineStart: 40, lineEnd: 41 },
    ]);
    const list = frame.getByRole('region', { name: 'Comments on this file outside the diff' });
    expect(list.getByRole('article').elements()).toHaveLength(2);
    await expect.element(list.getByText('outdated')).toBeVisible();
    await expect.element(frame).toMatchScreenshot('listed', { kind: 'DATA' });
  });
});
