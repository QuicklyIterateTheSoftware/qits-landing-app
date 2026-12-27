import { EDGE_NOW, PUBLIC_EDGES } from '../../../testing/public-edge';
import type { PublicPath } from './deployments.consumes';
import {
  byHost,
  countOf,
  differences,
  edgeStatement,
  pathSentence,
  pathState,
  rateOf,
} from './public-edge';

const at = (path: string): PublicPath =>
  PUBLIC_EDGES.differing.paths.find((each) => each.path === path)!;

describe('the public edge in words', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: EDGE_NOW }));
  afterEach(() => vi.useRealTimers());

  it.each([
    ['/join', 'live', 'Live since 24 Dec 2026 08:01:10Z (1d ago).'],
    ['/hooks', 'down', 'Down since 25 Dec 2026 09:46:00Z (14m ago): it is declared'],
    ['/old', 'undeclared', 'Served since 25 Dec 2026 09:30:00Z (30m ago), but no deployed'],
    ['/taken', 'not public', 'Its application does not have the path: another one has it'],
  ])('%s is %s', (path, state, sentence) => {
    expect(pathState(at(path), true)).toBe(state);
    expect(pathSentence(at(path), true)).toContain(sentence);
  });

  it('says that a path its application does not have is still served', () => {
    const path = { ...at('/taken'), live: true, difference: 'undeclared' as const };
    expect(pathState(path, true)).toBe('still served');
    expect(pathSentence(path, true)).toBe(
      'Its application does not have the path: another one has it, or a limit is reached. The edge still serves it.',
    );
    expect(differences([path], true)).toEqual([path]);
  });

  it('calls a path that nobody expects and nobody serves not served, never down', () => {
    const path = { ...at('/hooks'), expected: false, difference: 'none' as const };
    expect(pathState(path, true)).toBe('not served');
  });

  it('calls a path that opens on demand closed, which is no difference', () => {
    const door = PUBLIC_EDGES.closed.paths.find((each) => each.path === '/connect')!;
    expect(pathState(door, true)).toBe('closed');
    expect(pathSentence(door, true)).toContain('opens it only while somebody needs it');
    expect(differences(PUBLIC_EDGES.closed.paths, true)).toEqual([]);

    expect(pathState({ ...door, live: true }, true)).toBe('live');
    expect(pathState(door, false)).toBe('unknown');
    expect(pathState({ ...door, refused: true }, true)).toBe('not public');
    // Its release is not deployed: then nothing would open it.
    expect(pathState({ ...door, expected: false }, true)).toBe('not served');
  });

  it('never says down or live of what is not known, whatever the answer holds', () => {
    for (const path of PUBLIC_EDGES.differing.paths) {
      expect(['unknown', 'not public']).toContain(pathState(path, false));
    }
    expect(pathState({ ...at('/hooks'), live: null }, true)).toBe('unknown');
    expect(pathSentence(at('/taken'), false)).toBe(
      'Its application does not have the path: another one has it, or a limit is reached. Whether the edge still serves it is not known.',
    );
    expect(differences(PUBLIC_EDGES.differing.paths, false)).toEqual([]);
  });

  it('names what is down before what is undeclared', () => {
    expect(differences([at('/old'), at('/hooks'), at('/join')], true)).toEqual([
      at('/hooks'),
      at('/old'),
    ]);
  });

  it('groups by host, in alphabetical order', () => {
    expect(
      byHost(PUBLIC_EDGES.differing.paths).map(({ host, paths }) => [
        host,
        ...paths.map(({ path }) => path),
      ]),
    ).toEqual([
      ['mail.public.example.test', '/hooks', '/old'],
      ['nodes.public.example.test', '/download', '/join', '/taken'],
    ]);
  });

  it.each([
    [
      'differing',
      true,
      'The edge answers',
      'It listens on port 8443 and has run since 24 Dec 2026',
    ],
    [
      'unreachable',
      false,
      'The edge does not answer',
      'The figures are from its last good answer, 25 Dec 2026 08:00:00Z (2h ago).',
    ],
    ['unsupported', false, 'The edge cannot say what it serves', 'It has not given an answer yet'],
    ['absent', false, 'No edge is deployed here', 'only what is declared.'],
  ] as const)('%s: says how the edge is', (name, ok, title, text) => {
    const said = edgeStatement(PUBLIC_EDGES[name]);
    expect(said.ok).toBe(ok);
    expect(said.title).toBe(title);
    expect(said.text).toContain(text);
  });

  it('writes counts and rates, and a dash for what is not known', () => {
    expect([countOf(12304), countOf(0), countOf(null)]).toEqual(['12,304', '0', '–']);
    expect([0.42, 0.004, 0, 3.14159, 1234.5, null].map(rateOf)).toEqual([
      '0.42',
      '< 0.01',
      '0',
      '3.1',
      '1,235',
      '–',
    ]);
  });
});
