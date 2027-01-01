import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction } from '@qits/angular/testing';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import {
  heldBy,
  isRecorded,
  NEEDS_STATE,
  NEEDS_STATES,
  RELEASE_NEEDS_STATE,
  projectsGoldenMasters as masters,
} from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import { GET_WORK_UNBLOCKABLE } from './work-detail.consumes';
import {
  EDIT_WORK_COMMENT,
  WORK_COMMENTS,
  WORK_CRITERIA,
  WORK_DETAIL,
  WORK_DOSSIER,
  WORK_DOSSIER_ASSETS,
} from './work-detail.operations';
import type { InteractionSlug } from '../../interactions';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';

/**
 * The work detail operations' part of qits-landing-app's pact with qits-projects-goservice (epics
 * qits-112, qits-965; `work-detail.operations.ts`, qits-2146): `WORK_DETAIL` and `WORK_CRITERIA`
 * (`getWork`, of the work item page and the Schedule tab), `WORK_COMMENTS` (`listWorkComments`),
 * `WORK_DOSSIER` (`listWorkDossier`), `WORK_DOSSIER_ASSETS` (`listWorkDossierAssets`) and
 * `EDIT_WORK_COMMENT` (`editWorkComment`), all by qualified id, in the same file as the other
 * operations' (`pacts/qits-landing-app_qits-projects-goservice.json`, see
 * `src/testing/pact-part.ts`). The interactions moved here from `work-detail.store.pact.spec.ts` with `WorkDetailStore`
 * (qits-2146), unchanged: the same descriptions, states, requests and bound fields.
 *
 * One detail state per archetype and per ticket type, and the status states whose pages the action
 * screenshots show, each with the item's own reads (`ACTION_TICKETS`, `ACTION_EPICS`, and "an epic
 * with features and tasks"' open feature; `ACTION_EPICS` also carries the verified epic of the
 * off-board features screenshot, not itself a status screenshot). Each test makes ONE of the
 * reads the work item page makes, through the operation's own `fetch`, against a pact mock server
 * answering with qits-projects' golden master: a path from a provider state matches any path, so
 * one interaction per test keeps each answer to its own request. A read binds the fields its
 * operation's `consumes` names that the state's recording holds (`heldBy`), so a field a recording
 * does not have yet (`authorAgentOf`, `editable`: qits-1452, not yet in the installed golden-masters
 * devDependency) is simply left unbound there, rather than failing the test.
 *
 * What the item needs (epic qits-1899, `needs[]`) is bound in `NEEDS_STATES` only, and open-ended
 * there (`openEndedNeeds`): every other state records it empty, which would pin it empty. No
 * interaction reads a campaign, a milestone or `dependsOn` any more (qits-1908 deletes them).
 *
 * The Schedule tab's criteria read (`WORK_CRITERIA`) is the same `getWork`, binding only the
 * acceptance criteria, of an epic and of a REFINED ticket.
 *
 * The thread's edit, `EDIT_WORK_COMMENT`, runs against "a ticket with a comment", with the body the
 * recording sent, trimmed, as the thread sends it: the request qits-projects-frontend's thread
 * made (a merge patch sent as plain `application/json`). Its other write, `addWorkComment`
 * (`comment-on-work-item`), and the Desk's `show-open-issues` read of an issue are
 * `work.operations.pact.spec.ts`'s (`ADD_WORK_COMMENT`, `WORK_ITEM`; qits-2146), unchanged.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-projects-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS: readonly OwnedOperation[] = [
  { operationId: 'getWork', interactions: ['show-work-item', 'show-schedule-criteria'] },
  'listWorkComments',
  'listWorkDossier',
  'listWorkDossierAssets',
  'editWorkComment',
];

const COMMENTED = 'a ticket with a comment';

const EPIC = 'an epic in detail';
const TICKETS = [
  'a bug ticket in detail',
  'an improvement ticket in detail',
  'a maintenance ticket in detail',
];
/** The tickets of the action screenshots, one status state each. */
const ACTION_TICKETS = [
  'an implemented ticket',
  'a reported ticket',
  'a verified ticket',
  'a dropped ticket',
];
/**
 * The epics of the action screenshots, one status state each, and the verified epic of the
 * off-board features screenshot (`work-item.page.browser.spec.ts`'s "an epic off the board"),
 * which needs the same reads but is not a status screenshot itself.
 */
const ACTION_EPICS = ['a refined epic', 'a ready for dev epic', 'a verified epic'];
const OTHERS = [...ACTION_TICKETS, ...ACTION_EPICS];
/** The open feature of the action screenshots (the state's `qualifiedId` names it). */
const OPEN_FEATURE = 'an epic with features and tasks';
const UNBLOCKABLE = ['a feature in detail', 'a task in detail', OPEN_FEATURE];
/**
 * States recording the item alone, no thread or dossier: the IN_FLIGHT ticket of the wrapper
 * closings (qits-1873), whose page says how its closing stands, and the epic an idea inspired
 * (qits-2039), whose page links that idea ("Inspired by").
 */
