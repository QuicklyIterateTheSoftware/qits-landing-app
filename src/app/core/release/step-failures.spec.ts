import { failureWord, headline, stepFailures } from './step-failures';

describe('step failures', () => {
  it('reads the failures an answer names, and none from an older answer', () => {
    expect(stepFailures(undefined)).toEqual([]);
    expect(stepFailures(null)).toEqual([]);
    expect(
      stepFailures([
        {
          kind: 'TEST',
          name: 'internal/httpkit TestSendFileStallTimeout',
          lines: ['httpkit_test.go:227: the stalled download was not ended'],
        },
        { name: 'Greeter.java:6:16' },
        { kind: 'TEST', name: '' },
      ]),
    ).toEqual([
      {
        kind: 'TEST',
        name: 'internal/httpkit TestSendFileStallTimeout',
        lines: ['httpkit_test.go:227: the stalled download was not ended'],
      },
      { kind: 'TEST', name: 'Greeter.java:6:16', lines: [] },
    ]);
  });

  it('keeps the first line of a detail that lists its failures', () => {
    expect(
      headline('build/build and test failed: it exited with 1; 2 tests failed:\n- a\n    b'),
    ).toBe('build/build and test failed: it exited with 1; 2 tests failed:');
    expect(headline('  \n')).toBeNull();
    expect(headline(null)).toBeNull();
  });

  it('words each kind for its chip', () => {
    expect(failureWord('TEST')).toBe('test');
    expect(failureWord('COMPILE')).toBe('compiler');
    expect(failureWord('ERROR')).toBe('error');
    expect(failureWord('OTHER')).toBe('test');
  });
});
