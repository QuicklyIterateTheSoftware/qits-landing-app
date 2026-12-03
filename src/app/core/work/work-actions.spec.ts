import { goldenMaster } from '../../../testing/golden-masters';
import type { ArchetypeEntry, LegalMove } from './archetypes.consumes';
import {
  allClosed,
  itemActions,
  lookOf,
  workActions,
  type ItemState,
  type WorkActionGroupId,
} from './work-actions';

/** qits-projects' recorded registry ("the archetype registry"), by archetype. */
const registry: Record<string, ArchetypeEntry> = Object.fromEntries(
  goldenMaster('the archetype registry', 'listWorkArchetypes').archetypes.map(
    (a: ArchetypeEntry) => [a.archetype, a],
  ),
);

type Table = Partial<Record<WorkActionGroupId, readonly string[]>>;

/** `workActions` as group id → each action's label; `children` are the direct children's statuses. */
const shown = (
  archetype: string,
  status: string | null,
  entry = registry[archetype],
  children?: readonly (string | null | undefined)[],
): Table =>
  Object.fromEntries(
    workActions(entry, archetype, status, children).map((g) => [
      g.id,
      g.actions.map((a) => lookOf(a).label),
    ]),
  );

/**
 * `archetype`'s recorded entry with a CLOSE move to DONE out of `status` (qits-1757), placed before
 * DROP as the service serves it. Derived: the recording installed here predates the CLOSE kind.
 */
const withClose = (archetype: string, status: string): ArchetypeEntry => {
  const entry = registry[archetype];
  const moves = (entry.transitions?.[status] ?? []).filter((m) => m.kind !== 'CLOSE');
  const drop = moves.findIndex((m) => m.kind === 'DROP');
  const close: LegalMove = { to: 'DONE', kind: 'CLOSE', gates: ['CHILDREN_CLOSED'] };
  const at = drop < 0 ? moves.length : drop;
  return {
    ...entry,
    transitions: {
      ...entry.transitions,
      [status]: [...moves.slice(0, at), close, ...moves.slice(at)],
    },
  };
};

const PLAN = ['Edit', 'Reshape'];