const ITEM_ONLY = [
  'a project with VERIFIED tickets in every wrapper verdict',
  'a project with ideas',
];

/** A ticket made from an error issue (qits-2538): the item alone, its `errorIssue` bound. */
const FROM_ERROR_ISSUE = 'a ticket made from an error issue';

/** A ticket one of whose branches somebody gave up (qits-5025): the item alone, its row bound. */
const GIVEN_UP = 'a ticket with a given-up branch';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-work-detail-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

// A field a state's recording does not hold is left unbound (`heldBy`), never hand-written: it
// binds the moment the recording grows it. `authorAgentOf`/`editable` (qits-1452) are not yet in
// the installed `@qits/projects-golden-masters` — a devDependency qits-maintenance bumps only once
// qits-projects-service releases this — so no interaction binds them until then.
const given = (
  state: string,
  operationId: string,
  consumes: readonly string[],
  slug: InteractionSlug = 'show-work-item',
) =>
  addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes: heldBy(
      masters,
      state,
      operationId,
      NEEDS_STATES.includes(state)
        ? consumes
        : consumes.filter((path) => !path.startsWith('needs[]')),
    ),
  });

interface WrittenPact {
  readonly interactions: readonly {
    readonly comments?: {
      readonly references?: { readonly ['qits-call']?: { readonly operationId?: string } };
    };
    readonly response: {
      readonly body?: { readonly content?: { readonly needs?: unknown } };
      readonly matchingRules?: {
        readonly body?: Record<string, { combine: string; matchers: object[] }>;
      };
    };
  }[];
}

/**
 * `addGoldenInteraction` pins `needs` to the length qits-projects recorded. An item's needs grow
 * and shrink with the seed (epic qits-1899), so every `getWork` answer that binds them matches
 * them by type, any length (`min` 0, no `max`). Runs on the pact this spec just generated, before
 * `assertPactPart`, so the mock server still answered with the whole recording.
 */
function openEndedNeeds(generated: string): void {
  const written = JSON.parse(readFileSync(generated, 'utf8')) as WrittenPact;
  for (const interaction of written.interactions) {
    if (interaction.comments?.references?.['qits-call']?.operationId !== 'getWork') continue;
    const rules = interaction.response.matchingRules?.body;
    if (!rules || !Array.isArray(interaction.response.body?.content?.needs)) continue;
    // Needs of several kinds are matched one by one (`arrayContains`), in any number already.
    if (JSON.stringify(rules['$.needs'] ?? '').includes('arrayContains')) continue;
    rules['$.needs'] = { combine: 'AND', matchers: [{ match: 'type', min: 0 }] };
  }
  writeFileSync(generated, JSON.stringify(written, null, 2));
}

/** The Schedule tab's read of an item's acceptance criteria (`WORK_CRITERIA`). */
const givenCriteria = (state: string) =>
  addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: WORK_CRITERIA.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-schedule-criteria' },
    consumes: WORK_CRITERIA.consumes,
  });

/** A comment write on the thread: Comment, or Save on an edited comment. */
const givenWrite = (slug: InteractionSlug, operationId: string) =>
  addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state: COMMENTED,
    operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes: heldBy(masters, COMMENTED, operationId, EDIT_WORK_COMMENT.consumes),
  });

/** What the recording of `operationId` sent as the comment's body. */
const sentBody = (operationId: string) =>
  (masters.operation(COMMENTED, operationId).body as { body: string }).body;

/** Runs `call` against the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withFetch()),
      provideHeyApiClient(projectsClient),
      provideTestPlatformOrigins(),
    ],
  });
  projectsClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

/** `state`'s param `name` for `operationId`. */
const param = (state: string, operationId: string, name: string) =>
  masters.operation(state, operationId).params[name];

/** The reference a state reads the item by: its qualified id. */
const refOf = (state: string, operationId: string) => param(state, operationId, 'qualifiedId');

