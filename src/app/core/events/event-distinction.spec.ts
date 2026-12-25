import { EVENT_DISTINCTIONS, eventDistinction } from './event-distinction';

/** An event of `name` whose payload is `payload`, as qits-events answers it (a JSON string). */
const event = (name: string, payload: object) => ({ name, payload: JSON.stringify(payload) });

const PROJECT = '8273c743-e0bb-4d93-90d4-391aa10d9151';

/**
 * Payloads of the shapes qits-events held on 2026-12-01 (`/events/api/events?name=<name>`), cut to
 * the keys that matter; two of each name that differ only where the row should say so.
 */
const LIVE: readonly (readonly [string, object, object])[] = [
  [
    'BuildStatusChanged',
    { phase: 'RELEASE_REQUEST', status: 'QUEUED', repoName: 'qits-workspace-oci' },
    {
      phase: 'RELEASE_REQUEST',
      previousStatus: 'QUEUED',
      status: 'RUNNING',
      repoName: 'qits-workspace-oci',
    },
  ],
  [
    'SoftwareRelease',
    {
      packageName: 'eu.wohlben.qits:qits-platform-access-cli-binary',
      packageType: 'maven',
      version: '2026.1201.53041',
    },
    {
      packageName: 'qits/qits-platform-access-mcp-service',
      packageType: 'docker',
      version: '2026.1201.53041',
    },
  ],
  [
    'ReleaseRequestStateChanged',
    { previousState: 'RELEASED', state: 'FINALIZED' },
    { previousState: 'READY', state: 'RELEASED' },
  ],
  [
    'DeploymentActive',
    { applicationName: 'qits-deployments', version: '2026.1201.53930' },
    { applicationName: 'qits-events', version: '2026.1201.41802' },
  ],
  [
    'DeploymentFailed',
    { applicationName: 'qits-mirror', version: '2026.1116.184039', status: 'FAILED' },
    { applicationName: 'qits-mirror', version: '2026.1116.104650', status: 'FAILED' },
  ],
  [
    // Not live when written: the payload of qits-5142.
    'DeploymentSkipped',
    { applicationName: 'qits-mirror', version: '2026.1224.1' },
    { applicationName: 'qits-events', version: '2026.1224.1' },
  ],
  [
    // The payload of qits-5209.
    'ToggleChanged',
    { slug: 'new-ui', version: 3, change: 'RULES', changedAt: '2026-12-25T08:00:00Z' },
    { slug: 'new-ui', version: 3, change: 'TIME', changedAt: '2026-12-25T09:00:00Z' },
  ],
  [
    'BranchDeliveryChanged',
    { branch: 'ticket/qits-2914', step: 'JOINED' },
    { branch: 'ticket/qits-2914', step: 'LIVE' },
  ],
  [
    'BuildFailed',
    { branch: 'main', outcome: 'FAILED', commitSha: 'dc006454a338da649f48e72d45e691fdd4995d9b' },
    { branch: 'main', outcome: 'FAILED', commitSha: '59b2551bff93949b6fe8b59dc0ae4d4c6abef1d2' },
  ],
  [
    'EntityTransitioned',
    { entities: [{ number: 2905, statusBefore: 'VERIFYING', status: 'VERIFIED' }] },
    { entities: [{ number: 2905, statusBefore: 'IMPLEMENTED', status: 'VERIFYING' }] },
  ],
  [
    'ProcessRunStepChanged',
    { kind: 'gc', stepId: 'toggles.retirement', status: 'RUNNING' },
    { kind: 'gc', stepId: 'toggles.retirement', status: 'SUCCEEDED' },
  ],
  [
    'TargetLeaseChanged',
    { state: 'GRANTED', slotType: 'CI', ownerApp: 'qits-ci' },
    { state: 'RUNNING', slotType: 'CI', ownerApp: 'qits-ci' },
  ],
  [
    'SCMPublishCommit',
    { branch: 'main', sha: 'a69a8ffdb8694e2ad43b26c1f1648c5204b25e56' },
    { branch: 'main', sha: 'ffa41d922f6f41f702b4871c936f96aa2306e6a3' },
  ],
  [
    'AgentActivityChanged',
    { agentId: 'd47dc669', activity: 'IDLE' },
    { agentId: 'd47dc669', activity: 'BUSY' },
  ],
  [
    'ReleaseRequestChanged',
    { preRun: 'PENDING', mergedSha: 'e8087eabbeb7999cf07acdd04e054ff0696e839c' },
    { preRun: 'DONE', mergedSha: 'e8087eabbeb7999cf07acdd04e054ff0696e839c' },
  ],
  ['EntityBlockChanged', { number: 2844, blocked: true }, { number: 2844, blocked: false }],
  [
    'TargetConnectionChanged',
    { targetName: 'ws-proof', connected: true },
    { targetName: 'ws-proof', connected: false },
  ],
];