describe('workActions', () => {
  // An epic and a ticket hold one lifecycle in the recording, so one table.
  describe.each(['EPIC', 'TICKET'])('%s, from the registry', (archetype) => {
    it.each<[string, Table]>([
      [
        'REPORTED',
        {
          agent: ['Dispatch', 'Refine'],
          status: ['Mark refined', 'Drop', 'Block'],
          plan: [...PLAN, 'Refinement room'],
        },
      ],
      // A person's Dispatch pre-approves the scheduling, running the whole flow in one press
      // (qits-1075); `next` stays null, so only Dispatch appears, not Implement.
      [
        'REFINED',
        {
          agent: ['Dispatch'],
          status: ['Mark ready for dev', 'Back to reported', 'Drop', 'Block'],
          plan: PLAN,
        },
      ],
      [
        'READY_FOR_DEV',
        {
          agent: ['Dispatch', 'Implement'],
          status: ['Mark implementing', 'Skip to implemented', 'Back to refined', 'Drop', 'Block'],
        },
      ],
      [
        'IMPLEMENTING',
        {
          agent: ['Dispatch', 'Implement'],
          status: ['Mark implemented', 'Drop', 'Block'],
        },
      ],
      [
        'IMPLEMENTED',
        {
          agent: ['Dispatch', 'Verify'],
          status: ['Mark verifying', 'Skip to verified', 'Back to implementing', 'Drop', 'Block'],
        },
      ],
      [
        'VERIFYING',
        {
          agent: ['Dispatch', 'Verify'],
          status: ['Mark verified', 'Back to implemented', 'Drop', 'Block'],
        },
      ],
      ['VERIFIED', { status: ['Mark done', 'Back to verifying', 'Drop'] }],
      ['DONE', {}],
      ['DROPPED', { status: ['Reopen'] }],
    ])('at %s', (status, expected) => {
      // A ticket's VERIFIED -> DONE move is held back: qits-projects-service refuses every
      // caller's move of a TICKET to DONE (qits-150), although the registry still lists it (the
      // platform uses it itself). An epic's "Mark done" stays.
      const want =
        archetype === 'TICKET' && status === 'VERIFIED'
          ? { ...expected, status: expected.status?.filter((label) => label !== 'Mark done') }
          : expected;
      expect(shown(archetype, status)).toEqual(want);
    });
  });

  // qits-150: the registry still lists a ticket's VERIFIED -> DONE move (the platform uses it
  // itself, closing a ticket once its workspace's wrapper release request is finalized), but every
  // other caller gets a 409, so the page never offers it. An epic's stays, both here and as its
  // Acceptance finish button.
  it('never offers a ticket its VERIFIED -> DONE move, but keeps an epic’s', () => {
    expect(shown('TICKET', 'VERIFIED').status).toEqual(['Back to verifying', 'Drop']);
    expect(shown('EPIC', 'VERIFIED').status).toEqual(['Mark done', 'Back to verifying', 'Drop']);
  });

  it('gives a feature or a task its moves and the plan, but nothing to dispatch', () => {
    for (const archetype of ['FEATURE', 'TASK']) {
      expect(shown(archetype, 'REFINED')).toEqual({
        status: ['Mark ready for dev', 'Back to reported', 'Drop'],
        plan: PLAN,
      });
      expect(shown(archetype, 'IMPLEMENTED')).toEqual({
        status: ['Mark verifying', 'Skip to verified', 'Back to implementing', 'Drop'],
      });
    }
  });

  describe('Close as done (qits-1757)', () => {
    const feature = withClose('FEATURE', 'IMPLEMENTED');
    const featureMoves = (children?: readonly (string | null | undefined)[]) =>
      shown('FEATURE', 'IMPLEMENTED', feature, children).status;

    it('shows when every child is DONE or DROPPED', () => {
      expect(featureMoves(['DONE', 'DROPPED', 'DONE'])).toEqual([
        'Mark verifying',
        'Skip to verified',
        'Back to implementing',
        'Close as done',
        'Drop',
      ]);
      expect(featureMoves(['DROPPED'])).toContain('Close as done');
    });

    it('hides while one child is still open', () => {
      expect(featureMoves(['DONE', 'VERIFIED'])).not.toContain('Close as done');
      expect(featureMoves(['DONE', null])).not.toContain('Close as done');
    });

    it('hides when there are no children, or they are not known', () => {
      expect(featureMoves([])).not.toContain('Close as done');
      expect(featureMoves(undefined)).not.toContain('Close as done');
    });

    it('counts DONE and DROPPED as closed, and nothing else', () => {
      expect(allClosed(['DONE', 'DROPPED'])).toBe(true);
      expect(allClosed(['DONE', 'VERIFIED'])).toBe(false);
      expect(allClosed(['DONE', undefined])).toBe(false);
      expect(allClosed([])).toBe(false);
      expect(allClosed(undefined)).toBe(false);
    });
  });

  it('lists the flow in the Dispatch popover', () => {
    const [agent] = workActions(registry['EPIC'], 'EPIC', 'READY_FOR_DEV');
    expect(lookOf(agent.actions[0]).details).toEqual({
      title: 'Runs',
      items: ['implement → IMPLEMENTED', 'verify → VERIFIED'],
    });
  });

  it('labels each kind of move, and an unknown kind as a plain move', () => {
    const looks = ['FORWARD', 'SKIP', 'BACK', 'DROP', 'REOPEN', 'CLOSE', 'SIDEWAYS'].map((kind) =>
      lookOf({ kind: 'move', move: { to: 'REFINED', kind: kind as LegalMove['kind'] } }),
    );
    expect(looks).toEqual([
      { label: 'Mark refined', variant: 'success' },
      { label: 'Skip to refined', variant: 'muted' },
      { label: 'Back to refined', variant: 'muted' },
      { label: 'Drop', variant: 'danger' },
      { label: 'Reopen', variant: 'muted' },
      { label: 'Close as done', variant: 'success' },
      { label: 'Move to refined', variant: 'muted' },
    ]);
  });

  it('spells a status word with underscores as words', () => {
    const look = lookOf({ kind: 'move', move: { to: 'READY_FOR_DEV', kind: 'BACK' } });
    expect(look.label).toBe('Back to ready for dev');
  });

  it('offers only the plan until the registry is in', () => {
    const groups = workActions(undefined, 'EPIC', 'REPORTED');
    expect(groups.map((g) => [g.id, g.actions.map((a) => lookOf(a).label)])).toEqual([
      ['plan', PLAN],
    ]);
  });

  it('offers Unblock in place of Block while the item is blocked, at any status', () => {
    expect(shown('TICKET', 'READY_FOR_DEV').status).toContain('Block');
    const blocked = (status: string) =>
      workActions(registry['TICKET'], 'TICKET', status, undefined, true)
        .flatMap((g) => g.actions)
        .map((a) => lookOf(a).label);
    expect(blocked('READY_FOR_DEV')).toContain('Unblock');
    expect(blocked('READY_FOR_DEV')).not.toContain('Block');
    expect(blocked('VERIFIED')).toContain('Unblock');
  });

  describe('the item group (qits-3087)', () => {
    const labels = (archetype: string, status: string, state?: ItemState) =>
      itemActions(registry[archetype], archetype, status, state)?.actions.map(
        (a) => lookOf(a).label,
      );

    it('reserves an open epic or ticket once its own read says whether it is reserved', () => {
      expect(labels('TICKET', 'READY_FOR_DEV', { reserved: false })).toEqual([
        'Reserve for a person',
        'Delete',
      ]);
      expect(labels('EPIC', 'REPORTED', { reserved: true })).toEqual(['Unreserve']);
      expect(labels('EPIC', 'REPORTED')).toBeUndefined();
      expect(labels('TICKET', 'DONE', { reserved: false })).toEqual(['Delete']);
      expect(labels('FEATURE', 'REFINED', { reserved: false })).toBeUndefined();
    });

    it('supersedes an open epic past REPORTED, asking twice', () => {
      expect(labels('EPIC', 'REFINED', { reserved: false })).toEqual([
        'Reserve for a person',
        'Supersede',
      ]);
      expect(labels('EPIC', 'IMPLEMENTING', { confirming: 'supersede' })).toEqual([
        'Confirm supersede?',
      ]);
      expect(labels('EPIC', 'DROPPED')).toBeUndefined();
    });

    it('deletes a ticket, asking twice', () => {
      expect(labels('TICKET', 'REPORTED', { confirming: 'delete' })).toEqual(['Confirm delete?']);
    });
  });
});
