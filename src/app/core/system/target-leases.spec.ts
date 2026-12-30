import type { TargetLease } from './leases.consumes';
import { isPreparerLease, slotLeases } from './target-leases';

const lease = (fields: Partial<TargetLease>): TargetLease =>
  ({ id: 'l', ...fields }) as TargetLease;

describe('a target’s leases', () => {
  it('keeps the leases of its slots, in the server’s order, and no RELEASE one (qits-6002)', () => {
    const all = [
      lease({ id: 'a', slotType: 'IMAGE_BUILD' }),
      lease({ id: 'b', slotType: 'RELEASE' }),
      lease({ id: 'c', slotType: 'WORKSPACE' }),
      lease({ id: 'd', slotType: 'RELEASE', role: 'PREPARER' }),
    ];
    expect(slotLeases(all).map((l) => l.id)).toEqual(['a', 'c']);
  });

  it('knows the release preparer’s by its role (qits-4253)', () => {
    expect(isPreparerLease(lease({ role: 'PREPARER' }))).toBe(true);
    expect(isPreparerLease(lease({ role: null as never }))).toBe(false);
  });
});