describe('eventDistinction', () => {
  it('shows a build’s status change, or its status alone on the first (qits-2908)', () => {
    const payload = { phase: 'RELEASE_REQUEST', projectId: PROJECT, repoName: 'qits-ci-service' };
    expect(eventDistinction(event('BuildStatusChanged', { ...payload, status: 'QUEUED' }))).toBe(
      'QUEUED · RELEASE_REQUEST',
    );
    expect(
      eventDistinction(
        event('BuildStatusChanged', { ...payload, previousStatus: 'QUEUED', status: 'RUNNING' }),
      ),
    ).toBe('QUEUED → RUNNING · RELEASE_REQUEST');
  });

  it('shows a release’s package name, type and version', () => {
    expect(
      eventDistinction(
        event('SoftwareRelease', {
          packageName: 'qits-platform-access-cli',
          packageType: 'daemon',
          priority: 'MEDIUM',
          repoName: 'qits-platform-access-monorepo',
          repository: '1de18b75-0fc4-4488-80bc-da41c7b78450',
          version: '2026.1201.53041',
        }),
      ),
    ).toBe('qits-platform-access-cli · daemon · 2026.1201.53041');
  });

  it('tells apart two live events of each name that differ only in their own fields', () => {
    for (const [name, one, other] of LIVE) {
      const a = eventDistinction(event(name, one));
      const b = eventDistinction(event(name, other));
      expect(a, name).toBeTruthy();
      expect(b, name).toBeTruthy();
      expect(a, name).not.toBe(b);
    }
  });

  it('names a refinement room’s item and what changed in it (qits-3088)', () => {
    // Not live when the table was written: the payload qits-projects publishes from rr-622 on.
    const changed = (kind: string) =>
      eventDistinction(
        event('RefinementRoomChanged', {
          projectId: PROJECT,
          workId: '00000000-0000-4000-8000-000000000001',
          qualifiedId: 'qits-3088',
          refinementId: 7,
          kind,
          changedAt: '2026-12-04T12:00:00Z',
        }),
      );
    expect(changed('SESSION')).toContain('qits-3088');
    expect(changed('SESSION')).toContain('SESSION');
    expect(changed('DRAFT')).not.toBe(changed('SESSION'));
  });

  it('reads each entity of an EntityTransitioned, each change once', () => {
    const transition = { statusBefore: 'REPORTED', status: 'REFINED' };
    expect(
      eventDistinction(
        event('EntityTransitioned', {
          entities: [transition, { ...transition }, { statusBefore: 'REFINED', status: 'READY' }],
        }),
      ),
    ).toBe('REPORTED → REFINED, REFINED → READY');
  });

  it('shortens shas and ids, words flags, and leaves out what the payload lacks', () => {
    expect(eventDistinction(event('SCMPublishCommit', { sha: '89abcdef0123456789' }))).toBe(
      '89abcde',
    );
    expect(
      eventDistinction(
        event('BuildSuccessful', {
          commitSha: 'd5cf92df0a50a5e6a10e727dc1b40ab3f7cf2177',
          runId: 'f751129b-c2c9-498c-99cc-547902b6b61e',
        }),
      ),
    ).toBe('d5cf92d');
    expect(eventDistinction(event('EntityBlockChanged', { blocked: false }))).toBe('unblocked');
    expect(eventDistinction(event('AgentNudged', { reason: 'IDLE', nudgeCount: 2 }))).toBe(
      'IDLE · #2',
    );
    expect(eventDistinction(event('AgentYielded', { agentId: 'a' }))).toBeUndefined();
  });

  it('shows no id, whole or cut short (epic qits-2909)', () => {
    const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-|run [0-9a-f]{8}/i;
    expect(
      eventDistinction(event('BuildFailed', { runId: 'f751129b-c2c9-498c-99cc-547902b6b61e' })),
    ).toBeUndefined();
    // An older event's `authorName` held the author's UUID: it counts as absent.
    expect(
      eventDistinction(
        event('EntityCommented', { authorName: 'ab9c11c9-c970-4068-9016-fdba1978eb04' }),
      ),
    ).toBeUndefined();
    expect(eventDistinction(event('EntityCommented', { authorName: 'wohlben' }))).toBe('wohlben');
    for (const name of Object.keys(EVENT_DISTINCTIONS)) {
      const ids = Object.fromEntries(
        ['runId', 'agentId', 'workspaceId', 'leaseId', 'stoppedBy', 'authorName', 'sessionId'].map(
          (key) => [key, 'f751129b-c2c9-498c-99cc-547902b6b61e'],
        ),
      );
      expect(eventDistinction(event(name, ids)) ?? '', name).not.toMatch(uuid);
    }
  });

  it('cuts a long value', () => {
    const label = 'x'.repeat(200);
    const line = eventDistinction(event('AgentWaitOpened', { label }));
    expect(line).toHaveLength(80);
    expect(line?.endsWith('…')).toBe(true);
  });

  it('falls back to the change and state fields for a name the table does not hold', () => {
    expect(
      eventDistinction(event('SomethingChanged', { previousStatus: 'A', status: 'B', step: 'S' })),
    ).toBe('A → B');
    expect(eventDistinction(event('ReleaseRequestChangedV0', { state: 'PENDING' }))).toBe(
      'PENDING',
    );
    expect(eventDistinction(event('TicketReported', { ticket: 'qits-1' }))).toBeUndefined();
    expect(eventDistinction(event('toString', { step: 'S' }))).toBe('S');
  });

  it('has nothing for a payload that is not a JSON object', () => {
    expect(eventDistinction({ name: 'BuildStatusChanged', payload: 'typed by hand' })).toBe(
      undefined,
    );
    expect(eventDistinction({ name: 'BuildStatusChanged', payload: '[1]' })).toBeUndefined();
    expect(eventDistinction({ name: 'BuildStatusChanged' })).toBeUndefined();
  });

  it('holds every name the table maps to at least one part', () => {
    for (const [name, distinction] of Object.entries(EVENT_DISTINCTIONS)) {
      expect(distinction.parts.length, name).toBeGreaterThan(0);
    }
  });
});
