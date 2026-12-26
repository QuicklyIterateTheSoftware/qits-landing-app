import { goldenMaster } from '../../../testing/golden-masters';
import { takeBackCommands } from './given-up';

describe('takeBackCommands', () => {
  it('fetches the kept ref and pushes it as the branch', () => {
    const [given] = goldenMaster('a ticket with a given-up branch', 'getWork').givenUpBranches;
    expect(takeBackCommands(given)).toBe(
      `git fetch origin ${given.keptRef}\n` +
        'git push origin FETCH_HEAD:refs/heads/ticket/contract-00000001-1',
    );
  });

  it('quotes a name a shell would run', () => {
    expect(takeBackCommands({ branch: "ticket/q-1-$(a)'b", keptRef: 'refs/x;y' })).toBe(
      "git fetch origin 'refs/x;y'\n" +
        "git push origin 'FETCH_HEAD:refs/heads/ticket/q-1-$(a)'\\''b'",
    );
  });
});
