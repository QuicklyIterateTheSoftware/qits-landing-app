import {
  isNews,
  moveOf,
  moveRefusal,
  moveSteps,
  nodeAnswer,
  sameRefusal,
  wayBack,
} from './service-moves';
import type { ServiceMove } from './deployments.consumes';

const move = (over: Partial<ServiceMove> = {}): ServiceMove => ({
  id: '1',
  service: 'dev-example',
  from: 'laptop',
  to: 'spare',
  step: 'testing',
  since: '2026-01-01T00:00:00Z',
  waiting: null,
  result: null,
  reason: null,
  ...over,
});

describe('service moves', () => {
  it('has the steps before the current one as done', () => {
    expect(moveSteps(move()).map(({ state }) => state)).toEqual([
      'done',
      'done',
      'now',
      'next',
      'next',
      'next',
    ]);
    expect(moveSteps(move())[1].label).toBe('Start a second copy on spare');
  });

  it('has no steps on the way back, which may begin at any of its own', () => {
    for (const step of ['switching-back', 'draining-back', 'removing'] as const) {
      expect(moveSteps(move({ step }))).toEqual([]);
      expect(wayBack(move({ step }))).toBeTruthy();
    }
    expect(wayBack(move())).toBeNull();
  });

  it('takes the newest move of the service', () => {
    const moves = [move({ id: 'x', service: 'other' }), move({ id: 'new' }), move({ id: 'old' })];
    expect(moveOf('dev-example', moves)?.id).toBe('new');
    expect(moveOf('nobody', moves)).toBeUndefined();
  });

  it('drops a failed move once the service was changed after it', () => {
    expect(isNews(move(), '2025-12-31T00:00:00Z')).toBe(true);
    expect(isNews(move(), '2026-01-02T00:00:00Z')).toBe(false);
    expect(isNews(move(), undefined)).toBe(true);
  });

  it('says one reason for all nodes once', () => {
    const refused = (why: string) => ({ kind: 'refused', why }) as const;
    expect(sameRefusal([refused('a'), { kind: 'here' }, refused('a')])).toBe('a');
    expect(sameRefusal([refused('a'), refused('b')])).toBeNull();
    expect(sameRefusal([refused('a'), { kind: 'fits' }])).toBeNull();
    expect(sameRefusal([refused('a'), { kind: 'here' }])).toBeNull();
    expect(sameRefusal([])).toBeNull();
  });

  it('knows a node that has the service by the step of the answer', () => {
    expect(nodeAnswer({ step: 'done' })).toEqual({ kind: 'here' });
    expect(nodeAnswer({ step: 'checking' })).toEqual({ kind: 'fits' });
  });

  it('has words for each refusal', () => {
    expect(moveRefusal(409, 'it is not known')).toBe('it is not known');
    expect(moveRefusal(403, 'x')).toContain('needs qits:admin');
    expect(moveRefusal(500, null)).toBe('The deployer refused it (500).');
    expect(moveRefusal(undefined, null)).toBe('The deployer could not be reached.');
  });
});
