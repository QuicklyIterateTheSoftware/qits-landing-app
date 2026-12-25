import { QitsApiError } from '@qits/angular';
import { EDGE_NOW, PUBLIC_EDGES } from '../../../testing/public-edge';
import type { PublicPath } from './deployments.consumes';
import {
  byHost,
  countOf,
  differences,
  edgeStatement,
  ENDPOINT_FORBIDDEN,
  endpointRefusal,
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
    ['/admin', 'refused', 'Refused by ada. It is not public.'],
    ['/taken', 'not public', 'Its application does not have the path: another one has it'],
  ])('%s is %s', (path, state, sentence) => {
    expect(pathState(at(path), true)).toBe(state);
    expect(pathSentence(at(path), true)).toContain(sentence);
  });

  it('says that a refused path is still served, and by whom it was refused', () => {
    const path = { ...at('/admin'), live: true, difference: 'undeclared' as const };
    expect(pathState(path, true)).toBe('still served');
    expect(pathSentence(path, true)).toBe('Refused by ada. The edge still serves it.');
    expect(differences([path], true)).toEqual([path]);
  });

  it('calls a path that nobody expects and nobody serves not served, never down', () => {
    const path = { ...at('/hooks'), difference: 'none' as const };
    expect(pathState(path, true)).toBe('not served');
  });

  it('never says down or live of what is not known, whatever the answer holds', () => {
    for (const path of PUBLIC_EDGES.differing.paths) {
      expect(['unknown', 'refused', 'not public']).toContain(pathState(path, false));
    }
    expect(pathState({ ...at('/hooks'), live: null }, true)).toBe('unknown');
    expect(pathSentence(at('/admin'), false)).toBe(
      'Refused by ada. Whether the edge still serves it is not known.',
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
      ['mail.public.example.test', '/admin', '/hooks', '/old'],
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

  it('says why a write was refused', () => {
    const error = (status: number, body: unknown) =>
      Object.assign(Object.create(QitsApiError.prototype), { status, error: body });
    expect(endpointRefusal(error(403, null))).toBe(ENDPOINT_FORBIDDEN);
    expect(endpointRefusal(error(409, { message: 'The table is full.' }))).toBe(
      'The table is full.',
    );
    expect(endpointRefusal(error(500, null))).toBe('qits-deployments refused it (500).');
    expect(endpointRefusal(new Error('offline'))).toContain('could not be reached');
  });
});
