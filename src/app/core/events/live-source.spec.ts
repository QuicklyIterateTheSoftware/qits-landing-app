import { TestBed } from '@angular/core/testing';
import { QitsTokens } from '@qits/angular';
import { LIVE_SOURCE, provideLiveSource } from './live-source';

describe('provideLiveSource (qits-5566)', () => {
  // Built from parts: no token stands in a file.
  const first = ['a', 'token'].join('-');
  const second = ['another', 'token'].join('-');
  const URL = 'https://release.qits.example/release/api/live?project=qits';

  afterEach(() => vi.unstubAllGlobals());

  function source(answers: readonly Response[]) {
    const queue = [...answers];
    const asked: { url: string; bearer: string | null }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      asked.push({ url, bearer: new Headers(init.headers).get('authorization') });
      return queue.shift();
    });
    TestBed.configureTestingModule({
      providers: [
        provideLiveSource(),
        {
          provide: QitsTokens,
          useValue: { accessToken: async () => first, retryToken: async () => second },
        },
      ],
    });
    const opened = TestBed.inject(LIVE_SOURCE)(URL)!;
    const ended = new Promise<void>((resolve) => (opened.onerror = () => resolve()));
    return { opened, asked, ended };
  }

  it('sends the bearer in a header, never in the URL, a new one after a 401, and says the status', async () => {
    const { opened, asked, ended } = source([
      new Response(null, { status: 401 }),
      new Response(null, { status: 404 }),
    ]);
    await ended;
    expect(asked.map(({ bearer }) => bearer)).toEqual([`Bearer ${first}`, `Bearer ${second}`]);
    expect(asked.every(({ url }) => !url.includes(first) && !url.includes(second))).toBe(true);
    expect(opened.readyState).toBe(2);
    expect(opened.refused).toBe(404);
  });

  it('names no status for a stream that ended', async () => {
    const { opened, ended } = source([new Response('data:{"kind":"ready"}\n\n')]);
    const heard: string[] = [];
    opened.onmessage = ({ data }) => heard.push(data);
    await ended;
    opened.close();
    expect(heard).toEqual(['{"kind":"ready"}']);
    expect(opened.refused).toBeUndefined();
  });

  it('is no stream where nothing provides it', () => {
    TestBed.configureTestingModule({});
    expect(TestBed.inject(LIVE_SOURCE)(URL)).toBeNull();
  });
});
