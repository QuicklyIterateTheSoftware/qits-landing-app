import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction } from '@qits/angular/testing';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { heldBy, projectsGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import type { ArchetypeEntry } from './archetypes.consumes';
import {
  ADD_DOSSIER_PAGE,
  BLOCK_WORK,
  DELETE_DOSSIER_PAGE,
  DELETE_WORK,
  DELETE_WORK_COMMENT,
  EDIT_DOSSIER_PAGE,
  EDIT_WORK,
  MOVE_DOSSIER_PAGE,
  RESERVE_WORK,
  RESHAPE_SOURCE,
  RESHAPE_WORK,
  SUPERSEDE_WORK,
} from './work-edits.operations';
import {
  addPageParams,
  blockParams,
  deleteCommentParams,
  deletePageParams,
  deleteParams,
  editPageParams,
  editParams,
  editPatch,
  movePageParams,
  reserveParams,
  reshapeBody,
  reshapeParams,
} from './work-edits';

/**
 * The work item page's changes' part of qits-landing-app's pact with qits-projects-goservice
 * (qits-3087, `work-edits.operations.ts`), in `pacts/qits-landing-app_qits-projects-goservice.json`
 * beside the other parts (see `src/testing/pact-part.ts`). Each test runs the operation's own
 * `fetch` with the params `work-edits.ts` builds, as the page sends them, against the pact mock
 * server answering with qits-projects' golden master; each request is the one the state recorded:
 *
 * - `block-work-item` (`BLOCK_WORK`): Block with its reason, in "a reported ticket", and Unblock
 *   with a note, in "a bug ticket in detail";
 * - `edit-work-item` (`EDIT_WORK`): Edit of the title alone, in "a reported ticket" (a merge
 *   patch sends only what changed);
 * - `reserve-work-item` (`RESERVE_WORK`): Reserve for a person, in "a ready for dev ticket";
 * - `reshape-work-item` (`RESHAPE_SOURCE`, `RESHAPE_WORK`): the read of the item whole on the
 *   press, and its restatement as a root ticket, in "a reported ticket";
 * - `delete-work-item` (`DELETE_WORK`), in "a reported ticket";
 * - `delete-work-comment` (`DELETE_WORK_COMMENT`), in "a ticket with a comment";
 * - the dossier's writes (`ADD_DOSSIER_PAGE`, `EDIT_DOSSIER_PAGE`, `MOVE_DOSSIER_PAGE`,
 *   `DELETE_DOSSIER_PAGE`), in "a bug ticket in detail".
 *
 * Not bound yet: Edit's assignee by type and id (qits-5034), which qits-projects records in no
 * state; the plain specs cover it, and an interaction follows the recording.
 *
 * Not bound: `SUPERSEDE_WORK` (an epic's `SUPERSEDED` move). qits-projects records no supersede,
 * so the page's plain spec covers it; an interaction follows the recording.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-projects-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS: readonly OwnedOperation[] = [
  'setWorkBlocked',
  'deleteWork',
  'deleteWorkComment',
  'putWork',
  'createWorkDossierPage',
  'putWorkDossierPage',
  'moveWorkDossierPage',
  'deleteWorkDossierPage',
  { operationId: 'patchWork', interactions: ['edit-work-item', 'reserve-work-item'] },
  { operationId: 'getWork', interactions: ['reshape-work-item'] },
];

const REPORTED = 'a reported ticket';
const IN_DETAIL = 'a bug ticket in detail';
const COMMENTED = 'a ticket with a comment';
const READY = 'a ready for dev ticket';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-work-edits-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** What an interaction takes of an operation: its provider, operationId and `consumes`. */
interface Bound {
  readonly provider: string;
  readonly operationId: string;
  readonly consumes: readonly string[];
}

/** `op`'s interaction in `state`, triggered by `slug`. */
const given = (op: Bound, state: string, slug: InteractionSlug) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is not ${PROVIDER}'s`);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    // What a recording from before the holder's id lacks is left unbound (qits-5034).
    consumes: heldBy(masters, state, op.operationId, op.consumes),
  });
};

