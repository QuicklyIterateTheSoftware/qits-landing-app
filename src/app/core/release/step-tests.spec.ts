import { countsTests, failedTests, placementCountsTests, testCount } from './step-tests';

/** A count of a running step, with `more` in place of its fields. */
const counted = (more: object = {}) => ({
  run: 1812,
  failed: 0,
  skipped: 0,
  expected: 4019,
  failedTests: [],
  ...more,
});

describe('testCount', () => {
  it('holds a running step’s count against the expected total', () => {
    expect(testCount(counted(), true)).toEqual({
      count: '1812 / ~4019',
      failures: '',
      said: '1812 of about 4019 tests ran',
    });
  });

  it('says the failures so far, and the skipped ones in the sentence', () => {
    expect(testCount(counted({ failed: 2, skipped: 3 }), true)).toEqual({
      count: '1812 / ~4019',
      failures: '2 failed',
      said: '1812 of about 4019 tests ran, 2 failed, 3 skipped',
    });
  });

  it('shows the count alone without a guess, and where it ran past the guess', () => {
    const alone = { count: '1812 tests', failures: '', said: '1812 tests ran so far' };
    expect(testCount(counted({ expected: null }), true)).toEqual(alone);
    expect(testCount(counted({ expected: 1811 }), true)).toEqual(alone);
    expect(testCount(counted({ expected: 1812 }), true)?.count).toBe('1812 / ~1812');
    expect(testCount(counted({ run: 1, expected: null }), true)?.count).toBe('1 test');
  });

  it('shows what an ended step counted, without the guess', () => {
    expect(testCount(counted({ failed: 1 }), false)).toEqual({
      count: '1812 tests',
      failures: '1 failed',
      said: '1812 tests ran, 1 failed',
    });
  });

  it('is nothing without a count, and where an older service has no such field', () => {
    expect(testCount(null, true)).toBeNull();
    expect(testCount(undefined, true)).toBeNull();
  });
});

describe('failedTests', () => {
  it('names the first ones and counts the rest', () => {
    const names = Array.from({ length: 20 }, (_, i) => `a.spec.ts > test ${i}`);
    expect(failedTests(counted({ failed: 23, failedTests: names }))).toEqual({ names, more: 3 });
    expect(failedTests(counted({ failed: 1, failedTests: ['a'] }))).toEqual({
      names: ['a'],
      more: 0,
    });
    expect(failedTests(null)).toEqual({ names: [], more: 0 });
  });
});

describe('which running steps may have a count', () => {
  it('a running build or automation step', () => {
    expect(countsTests({ state: 'RUNNING', phase: 'build' })).toBe(true);
    expect(countsTests({ state: 'RUNNING', phase: 'automation' })).toBe(true);
    expect(countsTests({ state: 'RUNNING', phase: 'checkout' })).toBe(false);
    expect(countsTests({ state: 'SUCCEEDED', phase: 'build' })).toBe(false);
    expect(countsTests({})).toBe(false);
  });

  it('the step a request runs now, not one it waits for', () => {
    expect(placementCountsTests({ stepRunId: 104, phase: 'build' })).toBe(true);
    expect(placementCountsTests({ stepRunId: 104, phase: 'build', wait: 'MEMORY' })).toBe(false);
    expect(placementCountsTests({ stepRunId: 104, phase: 'publish' })).toBe(false);
    expect(placementCountsTests({ phase: 'build' })).toBe(false);
    expect(placementCountsTests(null)).toBe(false);
  });
});
