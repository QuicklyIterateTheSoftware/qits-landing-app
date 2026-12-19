import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { ContractsSite } from '$core/ui-builder/contracts-catalog';
import type { GoldenIndex } from '$core/ui-builder/golden-masters';
import { provideHeyApiClient } from '../../api/artifacts/client/client.gen';
import { client as artifactsClient } from '../../api/artifacts/client.gen';
import {
  artifactsGoldenMasters,
  goldenMaster,
  projectsGoldenIndex,
} from '../../../testing/golden-masters';
import { ContractsBundles } from './contracts-bundles';

/** The generated client builds its request after a few awaits; let them run, and the effects. */
const settle = async () => {
  TestBed.tick();
  await new Promise((resolve) => setTimeout(resolve));
  TestBed.tick();
  await new Promise((resolve) => setTimeout(resolve));
};

/** Each test reads its own version, as the module-wide cache the reads once had asked. */
let version = 0;
const site = (): ContractsSite => ({
  site: '@contracts/qits-projects',
  version: `2026.1.${++version}`,
  repository: 'qits-projects-service',
});
/** `path` in the site's `golden-masters/`, the site and the file path each one encoded segment. */
const base = (s: ContractsSite, path: string) =>
  `/artifacts/docs/docs/${encodeURIComponent(s.site)}/-/${s.version}/${encodeURIComponent(`golden-masters/${path}`)}`;

/** `path` of the site's version, the site and the file path each one encoded segment. */
const fileUrl = (s: ContractsSite, path: string) =>
  `/artifacts/docs/docs/${encodeURIComponent(s.site)}/-/${s.version}/${encodeURIComponent(path)}`;

/** qits-projects' published index, as its golden-masters package carries it. */
const INDEX = projectsGoldenIndex<GoldenIndex>();
const EXISTS = INDEX.states!.find((s) => s.slug === 'a-project-exists')!;
const LIST = EXISTS.operations.find((op) => op.operationId === 'listProjects')!;
const IMAGE = INDEX.states!.flatMap((s) => s.operations).find((op) => op.file === null)!;

describe('ContractsBundles', () => {
  let http: HttpTestingController;
  let store: ContractsBundles;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(artifactsClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(ContractsBundles);
  });

  afterEach(() => http.verify());

  it('reads the index once, and holds it', async () => {
    const s = site();
    store.readIndex(s);
    expect(store.indexRead(s)).toEqual({ status: 'loading' });
    await settle();
    http.expectOne(base(s, `index.json`)).flush(INDEX);
    await settle();
    const read = store.indexRead(s);
    expect(read?.status).toBe('loaded');
    expect(read?.status === 'loaded' && read.index.provider).toBe('qits-projects');
    expect(read?.status === 'loaded' && read.index.states).toHaveLength(INDEX.states!.length);
    store.readIndex(s);
    await settle();
    http.expectNone(base(s, `index.json`));
  });

  it('takes a missing index as no golden masters, and does not read it again', async () => {
    const s = site();
    store.readIndex(s);
    await settle();
    http.expectOne(base(s, `index.json`)).flush(null, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(store.indexRead(s)).toEqual({ status: 'none' });
    store.readIndex(s);
    await settle();
    http.expectNone(base(s, `index.json`));
  });

  it('marks an unreadable index, or a file that is not one, and reads again when asked', async () => {
    const s = site();
    store.readIndex(s);
    await settle();
    http.expectOne(base(s, `index.json`)).flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(store.indexRead(s)).toEqual({ status: 'error' });

    store.readIndex(s);
    await settle();
    // A JSON file that is not an index: qits-projects’ recorded project list.
    http.expectOne(base(s, `index.json`)).flush(goldenMaster('a project exists', 'listProjects'));
    await settle();
    expect(store.indexRead(s)).toEqual({ status: 'error' });
  });

  it('reads a recorded response lazily and pretty-prints it', async () => {
    const s = site();
    const body = goldenMaster('a project exists', 'listProjects');
    store.readRecording(s, LIST);
    expect(store.recordingRead(s, LIST)).toEqual({ status: 'loading' });
    await settle();
    http.expectOne(base(s, `${LIST.file}`)).flush(body);
    await settle();
    expect(store.recordingRead(s, LIST)).toEqual({
      status: 'loaded',
      json: JSON.stringify(body, null, 2),
    });
  });

  it('reads nothing for a byte answer the index records no file for', () => {
    const s = site();
    expect(IMAGE.file).toBeNull();
    store.readRecording(s, IMAGE);
    expect(store.recordingRead(s, IMAGE)).toEqual({ status: 'none' });
  });

  it('never reads a file outside the index’s tree', async () => {
    const s = site();
    const outside = { ...LIST, file: '../entities.json' };
    store.readRecording(s, outside);
    await settle();
    expect(store.recordingRead(s, outside)).toEqual({ status: 'error' });
  });

  it('reads the excluded block of contracts.json', async () => {
    const s = site();
    store.readSummary(s);
    expect(store.summaryRead(s)).toEqual({ status: 'loading' });
    await settle();
    http
      .expectOne(fileUrl(s, 'contracts.json'))
      .flush(artifactsGoldenMasters.body('a contracts site with excluded calls', 'getDocsFile'));
    await settle();
    const read = store.summaryRead(s);
    expect(read?.status === 'loaded' && read.summary.callSites).toBe(4);
    expect(read?.status === 'loaded' && read.summary.mirror).toHaveLength(2);
  });

  it('takes a missing contracts.json as none, and a file that is not an object as an error', async () => {
    const missing = site();
    store.readSummary(missing);
    await settle();
    http
      .expectOne(fileUrl(missing, 'contracts.json'))
      .flush(null, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(store.summaryRead(missing)).toEqual({ status: 'none' });

    const odd = site();
    store.readSummary(odd);
    await settle();
    http.expectOne(fileUrl(odd, 'contracts.json')).flush([1, 2]);
    await settle();
    expect(store.summaryRead(odd)).toEqual({ status: 'error' });
  });

  it('reads excluded-calls.json, a 404 as none and a failure as an error read again', async () => {
    const s = site();
    store.readExcluded(s);
    await settle();
    http
      .expectOne(fileUrl(s, 'excluded-calls.json'))
      .flush(
        artifactsGoldenMasters.body(
          'a contracts site with an excluded-calls report',
          'getDocsFile',
        ),
      );
    await settle();
    const read = store.excludedRead(s);
    expect(read?.status === 'loaded' && read.report.guard).toBe('go');
    expect(read?.status === 'loaded' && read.report.excluded).toHaveLength(4);

    const missing = site();
    store.readExcluded(missing);
    await settle();
    http
      .expectOne(fileUrl(missing, 'excluded-calls.json'))
      .flush(null, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(store.excludedRead(missing)).toEqual({ status: 'none' });

    const failed = site();
    store.readExcluded(failed);
    await settle();
    http
      .expectOne(fileUrl(failed, 'excluded-calls.json'))
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(store.excludedRead(failed)).toEqual({ status: 'error' });
    store.readExcluded(failed);
    await settle();
    http.expectOne(fileUrl(failed, 'excluded-calls.json')).flush({ excluded: [] });
    await settle();
    expect(store.excludedRead(failed)).toEqual({
      status: 'loaded',
      report: { repository: null, guard: null, excluded: [] },
    });
  });
});