/** What `state` recorded `operationId` sending, and its qualified id. */
function sent<T>(state: string, operationId: string) {
  const op = masters.operation(state, operationId);
  return { qualifiedId: op.params['qualifiedId'], body: op.body as T, path: op.path };
}

/** The dossier page a recorded path names: the segment after `/dossier/`. */
const pageOf = (path: string) => /\/dossier\/([^/]+)/.exec(path)![1];

/** Runs `call` against the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(projectsClient),
    ],
  });
  projectsClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-projects-goservice pact: the work item page’s changes', () => {
  afterAll(() => {
    projectsClient.setConfig({ baseUrl: '' });
    try {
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
      BLOCK_WORK,
      EDIT_WORK,
      RESERVE_WORK,
      RESHAPE_SOURCE,
      RESHAPE_WORK,
      SUPERSEDE_WORK,
      DELETE_WORK,
      DELETE_WORK_COMMENT,
      ADD_DOSSIER_PAGE,
      EDIT_DOSSIER_PAGE,
      MOVE_DOSSIER_PAGE,
      DELETE_DOSSIER_PAGE,
    ]) {
      expect(op.provider).toBe(PROVIDER);
    }
  });

  it('block-work-item: Block, with what is in the way', () =>
    given(BLOCK_WORK, REPORTED, 'block-work-item').executeTest(async (server) => {
      const { qualifiedId, body } = sent<{ reason: string }>(REPORTED, 'setWorkBlocked');
      const { data } = await at(server.url, () =>
        BLOCK_WORK.fetch(blockParams(qualifiedId, true, body.reason)),
      );
      expect(data?.block?.blocked).toBe(true);
    }));

  it('block-work-item: Unblock, with a note', () =>
    given(BLOCK_WORK, IN_DETAIL, 'block-work-item').executeTest(async (server) => {
      const { qualifiedId, body } = sent<{ reason: string }>(IN_DETAIL, 'setWorkBlocked');
      const { data } = await at(server.url, () =>
        BLOCK_WORK.fetch(blockParams(qualifiedId, false, body.reason)),
      );
      expect(data?.block?.blocked).toBe(false);
    }));

  it('edit-work-item: Edit sends the changed title alone', () =>
    given(EDIT_WORK, REPORTED, 'edit-work-item').executeTest(async (server) => {
      const { qualifiedId, body } = sent<{ title: string }>(REPORTED, 'patchWork');
      const before = {
        title: 'An older title',
        description: 'Raise the limit.',
        impetus: 'It fails.',
        ticketType: 'BUG',
        assignee: null,
        assigneeById: true,
      };
      const patch = editPatch('TICKET', before, { ...before, title: body.title });
      expect(patch).toEqual({ title: body.title });
      const { data } = await at(server.url, () => EDIT_WORK.fetch(editParams(qualifiedId, patch)));
      expect(data?.qualifiedId).toBeTruthy();
    }));

  it('reserve-work-item: Reserve for a person tags the item', () =>
    given(RESERVE_WORK, READY, 'reserve-work-item').executeTest(async (server) => {
      const { qualifiedId } = sent(READY, 'patchWork');
      const { data } = await at(server.url, () =>
        RESERVE_WORK.fetch(reserveParams(qualifiedId, [], true)),
      );
      expect(data?.tags).toEqual(['RESERVED_FOR_HUMAN']);
    }));

  it('reshape-work-item: the item is read whole on the press', () =>
    given(RESHAPE_SOURCE, REPORTED, 'reshape-work-item').executeTest(async (server) => {
      const { qualifiedId } = sent(REPORTED, 'getWork');
      const { data } = await at(server.url, () => RESHAPE_SOURCE.fetch({ path: { qualifiedId } }));
      expect(data?.archetype).toBe('TICKET');
      expect(data?.title).toBeTruthy();
    }));

  it('reshape-work-item: the item is restated whole, a root ticket', () =>
    given(RESHAPE_WORK, REPORTED, 'reshape-work-item').executeTest(async (server) => {
      const { qualifiedId, body } = sent<Record<string, unknown>>(REPORTED, 'putWork');
      // The restatement the page builds from the item as read, kept a root ticket.
      const ticket = masters
        .body('the archetype registry', 'listWorkArchetypes')
        .archetypes.find((entry: ArchetypeEntry) => entry.archetype === 'TICKET');
      // The state recorded its read before its Edit and its Reshape after it: the item as the
      // Reshape found it holds the edited title and description, which the restatement carries.
      const read = masters.body(REPORTED, 'getWork');
      const source = { ...read, title: body['title'], description: body['description'] };
      const reshape = reshapeBody(source, ticket, null);
      expect(reshape.body).toEqual(body);
      const { data } = await at(server.url, () =>
        RESHAPE_WORK.fetch(reshapeParams(qualifiedId, reshape.body)),
      );
      expect(data?.archetype).toBe('TICKET');
    }));

  it('delete-work-item: Delete removes the item', () =>
    given(DELETE_WORK, REPORTED, 'delete-work-item').executeTest(async (server) => {
      const { qualifiedId } = sent(REPORTED, 'deleteWork');
      const { response } = await at(server.url, () => DELETE_WORK.fetch(deleteParams(qualifiedId)));
      expect(response?.status).toBe(200);
    }));

  it('delete-work-comment: Delete removes a comment from the thread', () =>
    given(DELETE_WORK_COMMENT, COMMENTED, 'delete-work-comment').executeTest(async (server) => {
      const { params } = masters.operation(COMMENTED, 'deleteWorkComment');
      const { response } = await at(server.url, () =>
        DELETE_WORK_COMMENT.fetch(deleteCommentParams(params['qualifiedId'], params['commentId'])),
      );
      expect(response?.status).toBe(200);
    }));

  it('add-dossier-page: a page is added to the dossier', () =>
    given(ADD_DOSSIER_PAGE, IN_DETAIL, 'add-dossier-page').executeTest(async (server) => {
      const { qualifiedId, body } = sent<{ title: string; body: string }>(
        IN_DETAIL,
        'createWorkDossierPage',
      );
      const { data } = await at(server.url, () =>
        ADD_DOSSIER_PAGE.fetch(addPageParams(qualifiedId, body.title, body.body)),
      );
      expect(data?.slug).toBeTruthy();
    }));

  it('edit-dossier-page: a page’s body is rewritten against the version read', () =>
    given(EDIT_DOSSIER_PAGE, IN_DETAIL, 'edit-dossier-page').executeTest(async (server) => {
      const { qualifiedId, body, path } = sent<{ body: string; version: number }>(
        IN_DETAIL,
        'putWorkDossierPage',
      );
      const before = { title: 'Reproduction', body: 'An older body.' };
      const { data } = await at(server.url, () =>
        EDIT_DOSSIER_PAGE.fetch(
          editPageParams(
            qualifiedId,
            pageOf(path),
            before,
            { ...before, body: body.body },
            body.version,
          ),
        ),
      );
      expect(data?.version).toBe(body.version + 1);
    }));

  it('move-dossier-page: a page moves up', () =>
    given(MOVE_DOSSIER_PAGE, IN_DETAIL, 'move-dossier-page').executeTest(async (server) => {
      const { qualifiedId, body, path } = sent<{ position: number }>(
        IN_DETAIL,
        'moveWorkDossierPage',
      );
      const { data } = await at(server.url, () =>
        MOVE_DOSSIER_PAGE.fetch(movePageParams(qualifiedId, pageOf(path), body.position)),
      );
      expect(typeof data?.version).toBe('number');
    }));

  it('delete-dossier-page: a page is removed', () =>
    given(DELETE_DOSSIER_PAGE, IN_DETAIL, 'delete-dossier-page').executeTest(async (server) => {
      const { qualifiedId, path } = sent(IN_DETAIL, 'deleteWorkDossierPage');
      const { response } = await at(server.url, () =>
        DELETE_DOSSIER_PAGE.fetch(deletePageParams(qualifiedId, pageOf(path))),
      );
      expect(response?.status).toBe(200);
    }));
});