describe('qits-landing-app → qits-projects-goservice pact: the work detail operations', () => {
  afterAll(() => {
    projectsClient.setConfig({ baseUrl: '' });
    try {
      openEndedNeeds(join(dir, `${CONSUMER}-${PROVIDER}.json`));
      assertPactPart(
        join(dir, `${CONSUMER}-${PROVIDER}.json`),
        COMMITTED,
        OPERATIONS,
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('declares the provider this spec binds', () => {
    for (const op of [
      WORK_DETAIL,
      WORK_CRITERIA,
      WORK_COMMENTS,
      WORK_DOSSIER,
      WORK_DOSSIER_ASSETS,
      EDIT_WORK_COMMENT,
    ]) {
      expect(op.provider).toBe(PROVIDER);
    }
  });

  it.each([EPIC, ...TICKETS, ...OTHERS, ...UNBLOCKABLE, ...ITEM_ONLY])(
    'show-work-item: the item of %s',
    (state) =>
      given(
        state,
        WORK_DETAIL.operationId,
        UNBLOCKABLE.includes(state) ? GET_WORK_UNBLOCKABLE : WORK_DETAIL.consumes,
      ).executeTest(async (server) => {
        const qualifiedId = refOf(state, 'getWork');
        const { data } = await at(server.url, () => WORK_DETAIL.fetch({ path: { qualifiedId } }));
        expect(data?.archetype).toBeTruthy();
      }),
  );

  // A ticket made from an error issue (qits-2538): its `errorIssue`, the fingerprint the ticket's
  // "Made from error issue" link opens. The state records the item alone, no thread or dossier.
  it('show-work-item: the item of a ticket made from an error issue', () =>
    given(FROM_ERROR_ISSUE, WORK_DETAIL.operationId, WORK_DETAIL.consumes).executeTest(
      async (server) => {
        const qualifiedId = refOf(FROM_ERROR_ISSUE, 'getWork');
        const { data } = await at(server.url, () => WORK_DETAIL.fetch({ path: { qualifiedId } }));
        expect(data?.archetype).toBe('TICKET');
        expect(data?.errorIssue).toBe(param(FROM_ERROR_ISSUE, 'getWork', 'errorIssue'));
      },
    ));

  // A given-up branch (qits-5025): what the page's Given up branches shows of it.
  it('show-work-item: the item of a ticket with a given-up branch', () =>
    given(GIVEN_UP, WORK_DETAIL.operationId, WORK_DETAIL.consumes).executeTest(async (server) => {
      const qualifiedId = refOf(GIVEN_UP, 'getWork');
      const { data } = await at(server.url, () => WORK_DETAIL.fetch({ path: { qualifiedId } }));
      expect(data?.givenUpBranches).toHaveLength(1);
      expect(data?.givenUpBranches?.[0].branch).toBe(`ticket/${qualifiedId}`);
    }));

  // What the item needs (epic qits-1899): a READY_FOR_DEV ticket needing another ticket at
  // VERIFIED, not met. Recorded by qits-projects from 2026.1106.140436 on: until the pin reaches
  // it, the test skips itself and the committed pact holds no such interaction.
  it.skipIf(!isRecorded(NEEDS_STATE, 'getWork'))(
    'show-work-item: the needs of a ticket that needs another',
    () =>
      given(NEEDS_STATE, WORK_DETAIL.operationId, WORK_DETAIL.consumes).executeTest(
        async (server) => {
          const qualifiedId = refOf(NEEDS_STATE, 'getWork');
          const { data } = await at(server.url, () => WORK_DETAIL.fetch({ path: { qualifiedId } }));
          expect(data?.unmetNeeds).toBe(1);
          expect(data?.blocked).toBe(true);
          expect(data?.blockSource).toBe('UNMET_NEEDS');
          expect(data?.blockReason).toBeTruthy();
          expect(data?.needs?.[0]).toMatchObject({ status: 'VERIFIED', met: false });
          expect(data?.needs?.[0]?.currentStatus).toBeTruthy();
        },
      ),
  );

  // Needs that are no work items (qits-5194).
  it('show-work-item: the needs of a ticket that waits for a release', () =>
    given(RELEASE_NEEDS_STATE, WORK_DETAIL.operationId, WORK_DETAIL.consumes).executeTest(
      async (server) => {
        const qualifiedId = refOf(RELEASE_NEEDS_STATE, 'getWork');
        const { data } = await at(server.url, () => WORK_DETAIL.fetch({ path: { qualifiedId } }));
        const kinds = new Set(data?.needs?.map((need) => need.kind));
        expect(kinds).toEqual(new Set(['BRANCH', 'DATE', 'RELEASE_REQUEST']));
        expect(data?.blocked).toBe(true);
        expect(data?.blockSource).toBe('UNMET_NEEDS');
        expect(data?.blockReason).toBeTruthy();
        const lost = data?.needs?.find((need) => need.state === 'IMPOSSIBLE');
        expect(lost?.reason).toBeTruthy();
      },
    ));

  it.each([EPIC, 'an improvement ticket in detail'])(
    'show-schedule-criteria: the acceptance criteria of %s',
    (state) =>
      givenCriteria(state).executeTest(async (server) => {
        const qualifiedId = refOf(state, 'getWork');
        const { data } = await at(server.url, () => WORK_CRITERIA.fetch({ path: { qualifiedId } }));
        expect(data?.acceptanceCriteria?.length).toBeGreaterThan(0);
      }),
  );

  it.each([EPIC, ...TICKETS, ...OTHERS, ...UNBLOCKABLE])(
    'show-work-item: the comments of %s',
    (state) =>
      given(state, WORK_COMMENTS.operationId, WORK_COMMENTS.consumes).executeTest(
        async (server) => {
          const qualifiedId = refOf(state, 'listWorkComments');
          const { data, error } = await at(server.url, () =>
            WORK_COMMENTS.fetch({ path: { qualifiedId } }),
          );
          expect(error).toBeUndefined();
          expect(data?.entries).toBeDefined();
        },
      ),
  );

  it('show-work-item: the dossier pages of an epic', () =>
    given(EPIC, WORK_DOSSIER.operationId, WORK_DOSSIER.consumes).executeTest(async (server) => {
      const qualifiedId = refOf(EPIC, 'listWorkDossier');
      const { data } = await at(server.url, () => WORK_DOSSIER.fetch({ path: { qualifiedId } }));
      expect(data?.pages?.length).toBe(3);
    }));

  it('show-work-item: the dossier figures of an epic', () =>
    given(EPIC, WORK_DOSSIER_ASSETS.operationId, WORK_DOSSIER_ASSETS.consumes).executeTest(
      async (server) => {
        const qualifiedId = refOf(EPIC, 'listWorkDossierAssets');
        const { data } = await at(server.url, () =>
          WORK_DOSSIER_ASSETS.fetch({ path: { qualifiedId } }),
        );
        expect(data?.assets?.[0]?.id).toBeTruthy();
      },
    ));

  // The action screenshots' epics: a dossier with no page and no figure.
  it.each(ACTION_EPICS)('show-work-item: the dossier pages of %s', (state) =>
    given(state, WORK_DOSSIER.operationId, WORK_DOSSIER.consumes).executeTest(async (server) => {
      const qualifiedId = refOf(state, 'listWorkDossier');
      const { data, error } = await at(server.url, () =>
        WORK_DOSSIER.fetch({ path: { qualifiedId } }),
      );
      expect(error).toBeUndefined();
      expect(data?.pages).toBeDefined();
    }),
  );

  it.each(ACTION_EPICS)('show-work-item: the dossier figures of %s', (state) =>
    given(state, WORK_DOSSIER_ASSETS.operationId, WORK_DOSSIER_ASSETS.consumes).executeTest(
      async (server) => {
        const qualifiedId = refOf(state, 'listWorkDossierAssets');
        const { data, error } = await at(server.url, () =>
          WORK_DOSSIER_ASSETS.fetch({ path: { qualifiedId } }),
        );
        expect(error).toBeUndefined();
        expect(data?.assets).toBeDefined();
      },
    ),
  );

  it.each([...TICKETS, ...ACTION_TICKETS])('show-work-item: the dossier pages of %s', (state) =>
    given(state, WORK_DOSSIER.operationId, WORK_DOSSIER.consumes).executeTest(async (server) => {
      const qualifiedId = refOf(state, 'listWorkDossier');
      const { data, error } = await at(server.url, () =>
        WORK_DOSSIER.fetch({ path: { qualifiedId } }),
      );
      expect(error).toBeUndefined();
      expect(data?.pages).toBeDefined();
    }),
  );

  // Ticket dossier figures (qits-5883): binds once `@qits/projects-goservice-golden-masters`
  // includes `listWorkDossierAssets` for ticket states.
  for (const state of [...TICKETS, ...ACTION_TICKETS]) {
    it.skipIf(!isRecorded(state, 'listWorkDossierAssets'))(
      `show-work-item: the dossier figures of ${state}`,
      () =>
        given(state, WORK_DOSSIER_ASSETS.operationId, WORK_DOSSIER_ASSETS.consumes).executeTest(
          async (server) => {
            const qualifiedId = refOf(state, 'listWorkDossierAssets');
            const { data, error } = await at(server.url, () =>
              WORK_DOSSIER_ASSETS.fetch({ path: { qualifiedId } }),
            );
            expect(error).toBeUndefined();
            expect(data?.assets).toBeDefined();
          },
        ),
    );
  }

  it('edit-comment: rewrites a comment as a merge patch', () =>
    givenWrite('edit-comment', EDIT_WORK_COMMENT.operationId).executeTest(async (server) => {
      const ref = refOf(COMMENTED, 'editWorkComment');
      const commentId = param(COMMENTED, 'editWorkComment', 'commentId');
      const text = sentBody('editWorkComment').trim();
      // A JSON merge patch of the body alone, sent as plain `application/json`.
      const { data, error } = await at(server.url, () =>
        EDIT_WORK_COMMENT.fetch({
          path: { qualifiedId: ref, commentId },
          body: { body: text },
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      expect(error).toBeUndefined();
      expect(data?.comment).toBeTruthy();
    }));
});
