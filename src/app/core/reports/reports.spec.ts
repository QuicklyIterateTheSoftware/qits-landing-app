import { elapsed, percentText, pointsDelta } from './reports';

describe('report figures', () => {
  it('formats percentages, deltas and durations', () => {
    expect([percentText(35.25), percentText(null)]).toEqual(['35.3%', '—']);
    expect([pointsDelta(-6), pointsDelta(1.24), pointsDelta(0.01)]).toEqual([
      '−6.0',
      '+1.2',
      '±0.0',
    ]);
    expect([elapsed(44448), elapsed(125_000)]).toEqual(['44.4 s', '2 min 5 s']);
  });
});
