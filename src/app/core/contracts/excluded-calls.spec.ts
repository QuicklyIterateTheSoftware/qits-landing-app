import { artifactsGoldenMasters as masters } from '../../../testing/golden-masters';
import {
  asExcludedReport,
  asExcludedSummary,
  excludedCount,
  excludedRows,
  guardLabel,
  mirrorGroups,
  NOTHING_EXCLUDED,
} from './excluded-calls';

/** qits-artifacts-goservice's recorded files of `@contracts/qits-events` and `@contracts/qits-stt`. */
const EVENTS_CONTRACTS = masters.body('a contracts site with excluded calls', 'getDocsFile');
const EVENTS_REPORT = masters.body('a contracts site with an excluded-calls report', 'getDocsFile');
const STT_CONTRACTS = masters.body('a consumer-only contracts site', 'getDocsFile');
const STT_REPORT = masters.body(
  'a consumer-only contracts site with an excluded-calls report',
  'getDocsFile',
);

describe('excluded calls', () => {
  describe('asExcludedSummary', () => {
    it('reads the excluded block of a contracts.json', () => {
      const summary = asExcludedSummary(EVENTS_CONTRACTS);
      expect(summary?.callSites).toBe(4);
      expect(summary?.mirror).toEqual([
        {
          provider: 'qits-idp-service',
          operation: 'deleteUser',
          reason: "the idp's users page deletes users",
        },
        {
          provider: 'qits-observability-service',
          operation: '*',
          reason: 'the mirror calls no door of it',
        },
      ]);
      expect(asExcludedSummary(STT_CONTRACTS)).toEqual({ callSites: 2, mirror: [] });
    });

    it('excludes nothing for a contracts.json without the block, and drops malformed rows', () => {
      expect(asExcludedSummary({ formatVersion: 1, packages: [] })).toBe(NOTHING_EXCLUDED);
      expect(asExcludedSummary({ excluded: 'yes' })).toBe(NOTHING_EXCLUDED);
      expect(
        asExcludedSummary({
          excluded: {
            callSites: -3,
            mirror: [{ provider: 'p' }, { operation: 'o' }, 'x', { provider: 'p', operation: 'o' }],
          },
        }),
      ).toEqual({ callSites: 0, mirror: [{ provider: 'p', operation: 'o', reason: '' }] });
    });

    it('is no summary for a file that is not an object', () => {
      expect(asExcludedSummary(null)).toBeNull();
      expect(asExcludedSummary([])).toBeNull();
      expect(asExcludedSummary('contracts')).toBeNull();
    });
  });

  describe('asExcludedReport', () => {
    it('reads the Go and the Java guard’s reports', () => {
      const events = asExcludedReport(EVENTS_REPORT);
      expect(events?.guard).toBe('go');
      expect(events?.repository).toBe('qits-events-goservice');
      expect(events?.excluded).toHaveLength(4);
      expect(events?.excluded.find((e) => e.name === 'internal/probe.Ping')).toEqual({
        kind: 'call-site',
        name: 'internal/probe.Ping',
        reason: "a liveness probe of the subscriber's own URL",
        where: ['internal/probe/probe.go:42', 'internal/probe/probe.go:57'],
        count: 3,
        stale: false,
      });
      expect(asExcludedReport(STT_REPORT)?.guard).toBe('java');
    });

    it('drops an entry without a name and defaults what an entry leaves out', () => {
      expect(
        asExcludedReport({ excluded: [{ kind: 'call-site' }, { name: 'a.B', where: [1, 'f:2'] }] }),
      ).toEqual({
        repository: null,
        guard: null,
        excluded: [{ kind: '', name: 'a.B', reason: '', where: ['f:2'], count: 0, stale: false }],
      });
    });

    it('is no report without an excluded list', () => {
      expect(asExcludedReport({ excluded: {} })).toBeNull();
      expect(asExcludedReport(null)).toBeNull();
    });
  });

  it('counts the call sites and the mirror’s exclusions', () => {
    expect(excludedCount(asExcludedSummary(EVENTS_CONTRACTS)!)).toBe(6);
    expect(excludedCount(asExcludedSummary(STT_CONTRACTS)!)).toBe(2);
    expect(excludedCount(NOTHING_EXCLUDED)).toBe(0);
  });

  it('lists the report’s entries as rows, the stale ones last', () => {
    const rows = excludedRows(asExcludedReport(EVENTS_REPORT)!);
    expect(rows.map((r) => [r.name, r.kindLabel, r.count, r.stale])).toEqual([
      ['internal/probe.Ping', 'Call site', 3, false],
      ['telemetry.Setup', 'Library', 1, false],
      ['auth.SessionGate', 'Exempt library', 1, false],
      ['internal/gone.Call', 'Call site', 0, true],
    ]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
    expect(excludedRows({ repository: null, guard: null, excluded: [] })).toEqual([]);
    expect(
      excludedRows({
        repository: null,
        guard: null,
        excluded: [{ kind: 'other', name: 'x', reason: '', where: [], count: 1, stale: false }],
      })[0].kindLabel,
    ).toBe('other');
  });

  it('groups the mirror’s exclusions by provider, all operations first', () => {
    expect(
      mirrorGroups([
        { provider: 'b', operation: 'zeta', reason: 'z' },
        { provider: 'a', operation: 'one', reason: '1' },
        { provider: 'b', operation: '*', reason: 'all' },
        { provider: 'b', operation: 'alpha', reason: 'a' },
      ]),
    ).toEqual([
      { provider: 'a', rows: [{ operation: 'one', label: 'one', all: false, reason: '1' }] },
      {
        provider: 'b',
        rows: [
          { operation: '*', label: 'all operations', all: true, reason: 'all' },
          { operation: 'alpha', label: 'alpha', all: false, reason: 'a' },
          { operation: 'zeta', label: 'zeta', all: false, reason: 'z' },
        ],
      },
    ]);
    expect(mirrorGroups([])).toEqual([]);
  });

  it('names the guard', () => {
    expect(guardLabel('go')).toBe('Go guard');
    expect(guardLabel('java')).toBe('Java guard');
    expect(guardLabel('rust')).toBe('rust guard');
    expect(guardLabel(null)).toBeNull();
  });
});
