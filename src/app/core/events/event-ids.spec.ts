import { isUuid, withoutIds } from './event-ids';

const ID = '01a254ae-f5e4-72f0-bfe3-83e7d96ce95f';

describe('isUuid', () => {
  it('holds for a string that is wholly a UUID, either case', () => {
    expect(isUuid(ID)).toBe(true);
    expect(isUuid(ID.toUpperCase())).toBe(true);
  });

  it('fails for text holding one, a token id, a number or nothing', () => {
    expect(isUuid(`maintenance/automations/dependency-bump/${ID}`)).toBe(false);
    expect(isUuid('tok-desk-delivery-8273c743-e0bb-4d93-90d4-lTbRVemgfF4NTct_n9oXAQ')).toBe(false);
    expect(isUuid('qits-ci-service-rr-12')).toBe(false);
    expect(isUuid(42)).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });
});

describe('withoutIds', () => {
  it('leaves out every UUID at any depth, and counts them', () => {
    expect(
      withoutIds({
        agentId: ID,
        repoName: 'qits-qits',
        workQualifiedId: 'qits-3323',
        entities: [{ entityId: ID, neededBy: [ID, ID], qualifiedId: 'qits-1' }],
        authors: [ID, 'tok-project-agent-qits-developer'],
        nothing: null,
        empty: [],
      }),
    ).toEqual({
      value: {
        repoName: 'qits-qits',
        workQualifiedId: 'qits-3323',
        entities: [{ qualifiedId: 'qits-1' }],
        authors: ['tok-project-agent-qits-developer'],
        nothing: null,
        empty: [],
      },
      hidden: 5,
    });
  });

  it('keeps a value with no UUID as it is', () => {
    expect(withoutIds({ a: 1, b: ['x'] })).toEqual({ value: { a: 1, b: ['x'] }, hidden: 0 });
    expect(withoutIds('plain')).toEqual({ value: 'plain', hidden: 0 });
  });

  it('has nothing left of a value that is a UUID', () => {
    expect(withoutIds(ID)).toEqual({ value: undefined, hidden: 1 });
  });
});
