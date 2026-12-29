import {
  draftOf,
  emptyDraft,
  holdsWorkspace,
  localMinute,
  localTime,
  maintainedLabel,
  maintenanceTitle,
  recurringBody,
  startedMeanwhile,
  windowBody,
  windowProblem,
} from './node-maintenance';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const at = (iso: string) => localTime(iso);
const container = (consumer: string) => ({ id: consumer, consumer, reference: null, memoryMb: 64 });

describe('the maintenance windows of a node', () => {
  it('says until when and why a node is in maintenance', () => {
    expect(maintenanceTitle({ until: '2026-12-29T18:00:00Z', reason: 'kernel upgrade' })).toBe(
      `in maintenance until ${localMinute('2026-12-29T18:00:00Z')} (kernel upgrade)`,
    );
    expect(maintenanceTitle({ until: null, reason: null })).toBe(
      'in maintenance until somebody ends it',
    );
  });

  it('knows the workspaces and the desk by the service that runs them, in any environment', () => {
    expect(holdsWorkspace([container('nodes-13-check'), container('qits-workspaces')])).toBe(true);
    expect(holdsWorkspace([container('dev-qits-workspaces')])).toBe(true);
    expect(holdsWorkspace([container('dev-qits-release'), container('qits-workspaces-x')])).toBe(
      false,
    );
    expect(holdsWorkspace([])).toBe(false);
  });

  it('names a container by its consumer, what it is for and its memory', () => {
    expect(maintainedLabel({ ...container('qits-workspaces'), reference: 'workspace 17' })).toBe(
      'qits-workspaces, workspace 17 (64 MiB)',
    );
    expect(maintainedLabel(container('nodes-13-check'))).toBe('nodes-13-check (64 MiB)');
  });

  it('keeps the containers unless told otherwise, and sends only what was given', () => {
    expect(windowBody(emptyDraft('UTC'))).toEqual({ containers: 'keep' });
    expect(
      windowBody({
        ...emptyDraft('UTC'),
        startsAt: at('2026-12-31T22:00:00Z'),
        until: at('2027-01-01T02:00:00Z'),
        reason: ' kernel upgrade ',
        containers: 'stop',
      }),
    ).toEqual({
      startsAt: '2026-12-31T22:00:00.000Z',
      until: '2027-01-01T02:00:00.000Z',
      reason: 'kernel upgrade',
      containers: 'stop',
    });
  });

  it('sends the days of a recurring window in the order of the week, and none for every day', () => {
    const draft = { ...emptyDraft('Europe/Berlin'), start: '22:00', end: '06:00' };
    expect(recurringBody(draft)).toEqual({
      start: '22:00',
      end: '06:00',
      zone: 'Europe/Berlin',
      containers: 'keep',
    });
    expect(recurringBody({ ...draft, days: ['SUNDAY', 'MONDAY'] }).days).toEqual([
      'MONDAY',
      'SUNDAY',
    ]);
  });

  it('starts the form of a present window with its values, and without the start of one that holds', () => {
    const window = {
      startsAt: '2026-12-31T22:00:00Z',
      until: null,
      reason: null,
      containers: 'stop',
      holds: false,
    } as const;
    expect(draftOf(window, 'UTC')).toEqual({
      ...emptyDraft('UTC'),
      startsAt: at('2026-12-31T22:00:00Z'),
      containers: 'stop',
    });
    expect(draftOf({ ...window, holds: true }, 'UTC').startsAt).toBe('');
  });

  it('shows a time in the zone in which it is typed, and names the zone (qits-5915)', () => {
    const berlin = vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-60);
    const named = vi
      .spyOn(Intl.DateTimeFormat.prototype, 'formatToParts')
      .mockReturnValue([{ type: 'timeZoneName', value: 'GMT+1' }]);
    expect(localMinute('2026-12-31T23:30:00Z')).toBe('2027-01-01 00:30 GMT+1');
    berlin.mockRestore();
    named.mockRestore();
    expect(localMinute('nonsense')).toBe('');
  });

  it('drops the start of a window that started while its form was open (qits-5915)', () => {
    const initial = { ...emptyDraft('UTC'), startsAt: at('2026-12-29T11:59:00Z') };
    const edited = { ...initial, reason: 'longer' };
    expect(startedMeanwhile(edited, initial, false, NOW)).toEqual({ ...edited, startsAt: '' });
    // One that somebody types is not dropped, but refused.
    const typed = { ...initial, startsAt: at('2026-12-29T11:00:00Z') };
    expect(startedMeanwhile(typed, initial, false, NOW)).toEqual(typed);
    expect(startedMeanwhile(typed, initial, true, NOW).startsAt).toBe('');
    const before = Date.parse('2026-12-29T11:00:00Z');
    expect(startedMeanwhile(edited, initial, false, before)).toEqual(edited);
  });

  it('refuses times that lie in the past or the wrong way round', () => {
    const [before, soon, later] = ['11:00', '13:00', '14:00'].map((time) =>
      at(`2026-12-29T${time}:00Z`),
    );
    expect(windowProblem({ startsAt: '', until: '' }, NOW)).toBeNull();
    expect(windowProblem({ startsAt: soon, until: later }, NOW)).toBeNull();
    expect(windowProblem({ startsAt: before, until: '' }, NOW)).toBe('The start lies in the past.');
    expect(windowProblem({ startsAt: '', until: before }, NOW)).toBe('The end lies in the past.');
    expect(windowProblem({ startsAt: later, until: soon }, NOW)).toBe('It ends before it starts.');
  });
});
