import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { addGoldenInteraction, type GoldenMasters } from '@qits/angular/testing';
import { assertPactPart } from '../../../testing/pact-part';
import { heldBy, releaseGoldenMasters } from '../../../testing/golden-masters';
import {
  editThreadCommentParams,
  replyThreadParams,
  resolveThreadParams,
  startThreadParams,
  threadsParams,
  type AskedAnchor,
} from './release-threads';
import {
  EDIT_RELEASE_THREAD_COMMENT,
  RELEASE_THREADS,
  REPLY_RELEASE_THREAD,
  RESOLVE_RELEASE_THREAD,
  START_RELEASE_THREAD,
} from './release-threads.operations';

/**
 * The review thread operations' part of qits-landing-app's pact with qits-release-service
 * (`release-threads.operations.ts`, qits-3668), in
 * `pacts/qits-landing-app_qits-release-service.json`.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const STATES = {
  agents: 'a release request with a review thread on a line its branch changed',
  open: 'a release request with a review thread',
  resolved: 'a release request with a resolved review thread',
  /** Its request has no thread. */
  none: 'a release request named by its readable ids',
  folded: 'a folded release request with two branches',
  unfolded: 'a mirrored release request waiting for its volume',
} as const;

const OPERATIONS = [
  'listReleaseRequestThreads',
  'startReleaseRequestThread',
  'addReleaseRequestThreadComment',
  'editReleaseRequestThreadComment',
  'setReleaseRequestThreadResolved',
];

/**
 * The recordings, with the one empty list asked for as this app asks: the recorded call names the
 * request without its repository, by its project (`/repositories/-/…?project=`), as `addressOf`
 * does; this app always sends `includeRead` too.
 */
const masters: GoldenMasters = {
  operation(state, operationId) {
    const op = releaseGoldenMasters.operation(state, operationId);
    return state === STATES.none && operationId === 'listReleaseRequestThreads'
      ? {
          ...op,
          query: { ...op.query, includeRead: 'true' },
        }
      : op;
  },
  body: (state, operationId) => releaseGoldenMasters.body(state, operationId),
  text: (state, operationId) => releaseGoldenMasters.text(state, operationId),
};

let dir = '';
let pact: PactV4;

interface Bound {
  readonly provider: string;
  readonly operationId: string;
  readonly consumes: readonly string[];
}

const given = (slug: InteractionSlug, state: string, op: Bound) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is not ${PROVIDER}'s`);
  const refused = masters.operation(state, op.operationId).status >= 400;
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes: refused ? [] : heldBy(masters, state, op.operationId, op.consumes),
  });
};

/** What the state's recording of `operationId` was asked: its ids and its body. */
const asked = (state: string, operationId: string) => {
  const { params, body, path, query } = masters.operation(state, operationId);
  const project = query?.['project'];
  return {
    address: {
      path: {
        repoId: path.includes('/repositories/-/') ? '-' : params['repoId'],
        requestId: params['requestId'],
      },
      query: typeof project === 'string' ? { project: params['projectId'] } : {},
    },
    threadId: params['threadId'],
    commentId: params['commentId'],
    body: body as unknown as { body: string; anchor: AskedAnchor; resolved: boolean },
  };
};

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

