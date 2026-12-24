import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideHeyApiClient } from '../../api/githost/client/client.gen';
import { client as githostClient } from '../../api/githost/client.gen';
import { client as artifactsClient } from '../../api/artifacts/client.gen';
import { githostGoldenMasters } from '../../../testing/golden-masters';
import { rawImageKey, RawImages } from './raw-images';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** qits-githost's image state: a 1x1 PNG at `docs/screenshot.png`, its bytes base64 in `body`. */
const { params } = githostGoldenMasters.operation(
  'a repository with an image on main, asked for by its name',
  'getRaw',
);
const REPO = { project: params['projectSlug'], name: params['repoName'] };
const SHA = params['sha'];
const PATH = params['path'];
const PNG = new Blob([Uint8Array.from(atob(params['body']), (c) => c.charCodeAt(0))], {
  type: 'image/png',
});

/** A JSON error body, as the client hands it over: as a Blob, because the call asks for one. */
const errorBody = (body: object) => new Blob([JSON.stringify(body)], { type: 'application/json' });

describe('RawImages', () => {
  let http: HttpTestingController;
  let store: RawImages;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(githostClient),
        provideHeyApiClient(artifactsClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(RawImages);
  });

  afterEach(() => http.verify());

  /** The one raw read in flight, checked for its address and its Blob response type. */
  async function pending() {
    TestBed.tick();
    await settle();
    const request = http.expectOne((req) =>
      req.urlWithParams.startsWith(`/githost/api/repositories/${REPO.name}/raw?`),
    );
    const query = new URL(request.request.urlWithParams, 'http://githost').searchParams;
    expect(query.get('project')).toBe(REPO.project);
    expect(query.get('rev')).toBe(SHA);
    expect(query.get('path')).toBe(PATH);
    expect(request.request.responseType).toBe('blob');
    return request;
  }

  async function answered(key: string) {
    for (let i = 0; i < 10; i++) {
      TestBed.tick();
      const read = store.read(key);
      if (read?.status === 'loaded' || (read?.status === 'error' && read.reason !== 'too-large'))
        return read;
      if (read?.status === 'error' && read.size !== undefined) return read;
      await settle();
    }
    return store.read(key);
  }

  it('reads an image once per repository, commit and path, keyed by them', async () => {
    const key = store.image(REPO, SHA, PATH);
    TestBed.tick();
    expect(key).toBe(`${REPO.project}/${REPO.name}@${SHA}#${PATH}`);
    expect(rawImageKey(REPO, SHA, PATH)).toBe(key);
    expect(store.read(key)).toEqual({ status: 'loading' });
    (await pending()).flush(PNG);
    expect(await answered(key)).toEqual({ status: 'loaded', blob: PNG });

    store.image(REPO, SHA, PATH);
    await settle();
    http.expectNone(() => true);
  });

  it('reads a repository named by its id alone by the id, and holds two projects’ apart', async () => {
    const byId = store.image(params['repositoryId'], SHA, PATH);
    TestBed.tick();
    await settle();
    http
      .expectOne(
        `/githost/api/repositories/${params['repositoryId']}/raw?rev=${SHA}&path=${encodeURIComponent(PATH)}`,
      )
      .flush(PNG);
    expect(await answered(byId)).toEqual({ status: 'loaded', blob: PNG });
    expect(rawImageKey({ ...REPO, project: 'other' }, SHA, PATH)).not.toBe(
      rawImageKey(REPO, SHA, PATH),
    );
  });

  it('says a blob past the size cap is too large, with its size', async () => {
    const key = store.image(REPO, SHA, PATH);
    (await pending()).flush(errorBody({ error: 'too-large', size: 17825792 }), {
      status: 413,
      statusText: 'Content Too Large',
    });
    expect(await answered(key)).toEqual({ status: 'error', reason: 'too-large', size: 17825792 });
  });

  it('says a 404 is missing, and anything else failed', async () => {
    const key = store.image(REPO, SHA, PATH);
    (await pending()).flush(errorBody({ error: 'no-such-path' }), {
      status: 404,
      statusText: 'Not Found',
    });
    expect(await answered(key)).toEqual({ status: 'error', reason: 'missing' });

    // A failed read is read again when asked again.
    store.image(REPO, SHA, PATH);
    (await pending()).flush(null, { status: 500, statusText: 'Server Error' });
    expect(await answered(key)).toEqual({ status: 'error', reason: 'failed' });
  });

  it('draws a side with nothing to read as missing, and a held read as its side', async () => {
    expect(store.side(null)).toEqual({
      status: 'error',
      message: 'The image is not in the repository at this revision.',
    });
    store.image(REPO, SHA, PATH);
    (await pending()).flush(PNG);
    await answered(rawImageKey(REPO, SHA, PATH));
    expect(store.side({ repository: REPO, rev: SHA, path: PATH })).toEqual({
      status: 'loaded',
      blob: PNG,
    });
  });

  describe('a screenshot baseline held as a store reference (qits-3013)', () => {
    const REF = `.baselines/${PATH}.ref`;
    const DIGEST = '330cd821b065be158d5316ca02decbaed6f5534c0d0ab3cbcc75967834a2849f';
    const BLOB = `/artifacts/api/repositories/ci-baselines/blobs/${DIGEST}`;
    /** A reference as git holds it: one line naming the recorded PNG's digest and size. */
    const refText = (size = PNG.size) =>
      new Blob([`sha256:${DIGEST} ${size}\n`], { type: 'text/plain' });

    /** The reference's raw read in flight: its own path at the commit, as a Blob. */
    async function pendingRef() {
      TestBed.tick();
      await settle();
      const request = http.expectOne((req) =>
        req.urlWithParams.startsWith(`/githost/api/repositories/${REPO.name}/raw?`),
      );
      const query = new URL(request.request.urlWithParams, 'http://githost').searchParams;
      expect(query.get('rev')).toBe(SHA);
      expect(query.get('path')).toBe(REF);
      expect(request.request.responseType).toBe('blob');
      return request;
    }

    /** The side once it stops loading (or the last one seen). */
    async function sideOnceSettled() {
      const read = { repository: REPO, rev: SHA, path: REF };
      for (let i = 0; i < 10; i++) {
        TestBed.tick();
        const side = store.side(read);
        if (side.status !== 'loading') return side;
        await settle();
      }
      return store.side(read);
    }

    /** The blob read in flight, after the reference was read and parsed. */
    async function pendingBlob() {
      await sideOnceSettled();
      TestBed.tick();
      await settle();
      const request = http.expectOne(BLOB);
      expect(request.request.responseType).toBe('blob');
      return request;
    }

    it('reads the reference, then the image it names from the store', async () => {
      store.image(REPO, SHA, REF);
      expect(store.side({ repository: REPO, rev: SHA, path: REF })).toEqual({ status: 'loading' });
      (await pendingRef()).flush(refText());
      (await pendingBlob()).flush(PNG);
      expect(await sideOnceSettled()).toEqual({ status: 'loaded', blob: PNG });

      // Held: asking again reads nothing.
      store.image(REPO, SHA, REF);
      await settle();
      http.expectNone(() => true);
    });

    it('says a malformed reference is malformed, and reads no blob', async () => {
      store.image(REPO, SHA, REF);
      (await pendingRef()).flush(new Blob([`sha256:${DIGEST.toUpperCase()} 33\n`]));
      expect(await sideOnceSettled()).toEqual({
        status: 'error',
        message:
          'The baseline reference at this revision is malformed, so its image cannot be shown.',
      });
      await settle();
      http.expectNone(() => true);
    });

    it('says a blob the store does not hold is not in the store', async () => {
      store.image(REPO, SHA, REF);
      (await pendingRef()).flush(refText());
      (await pendingBlob()).flush(null, { status: 404, statusText: 'Not Found' });
      expect(await sideOnceSettled()).toEqual({
        status: 'error',
        message: 'The baseline image is not in the artifact store.',
      });
    });

    it('says a failed blob read could not be loaded, and reads it again when asked again', async () => {
      store.image(REPO, SHA, REF);
      (await pendingRef()).flush(refText());
      (await pendingBlob()).flush(null, { status: 500, statusText: 'Server Error' });
      expect(await sideOnceSettled()).toEqual({
        status: 'error',
        message: 'The image could not be loaded.',
      });
      store.image(REPO, SHA, REF);
      TestBed.tick();
      await settle();
      http.expectOne(BLOB).flush(PNG);
      expect(await sideOnceSettled()).toEqual({ status: 'loaded', blob: PNG });
    });

    it('refuses a blob whose size differs from its reference', async () => {
      store.image(REPO, SHA, REF);
      (await pendingRef()).flush(refText(PNG.size + 1));
      (await pendingBlob()).flush(PNG);
      expect(await sideOnceSettled()).toEqual({
        status: 'error',
        message: 'The stored baseline image does not match its reference.',
      });
    });

    it('says a reference not at the revision is missing, as for an image', async () => {
      store.image(REPO, SHA, REF);
      (await pendingRef()).flush(errorBody({ error: 'no-such-path' }), {
        status: 404,
        statusText: 'Not Found',
      });
      expect(await sideOnceSettled()).toEqual({
        status: 'error',
        message: 'The image is not in the repository at this revision.',
      });
    });
  });
});
