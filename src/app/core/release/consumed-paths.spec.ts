import { declaredOperations } from '../../../testing/consumed-paths';

/**
 * Every path an operation of qits-release says the app reads is in the generated types (qits-5158).
 * When this fails, the contract lost a field a page still reads: take the path out of the
 * `consumes` list and read the field from where the contract has it now.
 */
describe('the paths the app reads of qits-release', () => {
  const operations = declaredOperations('qits-release-service');

  it('finds the operations by itself, wherever their lists are written', () => {
    const found = new Map(operations.map((op) => [op.operationId, op.consumes]));
    expect(found.get('listProjectReleaseRequests')).toContain('requests[].sources[].name');
    expect(found.get('listReleaseRequestAutomations')).toContain('automations[].failure.step');
    // Its list is declared beside the operation.
    expect(found.get('listProjectFlakyTests')).toContain('tests[].name');
    // Its list is computed from another's.
    expect(found.get('moveReleaseRequestSource')).toContain('to.qualityGates[].checks');
  });

  it('are all in the contract', () => {
    const missing = operations.flatMap((op) =>
      op.missing(op.consumes).map((path) => `${op.operationId}: ${path}`),
    );
    expect(missing).toEqual([]);
  });

  it('are named when the contract lacks them', () => {
    const list = operations.find((op) => op.operationId === 'listProjectReleaseRequests');
    // What the contract dropped before qits-5158, among paths it has.
    expect(
      list?.missing([
        'requests[].qualifiedId',
        'requests[].gates[].kind',
        'requests[].qualityGates[].checks',
        'requests[].qualityGates[].checks[].name',
        'requests[].conflict.conflicts[].path',
        'requests.qualifiedId',
      ]),
    ).toEqual([
      'requests[].gates[].kind',
      'requests[].qualityGates[].checks[].name',
      'requests.qualifiedId',
    ]);
  });
});