describe('qits-landing-app → qits-release-service pact: review threads', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'qits-landing-pact-'));
    pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });
  });

  afterAll(() => {
    releaseClient.setConfig({ baseUrl: '' });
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

  it('show-release-request-threads: every thread with its comments, the read ones too', () =>
    given('show-release-request-threads', STATES.open, RELEASE_THREADS).executeTest(
      async (server) => {
        const { address, threadId } = asked(STATES.open, 'listReleaseRequestThreads');
        const { error, data } = await at(server.url, () =>
          RELEASE_THREADS.fetch(threadsParams(address)),
        );
        expect(error).toBeUndefined();
        expect(data?.threads?.map((thread) => thread.id)).toEqual([threadId]);
        expect(data?.threads?.[0].comments?.[0].body).toBeTruthy();
      },
    ));

  it('show-release-request-threads: a request without threads', () =>
    given('show-release-request-threads', STATES.none, RELEASE_THREADS).executeTest(
      async (server) => {
        const { address } = asked(STATES.none, 'listReleaseRequestThreads');
        const { error, data } = await at(server.url, () =>
          RELEASE_THREADS.fetch(threadsParams(address)),
        );
        expect(error).toBeUndefined();
        expect(data?.threads).toEqual([]);
      },
    ));

  it('start-release-thread: a thread on lines of the fold', () =>
    given('start-release-thread', STATES.folded, START_RELEASE_THREAD).executeTest(
      async (server) => {
        const { address, body } = asked(STATES.folded, 'startReleaseRequestThread');
        const { error, data } = await at(server.url, () =>
          START_RELEASE_THREAD.fetch(startThreadParams(address, body.body, body.anchor)),
        );
        expect(error).toBeUndefined();
        expect(data?.anchor).toMatchObject(body.anchor);
      },
    ));

  it('start-release-thread: refused on a request without a fold, saying so', () =>
    given('start-release-thread', STATES.unfolded, START_RELEASE_THREAD).executeTest(
      async (server) => {
        const { address, body } = asked(STATES.unfolded, 'startReleaseRequestThread');
        const { data, response } = await at(server.url, () =>
          START_RELEASE_THREAD.fetch(startThreadParams(address, body.body, body.anchor)),
        );
        expect(data).toBeUndefined();
        expect(response?.status).toBe(409);
      },
    ));

  it('reply-release-thread: a reply', () =>
    given('reply-release-thread', STATES.open, REPLY_RELEASE_THREAD).executeTest(async (server) => {
      const { address, threadId, body } = asked(STATES.open, 'addReleaseRequestThreadComment');
      const { error, data } = await at(server.url, () =>
        REPLY_RELEASE_THREAD.fetch(replyThreadParams(address, threadId, body.body)),
      );
      expect(error).toBeUndefined();
      expect(data?.body).toBeTruthy();
    }));

  it('reply-release-thread: an agent’s reply, with the agent’s id (qits-5274)', () =>
    given('reply-release-thread', STATES.agents, REPLY_RELEASE_THREAD).executeTest(
      async (server) => {
        const { address, threadId, body } = asked(STATES.agents, 'addReleaseRequestThreadComment');
        const { data } = await at(server.url, () =>
          REPLY_RELEASE_THREAD.fetch(replyThreadParams(address, threadId, body.body)),
        );
        expect(data?.authorAgentId).toBeTruthy();
      },
    ));

  it('edit-release-thread-comment: the author changes a comment', () =>
    given('edit-release-thread-comment', STATES.open, EDIT_RELEASE_THREAD_COMMENT).executeTest(
      async (server) => {
        const { address, threadId, commentId, body } = asked(
          STATES.open,
          'editReleaseRequestThreadComment',
        );
        const { error, data } = await at(server.url, () =>
          EDIT_RELEASE_THREAD_COMMENT.fetch(
            editThreadCommentParams(address, threadId, commentId, body.body),
          ),
        );
        expect(error).toBeUndefined();
        expect(data?.editedAt).toBeTruthy();
      },
    ));

  for (const [state, resolved] of [
    [STATES.open, true],
    [STATES.resolved, false],
  ] as const) {
    it(`resolve-release-thread: ${resolved ? 'resolves an open thread' : 'opens a resolved one again'}`, () =>
      given('resolve-release-thread', state, RESOLVE_RELEASE_THREAD).executeTest(async (server) => {
        const { address, threadId, body } = asked(state, 'setReleaseRequestThreadResolved');
        expect(body.resolved).toBe(resolved);
        const { error, data } = await at(server.url, () =>
          RESOLVE_RELEASE_THREAD.fetch(resolveThreadParams(address, threadId, resolved)),
        );
        expect(error).toBeUndefined();
        expect(data?.resolved).toBe(resolved);
      }));
  }
});
