import {
  aboutProjectRules,
  aboutRule,
  byStateOrder,
  noteRepeatsError,
  ruleReads,
  rulePoints,
  ruleStateLabel,
  ruleStateTone,
  ruleThresholds,
  ruleValue,
  stateRank,
  thresholdText,
} from './metric-rules';

/** A `RuleStateChanged` frame as the stream delivers it, its payload a JSON string. */
const event = (payload: Record<string, unknown>) => ({
  name: 'RuleStateChanged',
  payload: JSON.stringify(payload),
});

describe('metric rules (qits-3215)', () => {
  it('lists the worst state first, an unknown one before OK, then by repository and rule', () => {
    const rules = [
      { state: 'OK', repoName: 'a', ruleId: 'x' },
      { state: 'INVALID', repoName: 'a', ruleId: 'x' },
      { state: 'SOMETHING', repoName: 'a', ruleId: 'x' },
      { state: 'WARN', repoName: 'b', ruleId: 'x' },
      { state: 'CRIT', repoName: 'b', ruleId: 'y' },
      { state: 'CRIT', repoName: 'b', ruleId: 'a' },
      { state: 'CRIT', repoName: 'a', ruleId: 'z' },
      { state: 'NO_DATA', repoName: 'a', ruleId: 'x' },
    ];
    expect(byStateOrder(rules).map((r) => `${r.state} ${r.repoName}/${r.ruleId}`)).toEqual([
      'CRIT a/z',
      'CRIT b/a',
      'CRIT b/y',
      'WARN b/x',
      'NO_DATA a/x',
      'INVALID a/x',
      'SOMETHING a/x',
      'OK a/x',
    ]);
    // A copy: the answer stays as it came.
    expect(rules[0].state).toBe('OK');
    expect(stateRank(undefined)).toBeLessThan(stateRank('OK'));
  });

  it('colours and words a state', () => {
    expect(ruleStateTone('CRIT')).toBe('failed');
    expect(ruleStateTone('WARN')).toBe('waiting');
    expect(ruleStateTone('OK')).toBe('ok');
    expect(ruleStateTone('NO_DATA')).toBe('neutral');
    expect(ruleStateTone('INVALID')).toBe('neutral');
    expect(ruleStateLabel('NO_DATA')).toBe('no data');
    expect(ruleStateLabel('CRIT')).toBe('CRIT');
    expect(ruleStateLabel(undefined)).toBe('unknown');
  });

  it('writes the thresholds in the rule’s direction, leaving out a missing one', () => {
    expect(thresholdText({ warn: 0.5, crit: 1, direction: 'above' })).toBe('warn > 0.5 · crit > 1');
    expect(thresholdText({ warn: null, crit: 5e8, direction: 'above' })).toBe('crit > 500,000,000');
    expect(thresholdText({ warn: 1000, crit: null })).toBe('warn > 1,000');
    expect(thresholdText({ warn: 10, crit: 5, direction: 'below' })).toBe('warn < 10 · crit < 5');
    expect(thresholdText({ warn: null, crit: null })).toBe('no threshold');
  });

  it('writes a missing value as —, never 0', () => {
    expect(ruleValue(null)).toBe('—');
    expect(ruleValue(undefined)).toBe('—');
    expect(ruleValue(1.2749999999999995)).toBe('1.275');
    expect(ruleValue(18)).toBe('18');
  });

  it('says what a rule reads', () => {
    expect(
      ruleReads({ aggregation: 'p95', metric: 'http.server.request.duration', window: '5m' }),
    ).toBe('p95 of http.server.request.duration over 5m');
    expect(ruleReads({ metric: 'm' })).toBe('of m');
  });

  it('draws WARN and CRIT only where the rule has them', () => {
    expect(ruleThresholds({ warn: 0.5, crit: 1 })).toEqual([
      { value: 0.5, label: 'WARN', tone: 'waiting' },
      { value: 1, label: 'CRIT', tone: 'failed' },
    ]);
    expect(ruleThresholds({ warn: null, crit: 2 })).toEqual([
      { value: 2, label: 'CRIT', tone: 'failed' },
    ]);
    expect(ruleThresholds({})).toEqual([]);
  });

  it('turns the points into the chart’s, a NO_DATA point a gap, each marked by its state', () => {
    expect(
      rulePoints([
        { at: '2026-01-01T00:00:00Z', value: null, state: 'NO_DATA' },
        { at: '2026-01-01T00:00:30Z', value: 1.2, state: 'CRIT' },
      ]),
    ).toEqual([
      { x: Date.parse('2026-01-01T00:00:00Z'), y: null, tone: 'neutral', label: 'no data' },
      { x: Date.parse('2026-01-01T00:00:30Z'), y: 1.2, tone: 'failed', label: 'CRIT' },
    ]);
    expect(rulePoints(undefined)).toEqual([]);
  });

  it('does not repeat an INVALID rule’s error as its note', () => {
    expect(noteRepeatsError({ note: 'bad', error: 'bad' })).toBe(true);
    expect(noteRepeatsError({ note: 'repository deploys nothing', error: null })).toBe(false);
    expect(noteRepeatsError({ note: null, error: null })).toBe(false);
  });

  it('follows a rule event of the open project', () => {
    const changed = event({ projectId: 'qits', repoName: 'r', ruleId: 'latency' });
    expect(aboutProjectRules(changed, 'qits')).toBe(true);
    expect(aboutProjectRules(changed, 'other')).toBe(false);
    // A project qits-observability could not name by its slug: it may be this one.
    expect(
      aboutProjectRules(event({ projectId: '00000000-0000-4000-8000-000000000009' }), 'qits'),
    ).toBe(true);
    expect(aboutProjectRules(changed, undefined)).toBe(false);
  });

  it('follows a rule event of one rule, by its project, its repository’s name and its id', () => {
    const project = 'qits';
    // As qits-observability sends it: the repository's id beside its name.
    const changed = event({
      projectId: 'qits',
      repositoryId: '00000000-0000-4000-8000-0000000000a1',
      repoName: 'qits-ci-service',
      ruleId: 'latency',
    });
    expect(aboutRule(changed, project, 'qits-ci-service', 'latency')).toBe(true);
    expect(aboutRule(changed, project, 'qits-ci-service', 'heap')).toBe(false);
    expect(aboutRule(changed, project, 'qits-idp-service', 'latency')).toBe(false);
    expect(aboutRule(changed, project, '', 'latency')).toBe(false);
    // The rule of that id in another project's repository of the same name.
    expect(aboutRule(changed, 'other', 'qits-ci-service', 'latency')).toBe(false);
    expect(aboutRule(changed, undefined, 'qits-ci-service', 'latency')).toBe(false);
  });
});
