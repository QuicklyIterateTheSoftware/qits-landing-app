import { QitsApiError } from '@qits/angular';
import { releaseGoldenMasters } from '../../../testing/golden-masters';
import {
  actionTitle,
  entriesInOrder,
  IGNORE_FORBIDDEN,
  ignoreRequest,
  isUnmatched,
  parityKey,
  parityRefusal,
  repositoryParity,
  ticketRequest,
  unmatchedCounts,
} from './parity';
import type { ParityEntry, ProjectParity } from './parity.consumes';
import { IGNORE_PARITY_ENTRY_WRITE } from './parity.operations';

/** qits-release-service's recorded parity of contract-suite-app and contract-suite-cli. */
const parity = (): ProjectParity =>
  releaseGoldenMasters.body(
    'a project whose mirrored apps released parity reports',
    'getProjectParity',
  );

describe('feature parity helpers (qits-3721)', () => {
  it('finds a repository by name or id and counts its unmatched entries only', () => {
    const recorded = parity();
    const app = repositoryParity(recorded, 'contract-suite-app');
    expect(app?.repoName).toBe('contract-suite-app');
    expect(repositoryParity(recorded, app?.repoId)).toBe(app);
    expect(repositoryParity(recorded, 'contract-service')).toBeUndefined();
    expect(repositoryParity(undefined, 'contract-suite-app')).toBeUndefined();
    const counts = unmatchedCounts(recorded);
    expect(counts.get('contract-suite-app')).toBe(2);
    expect(counts.get(app?.repoId ?? '')).toBe(2);
    expect(counts.get('contract-suite-cli')).toBe(1);
  });

  it('lists unmatched entries first, then by provider and operation', () => {
    const entries = repositoryParity(parity(), 'contract-suite-app')?.entries;
    expect(entriesInOrder(entries).map((e) => `${e.status} ${e.operationId}`)).toEqual([
      'unmatched getMemoryReport',
      'unmatched listReleaseRequestThreads',
      'ignored listDaemonVersions',
    ]);
    expect(entriesInOrder(undefined)).toEqual([]);
    expect(isUnmatched({ status: 'ignored' })).toBe(false);
  });

  it('builds the action bodies the recordings sent', () => {
    const entry = (repositoryParity(parity(), 'contract-suite-app')?.entries ?? []).find(
      (e: ParityEntry) => e.operationId === 'getMemoryReport',
    )!;
    expect(parityKey(entry)).toBe(
      'qits-observability-goservice getMemoryReport contract-suite-app',
    );
    expect(ticketRequest(entry, 'remove')).toEqual({
      provider: 'qits-observability-goservice',
      operationId: 'getMemoryReport',
      madeBy: 'contract-suite-app',
      kind: 'remove',
    });
    expect(ignoreRequest(entry, '  the qits CLI shows no memory report yet ')).toEqual(
      releaseGoldenMasters.operation(
        'a project whose mirrored apps released parity reports',
        'ignoreParityEntry',
      ).body,
    );
    expect(actionTitle(entry, 'add')).toBe(
      'File a ticket to make qits-observability-goservice getMemoryReport in contract-suite-cli',
    );
    expect(actionTitle(entry, 'remove')).toContain('stop making');
    expect(actionTitle(entry, 'ignore')).toContain('admins only');
  });

  it('words each refusal', () => {
    const op = IGNORE_PARITY_ENTRY_WRITE;
    expect(parityRefusal('ignore', new QitsApiError(403, undefined, op))).toBe(IGNORE_FORBIDDEN);
    expect(parityRefusal('add', new QitsApiError(403, undefined, op))).toContain('of this project');
    expect(parityRefusal('ignore', new QitsApiError(404, undefined, op))).toContain(
      'no longer in the project’s parity view',
    );
    expect(parityRefusal('ignore', new QitsApiError(409, { message: 'already' }, op))).toBe(
      'The entry could not be ignored. already',
    );
    expect(parityRefusal('remove', new Error('down'))).toBe('The ticket could not be filed.');
  });
});
