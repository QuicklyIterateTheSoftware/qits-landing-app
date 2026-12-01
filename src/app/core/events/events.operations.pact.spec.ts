import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { QitsOperationIdentity } from '@qits/angular';
import { addGoldenInteraction, assertPactFile } from '@qits/angular/testing';
import { client as eventsClient } from '../../api/events/client.gen';
import { provideHeyApiClient } from '../../api/events/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { eventsGoldenMasters as masters, isRecorded } from '../../../testing/golden-masters';
import { EVENT_DISTINCTIONS, eventDistinction } from './event-distinction';
import { LIST_PROJECT_EVENTS, RECENT_EVENTS } from './events.consumes';
import {
  EVENT_CHILDREN,
  EVENT_NAMES,
  PROJECT_EVENT,
  PROJECT_EVENTS_LIST,
  RECENT_EVENTS_LIST,
} from './events.operations';
import { eventsQuery, NO_FILTER, projectEventsQuery } from './project-events';

/**
 * qits-landing-app's pact with qits-events-service (epic qits-112), in
 * `pacts/qits-landing-app_qits-events-service.json`: the notifications menu's operation
 * (`events.operations.ts`, qits-2146), the newest 20 (`?limit=20`, which the golden master records
 * and the interaction requires). The operation is the only user of the qits-events client, so this
 * file is the whole pact. Moved here from `events.store.pact.spec.ts` with `EventsStore`,
 * unchanged.
 *
 * The empty list has an interaction too ("no events"): the menu's screenshot of it shows that
 * recorded body, and every body a screenshot shows is one the provider verifies.
 *
 * A project's Events page (qits-2312) reads its events (`PROJECT_EVENTS_LIST`, the query
 * `projectEventsQuery` builds: `attr=projectid=<id>&order=desc&limit=50`, plus `name` once types
 * are chosen) in the states "a project with recent events", "…, filtered by name" and "a project
 * with no events", and the type filter's choices (`EVENT_NAMES`) in "events of two names". The
 * project id in the query is the state's `projectId`, a provider-state expression. The pages ask by
 * the project's slug (qits-2948): that read is bound in "a project with recent events, read by its
 * slug", whose query carries the state's `projectSlug`; the id read stays bound, since a project
 * with no slug is still asked for by its id.
 *
 * An event's page (qits-2338) reads the event by its id (`PROJECT_EVENT`, `getEvent`): an event
 * of the project with a cause and two effects ("an event of a project with a cause and effects",
 * `show-project-event`) and an id qits-events does not hold ("no event with the given id", a 404
 * binding the status only: the page reads nothing of the body). Its chain (`walk-project-event-chain`)
 * reads the cause by its id ("the cause of a project event") and each node's effects
 * (`EVENT_CHILDREN`, `listEvents?parentId=`): the cause's (the event), the event's (its two
 * effects) and a leaf's ("an event of a project with no effects", none). Each id is the state's own
 * param.
 *
 * The notifications panel inside a project (qits-2906) reads that project's first page, the Events
 * page's query, through its own operation (`RECENT_EVENTS_LIST`, which reads `description` too) in
 * "a project with recent events" and "a project with no events". The root's Events page (qits-2906,
 * `show-events`) reads every project's newest through `PROJECT_EVENTS_LIST` with the query
 * `eventsQuery(null, …)` builds (`limit=20`), in "a few recent events" and "no events"; those
 * recordings hold no `nextCursor`, so these two interactions bind the list without it (the
 * project states bind it).
 *
 * The rows also read fields inside each event's `payload` (`eventDistinction`, qits-2908: a build's
 * `previousStatus → status`, a request's `previousState → state`, a transition's `statusBefore →
 * status`, …). The payload is a JSON string on the wire, so no matcher reaches into it; the last
 * block binds those fields instead against every recorded event the interactions here answer
 * with: each one of a name in `EVENT_DISTINCTIONS` must yield its line from its recorded payload,
 * so a re-recording that drops such a field fails here when the golden-master pin moves.
 *
 * Each interaction comes from the operation itself (`OP.operationId`, `OP.consumes`; `OP.provider`
 * checked against the spec's literal provider), and each test runs the operation's own `fetch`
 * against the mock server.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-events-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-events-operations-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` against the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(eventsClient),
    ],
  });
  eventsClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

/** The interaction for `op` in `state`, triggered by `interaction`; `op` must be `PROVIDER`'s. */
const given = (
  op: QitsOperationIdentity & { readonly consumes: readonly string[] },
  state: string,
  interaction: InteractionSlug,
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction },
    consumes: op.consumes,
  });
};

