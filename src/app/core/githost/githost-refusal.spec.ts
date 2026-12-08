import { QitsApiError } from '@qits/angular';
import { githostRefusal } from './githost-refusal';

const OPERATION = {
  provider: 'qits-githost-goservice',
  operationId: 'listBranchCommits',
  method: 'GET',
} as const;
const refused = (status: number | undefined, body: unknown) =>
  new QitsApiError(status, body, OPERATION);

describe('githostRefusal', () => {
  it('says a known code in words, and the detail after it', () => {
    expect(githostRefusal(refused(404, { error: 'no-such-rev', detail: 'no branch x' }))).toBe(
      'The git host has no such branch, tag or commit. No branch x.',
    );
    expect(githostRefusal(refused(404, { error: 'no-such-repository' }))).toBe(
      'The git host has no such repository.',
    );
  });

  it('says an unknown code as it is, and a detail alone', () => {
    expect(githostRefusal(refused(400, { error: 'bad-limit' }))).toBe('Bad-limit.');
    expect(githostRefusal(refused(400, { detail: 'limit is at most 1000.' }))).toBe(
      'Limit is at most 1000.',
    );
  });

  it('says the status of a refusal without a body, and nothing for no refusal', () => {
    expect(githostRefusal(refused(403, undefined))).toBe('The git host answered 403.');
    expect(githostRefusal(refused(undefined, '  '))).toBeUndefined();
    expect(githostRefusal(new Error('network'))).toBeUndefined();
    expect(githostRefusal(undefined)).toBeUndefined();
  });
});
