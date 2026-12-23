// `refs/testdata/scan.json` of qits-integrations-golib (`components/qits-integrations/`), byte for
// byte: the cases the Go parser runs. A copy, because CI builds this repository without its
// siblings; when the grammar changes there, copy the file again.
import cases from '../../../testing/refs-scan.json';
import { scanRefs, type ScannedRef } from './scan-refs';

const found = (text: string, rendered = false) => scanRefs(text, { rendered }).map((r) => r.text);

describe('scanRefs', () => {
  it.each(cases)('finds what the Go parser finds in $text', ({ text, refs }) => {
    const scanned = scanRefs(text);
    expect(scanned.map(({ kind, text, value }) => ({ kind, text, value }))).toEqual(refs);
    for (const ref of scanned) expect(text.slice(ref.start, ref.end)).toBe(ref.text);
  });

  it('counts offsets in string units, past an emoji', () => {
    expect(scanRefs('🚀 @Desk')).toEqual<ScannedRef[]>([
      { kind: 'mention', text: '@Desk', start: 3, end: 8, value: 'desk' },
    ]);
  });

  it('gives overlapping text to the higher priority', () => {
    expect(scanRefs('@qits-rr-12').map((r) => [r.kind, r.text])).toEqual([
      ['release-request', 'qits-rr-12'],
    ]);
    expect(scanRefs('@a.qits-12 qits-13').map((r) => [r.kind, r.text])).toEqual([
      ['mention', '@a.qits-12'],
      ['work-item', 'qits-13'],
    ]);
    expect(scanRefs('@a.qits-i-12 qits-i-13').map((r) => [r.kind, r.text])).toEqual([
      ['mention', '@a.qits-i-12'],
      ['idea', 'qits-i-13'],
    ]);
    // A mention that is rejected leaves the id in it free.
    expect(found('@@qits-12')).toEqual(['qits-12']);
  });

  it('bounds an id by any letter or digit, and by a hyphen', () => {
    expect(found('éqits-1 qits-2é qits-3-foo qits-4٣ 𝒜qits-5 qits-6')).toEqual(['qits-6']);
  });

  it('masks code as the Go parser does', () => {
    expect(found('    ```\nqits-1')).toEqual(['qits-1']);
    expect(found('```a`b\nqits-1')).toEqual(['qits-1']);
    expect(found('```\nqits-1\n``` x\nqits-2\n```  \r\nqits-3')).toEqual(['qits-3']);
    expect(found('~~~\nqits-1\n```\nqits-2')).toEqual([]);
    expect(found('`` qits-1 ` qits-2 `` qits-3 ` qits-4')).toEqual(['qits-3', 'qits-4']);
  });

  it('masks nothing in rendered text, where a backtick is only a character', () => {
    expect(found('a `qits-1` b', true)).toEqual(['qits-1']);
  });

  it('stays quick on long texts', () => {
    const n = 200_000;
    const texts = [
      'a'.repeat(n),
      'a-1'.repeat(n),
      '-i-1'.repeat(n),
      '-rr-1'.repeat(n),
      '@a-'.repeat(n),
      '`a'.repeat(n),
    ];
    const started = performance.now();
    for (const text of texts) scanRefs(`${text}_`);
    expect(scanRefs('qits-1 @desk '.repeat(20_000))).toHaveLength(40_000);
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});
