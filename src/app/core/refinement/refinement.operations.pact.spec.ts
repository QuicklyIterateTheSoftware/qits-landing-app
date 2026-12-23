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
import {
  ADD_REFINEMENT_ATTACHMENT,
  ADD_REFINEMENT_DESIGN,
  DELETE_REFINEMENT_ATTACHMENT,
  DELETE_REFINEMENT_DESIGN,
  DELETE_REFINEMENT_PROMPT_DRAFT,
  DISCARD_ROOM,
  ENSURE_REFINEMENT,
  PROJECT_REFINEMENTS,
  REFINEMENT_ATTACHMENTS,
  REFINEMENT_DESIGN,
  REFINEMENT_DESIGNS,
  REFINEMENT_PROMPT_DRAFT,
  REPLACE_REFINEMENT_ATTACHMENT,
  SAVE_REFINEMENT_PROMPT_DRAFT,
  START_WORK_REFINEMENT,
  STOP_REFINEMENT,
  UPDATE_REFINEMENT_DESIGN,
  WORK_REFINEMENT,
} from './refinement.operations';
import { draftText } from './refinement-room';

/**
 * The refinement room's part of qits-landing-app's pact with qits-projects-goservice (qits-3086,
 * `refinement.operations.ts`), in `pacts/qits-landing-app_qits-projects-goservice.json` beside the
 * other parts (see `src/testing/pact-part.ts`). Each test runs the operation's own `fetch` against
 * the pact mock server answering with qits-projects' golden master, with the request the state
 * recorded:
 *
 * - "a ticket with a design": a REPORTED ticket with its room (STARTING, queued at the desk) and
 *   one design. The room found and opened, the project's rooms, the session asked for and
 *   stopped, the room discarded; the designs listed, opened, added, renamed and deleted; the draft
 *   saved and a pasted image added.
 * - "a reported ticket": an item with no room (`refinement: null`).
 * - "a refined ticket": an open refused (409), by status only.
 * - "a refinement room with a prompt draft": the draft restored and thrown away (also what Send
 *   does once the prompt went out).
 * - "an epic with a sketch to inline": the room's images listed, a sketch saved again and deleted.
 *
 * Every provider state above is one qits-projects records; none was made up for this spec.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-projects-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS: readonly OwnedOperation[] = [
  'getWorkRefinement',
  'startWorkRefinement',
  'listProjectRefinements',
  'ensureRefinementSession',
  'stopRefinementSession',
  'discardRefinement',
  'listRefinementDesigns',
  'getRefinementDesign',
  'addRefinementDesign',
  'updateRefinementDesign',
  'deleteRefinementDesign',
  'getRefinementPromptDraft',
  'saveRefinementPromptDraft',
  'deleteRefinementPromptDraft',
  'listRefinementPromptAttachments',
  'addRefinementPromptAttachment',
  'replaceRefinementPromptAttachment',
  'deleteRefinementPromptAttachment',
];

const ROOM = 'a ticket with a design';
/** A room whose session qits-workspaces runs (qits-4855). */
const ELSEWHERE = 'a project whose agents qits-workspaces runs';
const NO_ROOM = 'a reported ticket';
const REFINED = 'a refined ticket';
const DRAFT = 'a refinement room with a prompt draft';
const SKETCH = 'an epic with a sketch to inline';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-refinement-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** What an interaction takes of an operation: its provider, operationId and `consumes`. */
interface Bound {
  readonly provider: string;
  readonly operationId: string;
  readonly consumes: readonly string[];
}

/** `op`'s interaction in `state`, triggered by `slug`; `consumes` overrides the operation's. */
const given = (
  op: Bound,
  state: string,
  slug: InteractionSlug,
  // A field the state does not record (`agentId` of a room on the desk's container) is read, not bound.
  consumes: readonly string[] = heldBy(masters, state, op.operationId, op.consumes),
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is not ${PROVIDER}'s`);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes,
  });
};

/** What `state` recorded `operationId` with: its params and its body. */
function sent<T = unknown>(state: string, operationId: string) {
  const op = masters.operation(state, operationId);
  return { params: op.params, body: op.body as T };
}

/** The room's row id, as `state` recorded it. */
const roomId = (state: string) =>
  Number(masters.operation(state, 'getRefinementPromptDraft').params['refinementId']);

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

