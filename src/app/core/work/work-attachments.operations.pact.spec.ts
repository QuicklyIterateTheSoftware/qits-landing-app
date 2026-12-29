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
import { isRecorded, projectsGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart } from '../../../testing/pact-part';
import { addAttachmentParams, deleteAttachmentParams } from './work-attachments';
import {
  ADD_WORK_ATTACHMENT,
  DELETE_WORK_ATTACHMENT,
  WORK_ATTACHMENTS,
} from './work-attachments.operations';

/**
 * The work item attachments part of qits-landing-app's pact with qits-projects-goservice
 * (qits-5882; `work-attachments.operations.ts`), in
 * `pacts/qits-landing-app_qits-projects-goservice.json` beside the other operations' parts:
 * `WORK_ATTACHMENTS` (`listWorkAttachments`), `ADD_WORK_ATTACHMENT` (`addWorkAttachment`), and
 * `DELETE_WORK_ATTACHMENT` (`deleteWorkAttachment`), run against qits-projects'
 * "a work item with an attachment" golden master.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-projects-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS = ['listWorkAttachments', 'addWorkAttachment', 'deleteWorkAttachment'];
const STATE = 'a work item with an attachment';
const RECORDED = isRecorded(STATE, 'listWorkAttachments', masters);

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-work-attachments-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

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

describe('qits-landing-app → qits-projects-goservice pact: work item attachments', () => {
  afterAll(() => {
    projectsClient.setConfig({ baseUrl: '' });
    try {
      if (RECORDED)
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
    expect(WORK_ATTACHMENTS.provider).toBe(PROVIDER);
    expect(ADD_WORK_ATTACHMENT.provider).toBe(PROVIDER);
    expect(DELETE_WORK_ATTACHMENT.provider).toBe(PROVIDER);
  });

  it.skipIf(!RECORDED)('show-work-attachments: lists a work item’s file attachments', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: WORK_ATTACHMENTS.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-work-attachments' },
      consumes: WORK_ATTACHMENTS.consumes,
    }).executeTest(async (server) => {
      const recorded = masters.operation(STATE, WORK_ATTACHMENTS.operationId);
      const { data, error } = await at(server.url, () =>
        WORK_ATTACHMENTS.fetch({ path: { qualifiedId: recorded.params['qualifiedId'] } }),
      );
      expect(error).toBeUndefined();
      expect(data?.attachments?.length).toBeGreaterThan(0);
      expect(data?.attachments?.[0]?.filename).toBeTruthy();
    }),
  );

  it.skipIf(!RECORDED)('add-work-attachment: attaches a file and returns its metadata', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: ADD_WORK_ATTACHMENT.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'add-work-attachment' },
      consumes: ADD_WORK_ATTACHMENT.consumes,
    }).executeTest(async (server) => {
      const recorded = masters.operation(STATE, ADD_WORK_ATTACHMENT.operationId);
      const sent = recorded.body as {
        readonly filename: string;
        readonly mimeType?: string;
        readonly dataBase64: string;
      };
      const { data, error } = await at(server.url, () =>
        ADD_WORK_ATTACHMENT.fetch(
          addAttachmentParams(
            recorded.params['qualifiedId'],
            sent.filename,
            sent.dataBase64,
            sent.mimeType,
          ),
        ),
      );
      expect(error).toBeUndefined();
      expect(data?.filename).toBe(sent.filename);
    }),
  );

  it.skipIf(!RECORDED)('delete-work-attachment: deletes an attachment from a work item', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: DELETE_WORK_ATTACHMENT.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'delete-work-attachment' },
      consumes: DELETE_WORK_ATTACHMENT.consumes,
    }).executeTest(async (server) => {
      const recorded = masters.operation(STATE, DELETE_WORK_ATTACHMENT.operationId);
      const { error } = await at(server.url, () =>
        DELETE_WORK_ATTACHMENT.fetch(
          deleteAttachmentParams(recorded.params['qualifiedId'], recorded.params['attachmentId']),
        ),
      );
      expect(error).toBeUndefined();
    }),
  );
});