/** The project the "a project with recent events" states record (their `projectId` param). */
const PROJECT_ID = '00000000-0000-4000-8000-000000000005';
/** The project "a project with no events" records. */
const EMPTY_PROJECT_ID = '00000000-0000-4000-8000-000000000001';

/**
 * A project read by its slug (qits-2948): qits-events' "a project with recent events, read by its
 * slug" (qits-2947) holds the project's events naming it by its id and by its slug, and its
 * `ProjectChanged`. Its interactions skip themselves until the pinned golden masters record it.
 */
const BY_SLUG = 'a project with recent events, read by its slug';
const bySlugRecorded = isRecorded(BY_SLUG, 'listEvents', masters);

/** The states an event's page and its chain read (qits-2338). */
const WITH_CAUSE = 'an event of a project with a cause and effects';
const CAUSE = 'the cause of a project event';
const LEAF = 'an event of a project with no effects';
const NO_EVENT = 'no event with the given id';

/** `state`'s `param` of `operationId`'s recording. */
const param = (state: string, operationId: string, name: string): string =>
  masters.operation(state, operationId).params[name];

/**
 * The root Events page's read, bound without `nextCursor`: the recordings of the newest events
 * across projects hold none (the project states bind it).
 */
const ACROSS_PROJECTS = {
  ...PROJECT_EVENTS_LIST,
  consumes: LIST_PROJECT_EVENTS.filter((path) => path !== 'nextCursor'),
};

/** The menu's request: the newest {@link RECENT_EVENTS}. */
const NEWEST = { query: { limit: String(RECENT_EVENTS) } };