describe('qits-landing-app → qits-projects-goservice pact: the refinement room', () => {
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
      WORK_REFINEMENT,
      START_WORK_REFINEMENT,
      PROJECT_REFINEMENTS,
      ENSURE_REFINEMENT,
      STOP_REFINEMENT,
      DISCARD_ROOM,
      REFINEMENT_DESIGNS,
      REFINEMENT_DESIGN,
      ADD_REFINEMENT_DESIGN,
      UPDATE_REFINEMENT_DESIGN,
      DELETE_REFINEMENT_DESIGN,
      REFINEMENT_PROMPT_DRAFT,
      SAVE_REFINEMENT_PROMPT_DRAFT,
      DELETE_REFINEMENT_PROMPT_DRAFT,
      REFINEMENT_ATTACHMENTS,
      ADD_REFINEMENT_ATTACHMENT,
      REPLACE_REFINEMENT_ATTACHMENT,
      DELETE_REFINEMENT_ATTACHMENT,
    ]) {
      expect(op.provider).toBe(PROVIDER);
    }
  });

  it('show-refinement-room: the item’s room is found, with its session and desk', () =>
    given(WORK_REFINEMENT, ROOM, 'show-refinement-room').executeTest(async (server) => {
      const { params } = sent(ROOM, 'getWorkRefinement');
      const { data } = await at(server.url, () =>
        WORK_REFINEMENT.fetch({ path: { qualifiedId: params['qualifiedId'] } }),
      );
      expect(data?.refinement?.id).toBe(Number(params['refinementId']));
      expect(data?.refinement?.entityId).toBe(params['ticketId']);
      expect(data?.refinement?.runtimeStatus).toBe('STARTING');
      expect(data?.refinement?.deskBase).toMatch(/^\/projects\/container\/[^/]+\/$/);
    }));

  it('show-refinement-room: a session qits-workspaces runs names its agent there', () =>
    given(
      WORK_REFINEMENT,
      ELSEWHERE,
      'show-refinement-room',
      WORK_REFINEMENT.consumes.filter(
        // The two the recording holds as null.
        (path) => path !== 'refinement.runtimeError' && path !== 'refinement.agentActivity',
      ),
    ).executeTest(async (server) => {
      const { params } = sent(ELSEWHERE, 'getWorkRefinement');
      const { data } = await at(server.url, () =>
        WORK_REFINEMENT.fetch({ path: { qualifiedId: params['qualifiedId'] } }),
      );
      expect(typeof data?.refinement?.agentId).toBe('string');
      expect(data?.refinement?.runtimeStatus).toBe('RUNNING');
    }));

  it('show-refinement-room: an item with no room answers null', () =>
    given(WORK_REFINEMENT, NO_ROOM, 'show-refinement-room', ['refinement']).executeTest(
      async (server) => {
        const { params } = sent(NO_ROOM, 'getWorkRefinement');
        const { data } = await at(server.url, () =>
          WORK_REFINEMENT.fetch({ path: { qualifiedId: params['qualifiedId'] } }),
        );
        expect(data?.refinement).toBeNull();
      },
    ));

  it('show-refinement-room: the project’s rooms, the room’s peers', () =>
    given(PROJECT_REFINEMENTS, ROOM, 'show-refinement-room').executeTest(async (server) => {
      const { params } = sent(ROOM, 'listProjectRefinements');
      const { data } = await at(server.url, () =>
        PROJECT_REFINEMENTS.fetch({ path: { projectId: params['projectId'] } }),
      );
      expect(data?.refinements).toHaveLength(1);
      expect(data?.refinements?.[0]?.entityId).toBe(params['ticketId']);
    }));

  it('start-refinement-room: Start refining opens the room', () =>
    given(START_WORK_REFINEMENT, ROOM, 'start-refinement-room').executeTest(async (server) => {
      const { params } = sent(ROOM, 'startWorkRefinement');
      const { data } = await at(server.url, () =>
        START_WORK_REFINEMENT.fetch({ path: { qualifiedId: params['qualifiedId'] } }),
      );
      expect(data?.refinement?.id).toBe(Number(params['refinementId']));
    }));

  it('start-refinement-room: an item past its first status is refused', () =>
    given(START_WORK_REFINEMENT, REFINED, 'start-refinement-room', []).executeTest(
      async (server) => {
        const { params } = sent(REFINED, 'startWorkRefinement');
        const { response } = await at(server.url, () =>
          START_WORK_REFINEMENT.fetch({ path: { qualifiedId: params['qualifiedId'] } }),
        );
        expect(response?.status).toBe(409);
      },
    ));

  it('ensure-refinement-session: the session is asked for', () =>
    given(ENSURE_REFINEMENT, ROOM, 'ensure-refinement-session').executeTest(async (server) => {
      const { params } = sent(ROOM, 'ensureRefinementSession');
      const { data } = await at(server.url, () =>
        ENSURE_REFINEMENT.fetch({ path: { id: Number(params['refinementId']) } }),
      );
      expect(data?.refinement?.deskStatus).toBe('QUEUED');
    }));

  it('stop-refinement-session: the session is stopped, the room stays', () =>
    given(STOP_REFINEMENT, ROOM, 'stop-refinement-session').executeTest(async (server) => {
      const { params } = sent(ROOM, 'stopRefinementSession');
      const { data } = await at(server.url, () =>
        STOP_REFINEMENT.fetch({ path: { id: Number(params['refinementId']) } }),
      );
      expect(data?.refinement?.runtimeStatus).toBe('STOPPED');
    }));

  it('discard-refinement-room: the room is torn down', () =>
    given(DISCARD_ROOM, ROOM, 'discard-refinement-room').executeTest(async (server) => {
      const { params } = sent(ROOM, 'discardRefinement');
      const { data } = await at(server.url, () =>
        DISCARD_ROOM.fetch({ path: { id: Number(params['refinementId']) } }),
      );
      expect(data?.success).toBe(true);
    }));

  it('show-refinement-designs: the designs, without their documents', () =>
    given(REFINEMENT_DESIGNS, ROOM, 'show-refinement-designs').executeTest(async (server) => {
      const { params } = sent(ROOM, 'listRefinementDesigns');
      const { data } = await at(server.url, () =>
        REFINEMENT_DESIGNS.fetch({ path: { id: Number(params['refinementId']) } }),
      );
      expect(data?.designs).toHaveLength(1);
      expect(data?.designs?.[0]?.id).toBe(params['designId']);
    }));

  it('open-refinement-design: one design with its document', () =>
    given(REFINEMENT_DESIGN, ROOM, 'open-refinement-design').executeTest(async (server) => {
      const { params } = sent(ROOM, 'getRefinementDesign');
      const { data } = await at(server.url, () =>
        REFINEMENT_DESIGN.fetch({
          path: { id: Number(params['refinementId']), designId: params['designId'] },
        }),
      );
      expect(data?.html).toContain('<button');
      expect(data?.version).toBe(0);
    }));

  it('add-refinement-design: a design is added', () =>
    given(ADD_REFINEMENT_DESIGN, ROOM, 'add-refinement-design').executeTest(async (server) => {
      const { params, body } = sent<{ title: string; html: string }>(ROOM, 'addRefinementDesign');
      const { response } = await at(server.url, () =>
        ADD_REFINEMENT_DESIGN.fetch({
          path: { id: Number(params['refinementId']) },
          body: { title: body.title, html: body.html },
        }),
      );
      expect(response?.status).toBe(201);
    }));

  it('rename-refinement-design: a design is rewritten from the version read', () =>
    given(UPDATE_REFINEMENT_DESIGN, ROOM, 'rename-refinement-design').executeTest(
      async (server) => {
        const { params, body } = sent<{ title: string; html: string; version: number }>(
          ROOM,
          'updateRefinementDesign',
        );
        const { data } = await at(server.url, () =>
          UPDATE_REFINEMENT_DESIGN.fetch({
            path: { id: Number(params['refinementId']), designId: params['designId'] },
            body: { title: body.title, html: body.html, version: body.version },
          }),
        );
        expect(data?.version).toBe(1);
      },
    ));

  it('delete-refinement-design: a design is deleted', () =>
    given(DELETE_REFINEMENT_DESIGN, ROOM, 'delete-refinement-design').executeTest(
      async (server) => {
        const { params } = sent(ROOM, 'deleteRefinementDesign');
        const { response } = await at(server.url, () =>
          DELETE_REFINEMENT_DESIGN.fetch({
            path: { id: Number(params['refinementId']), designId: params['designId'] },
          }),
        );
        expect(response?.status).toBe(204);
      },
    ));

  it('show-refinement-prompt: the saved draft is restored', () =>
    given(REFINEMENT_PROMPT_DRAFT, DRAFT, 'show-refinement-prompt').executeTest(async (server) => {
      const { data } = await at(server.url, () =>
        REFINEMENT_PROMPT_DRAFT.fetch({ path: { id: roomId(DRAFT) } }),
      );
      expect(typeof draftText(data?.draft?.content, data?.draft?.serializedPrompt)).toBe('string');
      expect(data?.draft?.updatedAt).toBeTruthy();
    }));

  it('save-refinement-prompt: typing saves the draft', () =>
    given(SAVE_REFINEMENT_PROMPT_DRAFT, ROOM, 'save-refinement-prompt').executeTest(
      async (server) => {
        const { params, body } = sent<{ content: string }>(ROOM, 'saveRefinementPromptDraft');
        const { data } = await at(server.url, () =>
          SAVE_REFINEMENT_PROMPT_DRAFT.fetch({
            path: { id: Number(params['refinementId']) },
            body: { content: body.content },
          }),
        );
        expect(data?.draft?.updatedAt).toBeTruthy();
      },
    ));

  for (const slug of ['discard-refinement-prompt', 'send-refinement-prompt'] as const) {
    it(`${slug}: the draft is thrown away`, () =>
      given(DELETE_REFINEMENT_PROMPT_DRAFT, DRAFT, slug).executeTest(async (server) => {
        const { response } = await at(server.url, () =>
          DELETE_REFINEMENT_PROMPT_DRAFT.fetch({ path: { id: roomId(DRAFT) } }),
        );
        expect(response?.status).toBe(204);
      }));
  }

  it('show-refinement-prompt: the room’s images, each with its bytes', () =>
    given(REFINEMENT_ATTACHMENTS, SKETCH, 'show-refinement-prompt').executeTest(async (server) => {
      const { params } = sent(SKETCH, 'listRefinementPromptAttachments');
      const { data } = await at(server.url, () =>
        REFINEMENT_ATTACHMENTS.fetch({ path: { id: Number(params['refinementId']) } }),
      );
      expect(data?.attachments).toHaveLength(1);
      expect(data?.attachments?.[0]?.source).toBe('SKETCH');
      expect(data?.attachments?.[0]?.dataBase64).toBeTruthy();
    }));

  it('add-refinement-image: a pasted image is added', () =>
    given(ADD_REFINEMENT_ATTACHMENT, ROOM, 'add-refinement-image').executeTest(async (server) => {
      const { params, body } = sent<{ label: string; source: string; dataBase64: string }>(
        ROOM,
        'addRefinementPromptAttachment',
      );
      const { response } = await at(server.url, () =>
        ADD_REFINEMENT_ATTACHMENT.fetch({
          path: { id: Number(params['refinementId']) },
          body: { label: body.label, source: body.source, dataBase64: body.dataBase64 },
        }),
      );
      expect(response?.status).toBe(201);
    }));

  it('replace-refinement-sketch: a sketch is saved again in place', () =>
    given(REPLACE_REFINEMENT_ATTACHMENT, SKETCH, 'replace-refinement-sketch').executeTest(
      async (server) => {
        const { params, body } = sent<{ label: string; source: string; dataBase64: string }>(
          SKETCH,
          'replaceRefinementPromptAttachment',
        );
        const { data } = await at(server.url, () =>
          REPLACE_REFINEMENT_ATTACHMENT.fetch({
            path: { id: Number(params['refinementId']), attachmentId: params['sketchId'] },
            body: { label: body.label, source: body.source, dataBase64: body.dataBase64 },
          }),
        );
        expect(data?.id).toBe(params['sketchId']);
      },
    ));

  it('delete-refinement-image: an image is deleted', () =>
    given(DELETE_REFINEMENT_ATTACHMENT, SKETCH, 'delete-refinement-image').executeTest(
      async (server) => {
        const { params } = sent(SKETCH, 'deleteRefinementPromptAttachment');
        const { response } = await at(server.url, () =>
          DELETE_REFINEMENT_ATTACHMENT.fetch({
            path: { id: Number(params['refinementId']), attachmentId: params['sketchId'] },
          }),
        );
        expect(response?.status).toBe(204);
      },
    ));
});
