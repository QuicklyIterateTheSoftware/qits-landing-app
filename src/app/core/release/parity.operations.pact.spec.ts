import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { QitsApiError } from '@qits/angular';
import { addGoldenInteraction } from '@qits/angular/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import { assertPactPart } from '../../../testing/pact-part';
import { isRecorded, releaseGoldenMasters as masters } from '../../../testing/golden-masters';
import type { InteractionSlug } from '../../interactions';
import type { ParityEntry, ProjectParity } from './parity.consumes';
import {
  entriesInOrder,
  IGNORE_FORBIDDEN,
  ignoreRequest,
  parityRefusal,
  repositoryParity,
  ticketRequest,
  unmatchedCounts,
} from './parity';
import {
  FILE_PARITY_TICKET_WRITE,
  IGNORE_PARITY_ENTRY_WRITE,
  PROJECT_PARITY,
  RELEASE_REQUEST_REPORTS,
} from './parity.operations';

/**
 * The parity views' part of `pacts/qits-landing-app_qits-release-service.json` (qits-3721,
 * `parity.operations.ts`; `assertPactPart`). Every answer is qits-release-service's recording
 * (`@qits/release-golden-masters` 2026.1220.170733 on), every request body the one it recorded.
 *
 * - "a project whose mirrored apps released parity reports": contract-suite-app and
 *   contract-suite-cli released with reports, the app with an open request. The Reports tab
 *   (`show-release-request-parity`) reads the request's report: entries, counts, `main`, one added
 *   and one closed. The Feature parity page (`show-repository-parity`) and the Components tiles
 *   (`show-component-parity`) read the project's parity: both apps, `getMemoryReport` with an add
 *   ticket (qits-900). Add (`file-parity-ticket`) files a ticket (201); Ignore
 *   (`ignore-parity-entry`) commits the exclusion and names its request (201).
 * - "a parity entry whose add ticket is filed": Add again answers the same ticket (200).
 * - "a parity entry its lacking app already ignores": Ignore is refused, 409 with a `message`.
 * - "a parity entry an agent asks to ignore": Ignore is refused, 403 with no body (status only).
 * - "a release request whose fold has no parity report": the Reports tab reads `parity: null`.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS = [
  RELEASE_REQUEST_REPORTS.operationId,
  PROJECT_PARITY.operationId,
  FILE_PARITY_TICKET_WRITE.operationId,
  IGNORE_PARITY_ENTRY_WRITE.operationId,
];

const REPORTS = 'a project whose mirrored apps released parity reports';
const FILED = 'a parity entry whose add ticket is filed';
const IGNORED = 'a parity entry its lacking app already ignores';
const AGENT = 'a parity entry an agent asks to ignore';
const NO_REPORT = 'a release request whose fold has no parity report';

/** Every recording this spec binds; until the pin holds them all, nothing is bound or checked. */
const RECORDED = (
  [
    [REPORTS, RELEASE_REQUEST_REPORTS],
    [NO_REPORT, RELEASE_REQUEST_REPORTS],
    [REPORTS, PROJECT_PARITY],
    [REPORTS, FILE_PARITY_TICKET_WRITE],
    [FILED, FILE_PARITY_TICKET_WRITE],
    [REPORTS, IGNORE_PARITY_ENTRY_WRITE],
    [IGNORED, IGNORE_PARITY_ENTRY_WRITE],
    [AGENT, IGNORE_PARITY_ENTRY_WRITE],
  ] as const
).every(([state, op]) => isRecorded(state, op.operationId, masters));

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-parity-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** The interaction for `op` in `state`, triggered by `slug`, binding `consumes` of its answer. */
const given = (
  op: { provider: string; operationId: string; consumes: readonly string[] },
  state: string,
  slug: InteractionSlug,
  consumes: readonly string[] = op.consumes,
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes,
  });
};

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(releaseClient),
    ],
  });
  releaseClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

/** `state`'s recorded params (project, repository and request ids). */
const params = (state: string, operationId: string) => masters.operation(state, operationId).params;

/** The body `state` recorded for `operationId`, as the page sends it. */
const recordedBody = <T>(state: string, operationId: string) =>
  masters.operation(state, operationId).body as T;

