import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';
import { client as togglesClient } from '../../api/toggles/client.gen';
import { provideHeyApiClient } from '../../api/toggles/client/client.gen';
import {
  GITHOST_GO_API_READS,
  githostReadsInterceptor,
  TOGGLE_ANSWER_MS,
  TOGGLE_TIMEOUT_MS,
} from './githost-reads';

const GITHOST = 'https://githost.qits.example';
const GO = 'https://githost-go.qits.example';
const TOGGLES = 'https://toggles.qits.example';
const TOGGLE_URL = `${TOGGLES}/toggles/api/toggle/${GITHOST_GO_API_READS}/boolean`;
const READ = `${GITHOST}/githost/api/repositories/r1/tree?rev=main`;

/** qits-3151: githost reads follow `githost-go-api-reads`; off, failed or slow is today's githost. */
describe('githostReadsInterceptor', () => {
  let http: HttpTestingController;
  let client: HttpClient;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([githostReadsInterceptor])),
        provideHttpClientTesting(),
        provideHeyApiClient(togglesClient),
        provideTestPlatformOrigins({ githost: GITHOST, 'githost-go': GO, toggles: TOGGLES }),
      ],
    });
    togglesClient.setConfig({ baseUrl: TOGGLES });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
  });

  afterEach(() => {
    vi.useRealTimers();
    togglesClient.setConfig({ baseUrl: '' });
    http.verify();
  });

  const settle = () => new Promise((resolve) => setTimeout(resolve));

  /** Sends `url`, answers the toggle read with `answer`, and gives the URL the read went to. */
  async function readWith(
    answer: (toggle: ReturnType<HttpTestingController['expectOne']>) => void,
  ) {
    const done = firstValueFrom(client.get(READ));
    await settle();
    answer(http.expectOne(TOGGLE_URL));
    await settle();
    const sent = http.expectOne(() => true);
    const url = sent.request.url;
    sent.flush({});
    await done;
    return url;
  }

  it("reads today's githost while the toggle is off", async () => {
    expect(await readWith((t) => t.flush(false))).toBe(READ);
  });

  it('reads the Go githost while the toggle is on', async () => {
    expect(await readWith((t) => t.flush(true))).toBe(
      `${GO}/githost/api/repositories/r1/tree?rev=main`,
    );
  });

  it("reads today's githost when the toggle read fails", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await readWith((t) => t.flush('no', { status: 500, statusText: 'boom' }))).toBe(READ);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("reads today's githost when the toggle read errors on the network", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await readWith((t) => t.error(new ProgressEvent('error')))).toBe(READ);
  });

  it("reads today's githost when the toggle read does not answer in time", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.useFakeTimers();
    const done = firstValueFrom(client.get(READ));
    await vi.advanceTimersByTimeAsync(0);
    const toggle = http.expectOne(TOGGLE_URL);
    await vi.advanceTimersByTimeAsync(TOGGLE_TIMEOUT_MS);
    const sent = http.expectOne(READ);
    sent.flush({});
    await done;
    expect(toggle.cancelled).toBe(false);
    toggle.flush(true);
  });

  it('uses one answer for a short while, then reads the toggle again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    expect(await readWith((t) => t.flush(true))).toBe(
      `${GO}/githost/api/repositories/r1/tree?rev=main`,
    );
    const again = firstValueFrom(client.get(READ));
    await settle();
    http.expectNone(TOGGLE_URL);
    http.expectOne(`${GO}/githost/api/repositories/r1/tree?rev=main`).flush({});
    await again;
    vi.setSystemTime(Date.now() + TOGGLE_ANSWER_MS);
    expect(await readWith((t) => t.flush(false))).toBe(READ);
  });

  it('leaves other calls and githost writes alone', async () => {
    const other = firstValueFrom(client.get(`${TOGGLES}/toggles/api/toggles`));
    const write = firstValueFrom(client.post(`${GITHOST}/githost/api/x`, {}));
    await settle();
    http.expectOne(`${TOGGLES}/toggles/api/toggles`).flush([]);
    http.expectOne(`${GITHOST}/githost/api/x`).flush({});
    await Promise.all([other, write]);
  });
});
