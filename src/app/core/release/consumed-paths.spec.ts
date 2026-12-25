import { declaredOperations } from '../../../testing/consumed-paths';

/**
 * Every path an operation of qits-release says the app reads is in the generated types (qits-5158).
 * When this fails, the contract lost a field a page still reads: take the path out of the
 * `consumes` list and read the field from where the contract has it now.
 */
describe('the paths the app reads of qits-release', () => {
  const operations = declaredOperations('qits-release-service');

  it('finds the operations by itself, wherever their lists are written', () => {
    // Two pages read `listProjectReleaseRequests`, each with a list of its own (qits-5254).
    const pathsOf = (id: string) =>
      operations.filter((op) => op.operationId === id).flatMap((op) => op.consumes);
    expect(pathsOf('listProjectReleaseRequests')).toContain('requests[].sources[].name');
    expect(pathsOf('listReleaseRequestAutomations')).toContain('automations[].failure.step');
    // Its list is declared beside the operation.
    expect(pathsOf('listProjectFlakyTests')).toContain('tests[].name');
    // Its list is computed from another's.
    expect(pathsOf('moveReleaseRequestSource')).toContain('to.qualityGates[].checks');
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