describe('qits-landing-app → qits-release-service pact: feature parity', () => {
  afterAll(() => {
    releaseClient.setConfig({ baseUrl: '' });
    try {
      if (RECORDED) {
        assertPactPart(
          join(dir, `${CONSUMER}-${PROVIDER}.json`),
          COMMITTED,
          OPERATIONS,
          'QITS_GOLDEN_UPDATE',
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('declares the provider this spec binds', () => {
    for (const op of [
      RELEASE_REQUEST_REPORTS,
      PROJECT_PARITY,
      FILE_PARITY_TICKET_WRITE,
      IGNORE_PARITY_ENTRY_WRITE,
    ])
      expect(op.provider).toBe(PROVIDER);
  });

  it.skipIf(!RECORDED)(
    'show-release-request-parity: the Reports tab shows the fold’s report, its delta and who added each entry',
    () =>
      given(RELEASE_REQUEST_REPORTS, REPORTS, 'show-release-request-parity').executeTest(
        async (server) => {
          const { repoId, requestId } = params(REPORTS, RELEASE_REQUEST_REPORTS.operationId);
          const { data, error } = await at(server.url, () =>
            RELEASE_REQUEST_REPORTS.fetch({ path: { repoId, requestId } }),
          );
          expect(error).toBeUndefined();
          const report = data?.parity;
          expect(report?.repository).toBe('contract-suite-app');
          expect(report?.counterpart).toBe('contract-suite-cli');
          expect(report?.unmatched).toBe(3);
          expect(report?.ignored).toBe(2);
          expect(report?.main?.version).toBeTruthy();
          expect(report?.added?.map((entry) => entry.operationId)).toEqual([
            'getReleaseRequestReports',
          ]);
          expect(report?.closed?.[0]?.now).toBe('matched');
          // The mock server answers every element like the first recorded one (type matching).
          expect(report?.entries).toHaveLength(5);
          const first = entriesInOrder(report?.entries)[0];
          expect(first?.reason).toBeTruthy();
          expect(first?.introduction?.tickets?.length).toBeGreaterThan(0);
        },
      ),
  );

  it.skipIf(!RECORDED)('show-release-request-parity: a fold without a report says so', () =>
    given(RELEASE_REQUEST_REPORTS, NO_REPORT, 'show-release-request-parity', [
      'parity',
    ]).executeTest(async (server) => {
      const { repoId, requestId } = params(NO_REPORT, RELEASE_REQUEST_REPORTS.operationId);
      const { data, error } = await at(server.url, () =>
        RELEASE_REQUEST_REPORTS.fetch({ path: { repoId, requestId } }),
      );
      expect(error).toBeUndefined();
      expect(data?.parity).toBeNull();
    }),
  );

  for (const slug of ['show-repository-parity', 'show-component-parity'] as const) {
    it.skipIf(!RECORDED)(
      `${slug}: the project's parity names each app's entries, counts and filed tickets`,
      () =>
        given(PROJECT_PARITY, REPORTS, slug).executeTest(async (server) => {
          const { projectId } = params(REPORTS, PROJECT_PARITY.operationId);
          const { data, error } = await at(server.url, () =>
            PROJECT_PARITY.fetch({ path: { projectId } }),
          );
          expect(error).toBeUndefined();
          const parity = data as ProjectParity;
          const app = repositoryParity(parity, 'contract-suite-app');
          expect(app?.counterpart).toBe('contract-suite-cli');
          expect(unmatchedCounts(parity).get('contract-suite-app')).toBe(2);
          expect(unmatchedCounts(parity).get('contract-suite-cli')).toBe(1);
          // Entries of two shapes (with and without an add ticket) are matched each by its own.
          const filed = app?.entries?.find((entry: ParityEntry) => entry.actions?.add?.ticket);
          expect(filed?.actions?.add?.ticket).toBe('qits-900');
          expect(app?.entries?.some((entry) => entry.actions?.add === null)).toBe(true);
        }),
    );
  }

  it.skipIf(!RECORDED)('file-parity-ticket: Add files a ticket', () =>
    given(FILE_PARITY_TICKET_WRITE, REPORTS, 'file-parity-ticket').executeTest(async (server) => {
      const { projectId } = params(REPORTS, FILE_PARITY_TICKET_WRITE.operationId);
      const body = recordedBody<ReturnType<typeof ticketRequest>>(
        REPORTS,
        FILE_PARITY_TICKET_WRITE.operationId,
      );
      // The page sends what it builds from the entry; the recording sent the same.
      expect(ticketRequest(body, 'add')).toEqual(body);
      const { data, error, response } = await at(server.url, () =>
        FILE_PARITY_TICKET_WRITE.fetch({ path: { projectId }, body: ticketRequest(body, 'add') }),
      );
      expect(error).toBeUndefined();
      expect(response?.status).toBe(201);
      expect(data?.kind).toBe('add');
      expect(data?.ticket).toMatch(/^qits-\d+$/);
    }),
  );

  it.skipIf(!RECORDED)('file-parity-ticket: Add again answers the ticket filed before', () =>
    given(FILE_PARITY_TICKET_WRITE, FILED, 'file-parity-ticket').executeTest(async (server) => {
      const { projectId } = params(FILED, FILE_PARITY_TICKET_WRITE.operationId);
      const body = recordedBody<ReturnType<typeof ticketRequest>>(
        FILED,
        FILE_PARITY_TICKET_WRITE.operationId,
      );
      const { data, error, response } = await at(server.url, () =>
        FILE_PARITY_TICKET_WRITE.fetch({ path: { projectId }, body: ticketRequest(body, 'add') }),
      );
      expect(error).toBeUndefined();
      expect(response?.status).toBe(200);
      expect(data?.ticket).toBe('qits-900');
    }),
  );

  it.skipIf(!RECORDED)(
    'ignore-parity-entry: Ignore commits the exclusion and names its request',
    () =>
      given(IGNORE_PARITY_ENTRY_WRITE, REPORTS, 'ignore-parity-entry').executeTest(
        async (server) => {
          const { projectId } = params(REPORTS, IGNORE_PARITY_ENTRY_WRITE.operationId);
          const body = recordedBody<ReturnType<typeof ignoreRequest>>(
            REPORTS,
            IGNORE_PARITY_ENTRY_WRITE.operationId,
          );
          expect(ignoreRequest(body, body.reason)).toEqual(body);
          const { data, error, response } = await at(server.url, () =>
            IGNORE_PARITY_ENTRY_WRITE.fetch({
              path: { projectId },
              body: ignoreRequest(body, body.reason),
            }),
          );
          expect(error).toBeUndefined();
          expect(response?.status).toBe(201);
          expect(data?.branch).toMatch(/^maintenance\/automations\/parity-ignore\//);
          expect(data?.request).toBeTruthy();
        },
      ),
  );

  it.skipIf(!RECORDED)('ignore-parity-entry: an entry already ignored is refused', () =>
    given(
      IGNORE_PARITY_ENTRY_WRITE,
      IGNORED,
      'ignore-parity-entry',
      IGNORE_PARITY_ENTRY_WRITE.errorConsumes,
    ).executeTest(async (server) => {
      const { projectId } = params(IGNORED, IGNORE_PARITY_ENTRY_WRITE.operationId);
      const body = recordedBody<ReturnType<typeof ignoreRequest>>(
        IGNORED,
        IGNORE_PARITY_ENTRY_WRITE.operationId,
      );
      const { data, error, response } = await at(server.url, () =>
        IGNORE_PARITY_ENTRY_WRITE.fetch({
          path: { projectId },
          body: ignoreRequest(body, body.reason),
        }),
      );
      expect(data).toBeUndefined();
      expect(response?.status).toBe(409);
      const refusal = new QitsApiError(409, error, IGNORE_PARITY_ENTRY_WRITE);
      expect(parityRefusal('ignore', refusal)).toMatch(/^The entry could not be ignored\. .+/);
    }),
  );

  it.skipIf(!RECORDED)('ignore-parity-entry: anybody but an admin is refused, with no body', () =>
    given(IGNORE_PARITY_ENTRY_WRITE, AGENT, 'ignore-parity-entry', []).executeTest(
      async (server) => {
        const { projectId } = params(AGENT, IGNORE_PARITY_ENTRY_WRITE.operationId);
        const body = recordedBody<ReturnType<typeof ignoreRequest>>(
          AGENT,
          IGNORE_PARITY_ENTRY_WRITE.operationId,
        );
        const { data, response } = await at(server.url, () =>
          IGNORE_PARITY_ENTRY_WRITE.fetch({
            path: { projectId },
            body: ignoreRequest(body, body.reason),
          }),
        );
        expect(data).toBeUndefined();
        expect(response?.status).toBe(403);
        const refusal = new QitsApiError(403, undefined, IGNORE_PARITY_ENTRY_WRITE);
        expect(parityRefusal('ignore', refusal)).toBe(IGNORE_FORBIDDEN);
      },
    ),
  );
});
