import { ofProcess, ofRun, PROCESS_RUN_EVENTS } from './process-events';

const event = (name: string, payload: object) => ({ name, payload: JSON.stringify(payload) });

/**
 * The process page's staleness (qits-1270, qits-2472): its runs are read again after a run event
 * of its process (`ofProcess`), and the shown run after one naming it (`ofRun`). No event tells of
 * a step (qits-5566).
 */
describe('process run events', () => {
  const opened = event('ProcessRunChanged', { kind: 'gc', runId: 'run-1', status: 'RUNNING' });

  it('names qits-orchestrator’s run event, and none of a step', () => {
    expect(PROCESS_RUN_EVENTS).toEqual(['ProcessRunChanged']);
  });

  it('is about a process when its kind is that process', () => {
    expect(ofProcess(opened, 'gc')).toBe(true);
    expect(ofProcess(opened, 'other')).toBe(false);
    expect(ofProcess(event('ProcessRunChanged', { runId: 'run-1' }), undefined)).toBe(false);
  });

  it('is about a run when its runId is that run', () => {
    expect(ofRun(opened, 'run-1')).toBe(true);
    expect(ofRun(opened, 'run-2')).toBe(false);
    expect(ofRun(event('ProcessRunChanged', { kind: 'gc' }), undefined)).toBe(false);
  });

  it('reads nothing from an event without a JSON payload', () => {
    expect(ofRun({ name: 'ProcessRunChanged', payload: 'not json' }, 'run-1')).toBe(false);
  });
});
