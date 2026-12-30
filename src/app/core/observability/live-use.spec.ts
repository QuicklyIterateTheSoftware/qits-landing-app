import { missingIn, withLive, type LiveUse } from './live-use';
import type { Use } from './container-use';
import type { UsageContainer, UsageOwner } from './observability.consumes';

const use = (more: Partial<Use> = {}): Use =>
  ({
    running: 1,
    silent: 0,
    workingSetBytes: 10,
    workingSetPeakBytes: 90,
    oomKills: 0,
    ...more,
  }) as Use;
const box = (id: string, version: string, more: Partial<UsageContainer> = {}) =>
  ({
    id,
    name: id,
    node: 'n',
    version,
    state: 'running',
    seenAt: 'then',
    use: use(),
    ...more,
  }) as UsageContainer;
const live = (...containers: [id: string, version: string, use: Partial<Use>][]): LiveUse => ({
  kind: 'deployment',
  id: 'shop',
  use: use({
    running: containers.length,
    workingSetBytes: 20,
    workingSetPeakBytes: 30,
    oomKills: 0,
  }),
  versions: [{ version: '2', use: use({ workingSetBytes: 21, workingSetPeakBytes: 95 }) }],
  containers: containers.map(([id, version, more]) => ({
    ...{ id, name: id, node: 'n', version, seenAt: 'now' },
    use: use({ workingSetPeakBytes: 30, ...more }),
  })),
});
const read = {
  kind: 'deployment',
  id: 'shop',
  use: use({ oomKills: 3, silent: 1 }),
  versions: [
    { version: '2', use: use({ workingSetPeakBytes: 80 }) },
    { version: '1', use: use({ running: 0, oomKills: 3 }) },
  ],
  containers: [
    box('a', '2'),
    box('away', '2', { state: 'silent' }),
    box('old', '1', { state: 'ended', use: use({ oomKills: 3 }) }),
  ],
} as UsageOwner;

describe('withLive (nodes-153)', () => {
  it('takes what is now from the stream, and the highest, the kills and what ended from the read', () => {
    const merged = withLive(read, live(['a', '2', { workingSetBytes: 22 }]))!;
    expect(merged.use).toMatchObject({
      workingSetBytes: 20,
      workingSetPeakBytes: 90,
      oomKills: 3,
      silent: 1,
    });
    expect(
      merged.versions?.map(({ version, use }) => [
        version,
        use?.workingSetBytes,
        use?.workingSetPeakBytes,
        use?.oomKills,
      ]),
    ).toEqual([
      ['2', 21, 95, 0],
      ['1', 10, 90, 3],
    ]);
    expect(
      merged.containers?.map(({ id, state, seenAt, use }) => [
        id,
        state,
        seenAt,
        use?.workingSetBytes,
        use?.workingSetPeakBytes,
      ]),
    ).toEqual([
      ['a', 'running', 'now', 22, 90],
      ['away', 'silent', 'then', 10, 90],
      ['old', 'ended', 'then', 10, 90],
    ]);
  });

  it('has a container that the read does not know yet, and that one alone without a read', () => {
    const row = live(['a', '2', {}], ['new', '2', {}]);
    expect(withLive(read, row)!.containers?.map(({ id }) => id)).toEqual([
      'a',
      'new',
      'away',
      'old',
    ]);
    expect(withLive(undefined, row)!.containers).toHaveLength(2);
    expect(withLive(read, live(['a', '2', {}], ['away', '2', {}]))!.containers?.[1].state).toBe(
      'running',
    );
  });

  it('leaves the read alone while the stream lacks a container of it that runs', () => {
    expect(withLive(read, live(['new', '2', {}]))).toBeUndefined();
  });
});

describe('missingIn (nodes-153)', () => {
  it('names what a new read would bring, and nothing else', () => {
    expect(missingIn(read, live(['a', '2', { workingSetBytes: 99 }]))).toBe('');
    expect(missingIn(read, live(['a', '2', { oomKills: 1 }]))).toBe('a:1');
    expect(missingIn(read, live(['a', '2', {}], ['new', '2', {}]))).toBe('new:0');
    expect(missingIn(read, null)).toBe('-a');
    expect(missingIn(undefined, null)).toBe('');
  });
});