describe('qits-landing-app → qits-events-service pact: the notifications menu’s operation', () => {
  afterAll(() => {
    eventsClient.setConfig({ baseUrl: '' });
    try {
      assertPactFile(join(dir, `${CONSUMER}-${PROVIDER}.json`), COMMITTED, 'QITS_GOLDEN_UPDATE');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('open-notifications: the newest events', () =>
    given(RECENT_EVENTS_LIST, 'a few recent events', 'open-notifications').executeTest(
      async (server) => {
        const { data } = await at(server.url, () => RECENT_EVENTS_LIST.fetch(NEWEST));
        const events = data?.events ?? [];
        expect(events.length).toBeGreaterThan(0);
        expect(events.every((event) => (event.name ?? '').length > 0)).toBe(true);
      },
    ));

  it('open-notifications: inside a project, its newest events only (qits-2906)', () =>
    given(RECENT_EVENTS_LIST, 'a project with recent events', 'open-notifications').executeTest(
      async (server) => {
        const query = eventsQuery({ id: PROJECT_ID }, NO_FILTER, Date.now());
        const { data } = await at(server.url, () => RECENT_EVENTS_LIST.fetch({ query }));
        const events = data?.events ?? [];
        expect(events.length).toBeGreaterThan(0);
        expect(events.every((event) => (event.payload ?? '').includes(PROJECT_ID))).toBe(true);
      },
    ));

  it('open-notifications: inside a project with no events, an empty list', () =>
    given(RECENT_EVENTS_LIST, 'a project with no events', 'open-notifications').executeTest(
      async (server) => {
        const query = eventsQuery({ id: EMPTY_PROJECT_ID }, NO_FILTER, Date.now());
        const { data } = await at(server.url, () => RECENT_EVENTS_LIST.fetch({ query }));
        expect(data?.events).toEqual([]);
      },
    ));

  it('show-events: the newest events across every project (qits-2906)', () =>
    given(ACROSS_PROJECTS, 'a few recent events', 'show-events').executeTest(async (server) => {
      const query = eventsQuery(null, NO_FILTER, Date.now());
      const { data } = await at(server.url, () => PROJECT_EVENTS_LIST.fetch({ query }));
      expect(data?.events?.length).toBeGreaterThan(0);
    }));

  it('show-events: an empty list when there are no events', () =>
    given(ACROSS_PROJECTS, 'no events', 'show-events').executeTest(async (server) => {
      const query = eventsQuery(null, NO_FILTER, Date.now());
      const { data } = await at(server.url, () => PROJECT_EVENTS_LIST.fetch({ query }));
      expect(data?.events).toEqual([]);
    }));

  it('show-project-events: the project’s newest events, its own only', () =>
    given(PROJECT_EVENTS_LIST, 'a project with recent events', 'show-project-events').executeTest(
      async (server) => {
        const query = projectEventsQuery(PROJECT_ID, NO_FILTER, Date.now());
        const { data } = await at(server.url, () => PROJECT_EVENTS_LIST.fetch({ query }));
        const events = data?.events ?? [];
        expect(events.length).toBeGreaterThan(0);
        expect(events.every((event) => (event.payload ?? '').includes(PROJECT_ID))).toBe(true);
        expect(data?.nextCursor).toBeNull();
      },
    ));

  it.skipIf(!bySlugRecorded)(
    'show-project-events: read by the project’s slug, each event naming it by slug or id (qits-2948)',
    () =>
      given(PROJECT_EVENTS_LIST, BY_SLUG, 'show-project-events').executeTest(async (server) => {
        const slug = param(BY_SLUG, 'listEvents', 'projectSlug');
        const id = param(BY_SLUG, 'listEvents', 'projectId');
        const query = eventsQuery({ id, slug }, NO_FILTER, Date.now());
        expect(query.attr).toEqual([`projectid=${slug}`]);
        const { data } = await at(server.url, () => PROJECT_EVENTS_LIST.fetch({ query }));
        const payloads = (data?.events ?? []).map((event) => event.payload ?? '');
        expect(payloads.length).toBeGreaterThan(0);
        expect(payloads.every((payload) => payload.includes(slug) || payload.includes(id))).toBe(
          true,
        );
      }),
  );

  it.skipIf(!bySlugRecorded)(
    'open-notifications: inside a project, read by its slug (qits-2948)',
    () =>
      given(RECENT_EVENTS_LIST, BY_SLUG, 'open-notifications').executeTest(async (server) => {
        const slug = param(BY_SLUG, 'listEvents', 'projectSlug');
        const id = param(BY_SLUG, 'listEvents', 'projectId');
        const query = eventsQuery({ id, slug }, NO_FILTER, Date.now());
        const { data } = await at(server.url, () => RECENT_EVENTS_LIST.fetch({ query }));
        expect(data?.events?.length).toBeGreaterThan(0);
      }),
  );

  it('filter-project-events: the project’s events of the chosen type', () =>
    given(
      PROJECT_EVENTS_LIST,
      'a project with recent events, filtered by name',
      'filter-project-events',
    ).executeTest(async (server) => {
      const names = ['ReleaseRequestStateChanged'];
      const query = projectEventsQuery(PROJECT_ID, { ...NO_FILTER, names }, Date.now());
      const { data } = await at(server.url, () => PROJECT_EVENTS_LIST.fetch({ query }));
      const events = data?.events ?? [];
      expect(events.length).toBeGreaterThan(0);
      expect(events.every((event) => event.name === 'ReleaseRequestStateChanged')).toBe(true);
    }));

  it('show-project-events: an empty list when the project has no events', () =>
    given(PROJECT_EVENTS_LIST, 'a project with no events', 'show-project-events').executeTest(
      async (server) => {
        const query = projectEventsQuery(EMPTY_PROJECT_ID, NO_FILTER, Date.now());
        const { data } = await at(server.url, () => PROJECT_EVENTS_LIST.fetch({ query }));
        expect(data?.events).toEqual([]);
      },
    ));

  it('show-event-names: every stored event name', () =>
    given(EVENT_NAMES, 'events of two names', 'show-event-names').executeTest(async (server) => {
      const { data } = await at(server.url, () => EVENT_NAMES.fetch({}));
      expect(data?.names?.length).toBeGreaterThan(0);
    }));

  it('show-project-event: an event of the project, with its cause', () =>
    given(PROJECT_EVENT, WITH_CAUSE, 'show-project-event').executeTest(async (server) => {
      const id = param(WITH_CAUSE, 'getEvent', 'eventId');
      const { data, error } = await at(server.url, () => PROJECT_EVENT.fetch({ path: { id } }));
      expect(error).toBeUndefined();
      expect(data?.event?.id).toBe(id);
      expect(data?.event?.parentId).toBe(param(WITH_CAUSE, 'getEvent', 'causeId'));
      expect(data?.event?.payload).toContain(param(WITH_CAUSE, 'getEvent', 'projectId'));
    }));

  it('show-project-event: an event qits-events does not hold is a 404', () =>
    // The page reads nothing of a 404's body: the interaction binds the status only.
    given({ ...PROJECT_EVENT, consumes: [] }, NO_EVENT, 'show-project-event').executeTest(
      async (server) => {
        const id = param(NO_EVENT, 'getEvent', 'eventId');
        const { data, response } = await at(server.url, () =>
          PROJECT_EVENT.fetch({ path: { id } }),
        );
        expect(data).toBeUndefined();
        expect(response?.status).toBe(404);
      },
    ));

  it('walk-project-event-chain: the cause, by its id', () =>
    given(PROJECT_EVENT, CAUSE, 'walk-project-event-chain').executeTest(async (server) => {
      const id = param(CAUSE, 'getEvent', 'eventId');
      const { data } = await at(server.url, () => PROJECT_EVENT.fetch({ path: { id } }));
      expect(data?.event?.id).toBe(id);
      expect(data?.event?.parentId).toBeFalsy();
    }));

  it('walk-project-event-chain: what the cause caused', () =>
    given(EVENT_CHILDREN, CAUSE, 'walk-project-event-chain').executeTest(async (server) => {
      const parentId = param(CAUSE, 'listEvents', 'eventId');
      const { data } = await at(server.url, () => EVENT_CHILDREN.fetch({ query: { parentId } }));
      const events = data?.events ?? [];
      expect(events.length).toBeGreaterThan(0);
      expect(events.every((event) => event.parentId === parentId)).toBe(true);
    }));

  it('walk-project-event-chain: what the event caused', () =>
    given(EVENT_CHILDREN, WITH_CAUSE, 'walk-project-event-chain').executeTest(async (server) => {
      const parentId = param(WITH_CAUSE, 'listEvents', 'eventId');
      const { data } = await at(server.url, () => EVENT_CHILDREN.fetch({ query: { parentId } }));
      const events = data?.events ?? [];
      expect(events.length).toBeGreaterThan(0);
      expect(events.every((event) => event.parentId === parentId)).toBe(true);
    }));

  it('walk-project-event-chain: an event that caused nothing', () =>
    given(EVENT_CHILDREN, LEAF, 'walk-project-event-chain').executeTest(async (server) => {
      const parentId = param(LEAF, 'listEvents', 'eventId');
      const { data } = await at(server.url, () => EVENT_CHILDREN.fetch({ query: { parentId } }));
      expect(data?.events).toEqual([]);
    }));

  it('open-notifications: an empty list when there are no events', () =>
    given(RECENT_EVENTS_LIST, 'no events', 'open-notifications').executeTest(async (server) => {
      const { data } = await at(server.url, () => RECENT_EVENTS_LIST.fetch(NEWEST));
      expect(data?.events).toEqual([]);
    }));
});

/**
 * Every (state, operation) the interactions above answer with that lists or holds events published
 * as their publishers publish them. "a few recent events" is left out: qits-events writes its
 * payloads by hand (`{"application":…}`, `{"state":…}`, a `TicketReported` no service sends), not
 * in any publisher's shape, so its rows show their description and no line.
 */
const PACTED_EVENT_READS: readonly (readonly [string, string])[] = [
  ['a project with recent events', 'listEvents'],
  ['a project with recent events, filtered by name', 'listEvents'],
  [WITH_CAUSE, 'getEvent'],
  [WITH_CAUSE, 'listEvents'],
  [CAUSE, 'getEvent'],
  [CAUSE, 'listEvents'],
  [LEAF, 'listEvents'],
];

describe('the payload fields an event row reads (qits-2908)', () => {
  type Recorded = { readonly name?: string; readonly payload?: string };
  const recorded = (state: string, operationId: string): readonly Recorded[] => {
    const body = masters.body(state, operationId) as {
      readonly events?: readonly Recorded[];
      readonly event?: Recorded;
    };
    return body.events ?? (body.event ? [body.event] : []);
  };

  it('yields a line for every recorded event of a name the table holds', () => {
    let checked = 0;
    for (const [state, operationId] of PACTED_EVENT_READS) {
      for (const event of recorded(state, operationId)) {
        if (!event.name || !Object.hasOwn(EVENT_DISTINCTIONS, event.name)) continue;
        expect(eventDistinction(event), `${state} ${operationId} ${event.name}`).toBeTruthy();
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('reads a build’s, a request’s and a transition’s change as recorded', () => {
    const lines = recorded('a project with recent events', 'listEvents').map((event) =>
      eventDistinction(event),
    );
    expect(lines).toContain('RUNNING → SUCCEEDED · VERIFY');
    expect(lines).toContain('PENDING → READY');
    expect(lines).toContain('REPORTED → REFINED');
  });
});
