import {
  isRecorded,
  maintenanceGoldenMaster,
  maintenanceGoldenMasters,
} from '../../../testing/golden-masters';
import type { UserflowTraces } from './maintenance.consumes';
import { countTrace, interactionTitle, stateSlug, traceSummary } from './userflow-traces';

/** The Traces page's recording (qits-3318): three interactions of `qits-landing-app`. */
const TRACED = 'a consumer whose ui interaction reaches two providers and an event';

describe('userflow traces', () => {
  it('titles an interaction of this app from the catalog, never another consumer’s', () => {
    expect(interactionTitle('qits-landing-app', 'show-userflow-traces')).toBe(
      'The Traces page shows what each UI interaction of a component sets off',
    );
    expect(interactionTitle('qits-landing-app', 'no-such-interaction')).toBeUndefined();
    expect(interactionTitle('qits-landing-app', 'toString')).toBeUndefined();
    expect(interactionTitle('qits-cli', 'show-userflow-traces')).toBeUndefined();
  });

  it('spells a state’s slug as the golden-master index does', () => {
    expect(stateSlug('a refined ticket')).toBe('a-refined-ticket');
    expect(stateSlug('a consumer whose ui interaction reaches two providers and an event')).toBe(
      'a-consumer-whose-ui-interaction-reaches-two-providers-and-an-event',
    );
    expect(stateSlug(' Two  projects, exist! ')).toBe('two-projects-exist');
  });

  it.skipIf(!isRecorded(TRACED, 'listUserflowTraces', maintenanceGoldenMasters))(
    'counts the recorded traces over every level',
    () => {
      const answer = maintenanceGoldenMaster<UserflowTraces>(TRACED, 'listUserflowTraces');
      const [showRun, showWork, transition] = answer.traces ?? [];
      // show-run: getRun → moveWorkStatus (publishes WorkStatusChanged, a cycle reaction) →
      // getRun (cycle) and getBranch (unresolved).
      expect(countTrace(showRun?.calls)).toEqual({ calls: 5, events: 1, unresolved: 1 });
      expect(traceSummary(showWork!)).toBe('1 call · 0 events');
      // transition-work-status: a cycle reaction is counted, never followed.
      expect(countTrace(transition?.calls)).toEqual({ calls: 7, events: 2, unresolved: 1 });
      expect(traceSummary(transition!)).toBe('7 calls · 2 events · 1 unresolved');
    },
  );
});
