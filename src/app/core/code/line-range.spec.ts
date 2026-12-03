import { parseRange } from './line-range';

describe('parseRange', () => {
  it('reads one line and a range', () => {
    expect(parseRange('12')).toEqual({ startLine: 12, endLine: 12 });
    expect(parseRange(' 12-20 ')).toEqual({ startLine: 12, endLine: 20 });
  });

  it('reads anything else as no range', () => {
    for (const value of [null, undefined, '', 'x', '0', '20-12', '1-', '-3']) {
      expect(parseRange(value)).toBeNull();
    }
  });
});
