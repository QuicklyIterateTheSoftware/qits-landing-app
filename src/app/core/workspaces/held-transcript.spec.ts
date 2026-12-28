import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { CommandLogLine } from '../../api/workspace-daemon';
import { client as workspaceDaemonClient } from '../../api/workspace-daemon/client.gen';
import { provideHeyApiClient } from '../../api/workspace-daemon/client/client.gen';
import type { CommandTranscript } from './agent-chat.consumes';
import { AGENT_TRANSCRIPT } from './agent-chat.operations';
import { agentRoute } from './agent-proxy';
import { HeldTranscript } from './held-transcript';

const line = (sequence: number, content = `line ${sequence}`): CommandLogLine => ({
  sequence,
  channel: 'TRANSCRIPT',
  content,
  timestamp: '2026-01-01T00:00:00Z',
});
const contents = (held: Pick<CommandTranscript, 'lines'>) => held.lines.map((l) => l.content);

describe('HeldTranscript', () => {
  let held: HeldTranscript;
  const take = (answer: CommandTranscript) => held.answer(held.ask(), answer);

  beforeEach(() => {
    held = new HeldTranscript();
  });

  it('asks without a cursor first, then with the last answer’s', () => {
    expect(held.ask().cursor).toBeUndefined();
    take({ lines: [line(1)], cursor: 'a', reset: true });
    expect(held.ask().cursor).toBe('a');
    take({ lines: [], cursor: 'b', reset: false });
    expect(held.ask().cursor).toBe('b');
  });

  it('reset true: the answer takes the lines’ place', () => {
    take({ lines: [line(1), line(2)], cursor: 'a', reset: true });
    // Numbered anew: the same sequence is another line.
    const now = take({ lines: [line(1, 'other')], cursor: 'b', reset: true });
    expect(contents(now)).toEqual(['other']);
  });

  it('reset true without a line empties it', () => {
    take({ lines: [line(1)], cursor: 'a', reset: true });
    expect(take({ lines: [], cursor: 'b', reset: true }).lines).toEqual([]);
  });

  it('reset false with lines: they are added', () => {
    const before = take({ lines: [line(1)], cursor: 'a', reset: true });
    const now = take({ lines: [line(2), line(3)], cursor: 'b', reset: false });
    expect(contents(now)).toEqual(['line 1', 'line 2', 'line 3']);
    expect(contents(before)).toEqual(['line 1']);
  });

  it('reset false without lines: the very same value', () => {
    const before = take({ lines: [line(1)], cursor: 'a', reset: true });
    const now = take({ lines: [], cursor: 'a', reset: false });
    expect(now).toBe(before);
    expect(now.lines).toBe(before.lines);
  });

  it('no reset, an old daemon: everything is replaced, and no cursor is sent', () => {
    take({ lines: [line(1)] });
    expect(held.ask().cursor).toBeUndefined();
    expect(contents(take({ lines: [line(1), line(2)] }))).toEqual(['line 1', 'line 2']);
  });

  it('no reset after a new daemon’s answers drops the cursor', () => {
    take({ lines: [line(1)], cursor: 'a', reset: true });
    expect(contents(take({ lines: [line(5)] }))).toEqual(['line 5']);
    expect(held.ask().cursor).toBeUndefined();
  });

  it('puts a later line with a lower sequence where a full read has it', () => {
    take({ lines: [line(100), line(101)], cursor: 'a', reset: true });
    const now = take({ lines: [line(102), line(7, 'error')], cursor: 'b', reset: false });
    expect(contents(now)).toEqual(['error', 'line 100', 'line 101', 'line 102']);
  });

  it('puts a full answer in order', () => {
    expect(contents(take({ lines: [line(2), line(1)], reset: true }))).toEqual([
      'line 1',
      'line 2',
    ]);
  });

  it('drops an answer that comes after a newer one', () => {
    take({ lines: [line(1)], cursor: 'a', reset: true });
    const older = held.ask();
    const newer = held.ask();
    const now = held.answer(newer, { lines: [line(2)], cursor: 'b', reset: false });
    expect(held.answer(older, { lines: [line(2)], cursor: 'b', reset: false })).toBe(now);
    expect(contents(now)).toEqual(['line 1', 'line 2']);
    expect(held.ask().cursor).toBe('b');
  });

  it('drops the second of two answers to one cursor, in the order they were asked', () => {
    take({ lines: [line(1)], cursor: 'a', reset: true });
    const first = held.ask();
    const second = held.ask();
    const now = held.answer(first, { lines: [line(2)], cursor: 'b', reset: false });
    expect(held.answer(second, { lines: [line(2)], cursor: 'b', reset: false })).toBe(now);
  });

  it('drops an old daemon’s answer that comes after a newer one', () => {
    const older = held.ask();
    const newer = held.ask();
    held.answer(newer, { lines: [line(1), line(2)] });
    expect(contents(held.answer(older, { lines: [line(1)] }))).toEqual(['line 1', 'line 2']);
  });
});

describe('AGENT_TRANSCRIPT', () => {
  const ORIGIN = 'https://workspaces.qits.example';
  let http: HttpTestingController;
  let held: HeldTranscript;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspaceDaemonClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    held = new HeldTranscript();
  });

  afterEach(() => http.verify());

  const tick = () => new Promise((resolve) => setTimeout(resolve));
  const read = (channel: 'TRANSCRIPT' | 'OUTPUT' = 'TRANSCRIPT') =>
    AGENT_TRANSCRIPT.fetch({ ...agentRoute(ORIGIN, 'a1', 'log'), query: { channel }, held });

  async function request(query: string) {
    await tick();
    return http.expectOne(`${ORIGIN}/workspaces/agent/a1/log?${query}`);
  }

  async function begin() {
    const first = read();
    (await request('channel=TRANSCRIPT')).flush({ lines: [line(1)], cursor: 'a', reset: true });
    return first;
  }

  it('sends the cursor and the channel with each later read, and gives all lines', async () => {
    await begin();
    const second = read();
    (await request('channel=TRANSCRIPT&cursor=a')).flush({
      lines: [line(2)],
      cursor: 'b',
      reset: false,
    });
    expect((await second).data?.lines.map((l) => l.content)).toEqual(['line 1', 'line 2']);
  });

  it.each([404, 409, 502, 503])('keeps lines and cursor when a read fails (%i)', async (status) => {
    const before = await begin();
    const failed = read();
    (await request('channel=TRANSCRIPT&cursor=a')).flush(null, { status, statusText: 'No' });
    expect((await failed).data).toBeUndefined();
    const next = read();
    (await request('channel=TRANSCRIPT&cursor=a')).flush({ lines: [], cursor: 'a', reset: false });
    expect((await next).data).toBe(before.data);
  });

  it('reads everything at once when the daemon refuses the cursor', async () => {
    await begin();
    const again = read();
    (await request('channel=TRANSCRIPT&cursor=a')).flush(null, { status: 400, statusText: 'No' });
    (await request('channel=TRANSCRIPT')).flush({ lines: [line(9)], cursor: 'c', reset: true });
    expect((await again).data?.lines.map((l) => l.content)).toEqual(['line 9']);
    expect(held.ask().cursor).toBe('c');
  });

  it('does not repeat a refused read that had no cursor', async () => {
    const refused = read();
    (await request('channel=TRANSCRIPT')).flush(null, { status: 400, statusText: 'No' });
    expect((await refused).response?.status).toBe(400);
  });
});
