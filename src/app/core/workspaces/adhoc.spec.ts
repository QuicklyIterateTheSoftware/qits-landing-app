import { adhocAgent, stopped, waiting } from '../../../testing/adhoc';
import { adhocAsleep, adhocStanding, isAdhoc, restoreCommand } from './adhoc';

describe('ad-hoc agents (qits-4758)', () => {
  it('tells where one stands, and nothing of any other agent', () => {
    expect(adhocStanding(adhocAgent())).toBe('running');
    expect(adhocStanding(adhocAgent({ phase: 'PROVISIONING' }))).toBe('running');
    expect(adhocStanding(adhocAgent(waiting))).toBe('waiting');
    expect(adhocStanding(adhocAgent(stopped))).toBe('stopped');
    expect(adhocStanding({ runState: 'STOPPED', phase: 'QUEUED' })).toBeNull();
    expect(adhocStanding(undefined)).toBeNull();
    expect(isAdhoc({ adhoc: null })).toBe(false);
  });

  it('is asleep until its leader opens it', () => {
    expect([{}, waiting, stopped].map((s) => adhocAsleep(adhocAgent(s)))).toEqual([
      false,
      true,
      true,
    ]);
    expect(adhocAsleep({ runState: 'STOPPED' })).toBe(false);
  });

  it('names the command that opens it', () => {
    expect(restoreCommand(adhocAgent())).toBe('qits agents adhoc restore fox');
    expect(restoreCommand({})).toBe('qits agents adhoc restore');
  });
});
