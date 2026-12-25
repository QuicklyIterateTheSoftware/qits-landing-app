import type { TargetLease } from './leases.consumes';
import {
  offersReleaseMemory,
  releaseLeaseMemory,
  releaseLeases,
  releaseLeaseSince,
  releaseLeaseState,
  releaseMemoryChange,
  releaseMemoryDraft,
  releaseMemoryLine,
  releaseMemoryMb,
  releaseMemoryValid,
  slotLeases,
} from './release-memory';

/** A target offering `total` MB of release memory with `used` of it leased, as qits-system says. */
const offering = (total: number, used: number, free = Math.max(total - used, 0)) => ({
  releaseMemory: { total, used, free },
});

describe('a target’s release row (qits-3532)', () => {
  it('says none, quietly, while the target offers no release memory', () => {
    expect(releaseMemoryLine({ releaseMemory: null } as never)).toBe('none');
    expect(releaseMemoryLine({} as never, 3)).toBe('none');
    expect(releaseMemoryLine(offering(0, 0) as never)).toBe('none');
    expect(offersReleaseMemory({ releaseMemory: null } as never)).toBe(false);
  });

  it('shows memory, not slots, with nothing leased', () => {
    expect(releaseMemoryLine(offering(8000, 0) as never, 0)).toBe(
      '0 / 8000 MB leased · 8000 MB free',
    );
    expect(offersReleaseMemory(offering(8000, 0) as never)).toBe(true);
  });

  it('shows what is leased and free when partly leased', () => {
    expect(releaseMemoryLine(offering(8000, 4000) as never)).toBe(
      '4000 / 8000 MB leased · 4000 MB free',
    );
  });

  it('counts the queued leases once more is asked than is free', () => {
    expect(releaseMemoryLine(offering(8000, 8000) as never, 2)).toBe(
      '8000 / 8000 MB leased · 0 MB free · 2 leases wait for release memory',
    );
    expect(releaseMemoryLine(offering(8000, 6000) as never, 1)).toBe(
      '6000 / 8000 MB leased · 2000 MB free · 1 lease waits for release memory',
    );
  });

  it('works out what is free when the service does not say, never below 0', () => {
    expect(releaseMemoryLine({ releaseMemory: { total: 4000, used: 5000 } } as never)).toBe(
      '5000 / 4000 MB leased · 0 MB free',
    );
    expect(releaseMemoryLine({ releaseMemory: { total: 4000 } } as never)).toBe(
      '0 / 4000 MB leased · 4000 MB free',
    );
  });
});

describe('release memory typed into the Edit (qits-3532)', () => {
  it('reads whole MB, empty as none, anything else as wrong', () => {
    expect(releaseMemoryMb('')).toBeUndefined();
    expect(releaseMemoryMb(' 8000 ')).toBe(8000);
    expect(releaseMemoryMb('0')).toBe(0);
    expect(releaseMemoryMb('2147483647')).toBe(2147483647);
    for (const wrong of ['-1', '1.5', '8g', '2147483648', 'eight']) {
      expect(releaseMemoryMb(wrong)).toBe(false);
      expect(releaseMemoryValid(wrong)).toBe(false);
    }
    expect(releaseMemoryValid('')).toBe(true);
  });

  it('opens with the MB offered, empty while none', () => {
    expect(releaseMemoryDraft(offering(8000, 100) as never)).toBe('8000');
    expect(releaseMemoryDraft({ releaseMemory: null } as never)).toBe('');
    expect(releaseMemoryDraft({})).toBe('');
  });

  it('sends a change, null to offer none, nothing when unchanged or wrong', () => {
    expect(releaseMemoryChange('', '8000')).toBe(8000);
    expect(releaseMemoryChange('8000', '4000')).toBe(4000);
    expect(releaseMemoryChange('8000', '')).toBeNull();
    expect(releaseMemoryChange('8000', '0')).toBeNull();
    expect(releaseMemoryChange('8000', '8000')).toBeUndefined();
    expect(releaseMemoryChange('', '0')).toBeUndefined();
    expect(releaseMemoryChange('', '')).toBeUndefined();
    expect(releaseMemoryChange('8000', '8 GB')).toBeUndefined();
  });
});

describe('a target’s release leases (qits-3532)', () => {
  const lease = (fields: Partial<TargetLease>): TargetLease =>
    ({ id: 'l', slotType: 'RELEASE', ...fields }) as TargetLease;

  it('splits the RELEASE leases from the slot types’, in the server’s order', () => {
    const all = [
      lease({ id: 'a', slotType: 'IMAGE_BUILD' }),
      lease({ id: 'b' }),
      lease({ id: 'c', slotType: 'WORKSPACE' }),
      lease({ id: 'd' }),
    ];
    expect(releaseLeases(all).map((l) => l.id)).toEqual(['b', 'd']);
    expect(slotLeases(all).map((l) => l.id)).toEqual(['a', 'c']);
  });

  it('marks a queued lease as waiting for release memory', () => {
    expect(releaseLeaseState('QUEUED')).toEqual({
      label: 'Queued · waits for release memory',
      tone: 'waiting',
    });
    expect(releaseLeaseState('GRANTED')).toEqual({ label: 'Granted', tone: 'ok' });
    expect(releaseLeaseState('RUNNING')).toEqual({ label: 'Running', tone: 'ok' });
    expect(releaseLeaseState('ENDING')).toEqual({ label: 'Ending', tone: 'neutral' });
    expect(releaseLeaseState('EXITED')).toEqual({ label: 'Exited', tone: 'neutral' });
    expect(releaseLeaseState('FAILED')).toEqual({ label: 'Failed', tone: 'failed' });
    expect(releaseLeaseState('ENDED')).toEqual({ label: 'Ended', tone: 'neutral' });
    expect(releaseLeaseState('NEW')).toEqual({ label: 'NEW', tone: 'neutral' });
    expect(releaseLeaseState(null)).toEqual({ label: 'Unknown', tone: 'neutral' });
  });

  it('says the MB a lease holds; a checkout step takes none', () => {
    expect(releaseLeaseMemory({ releaseMemory: 4000 })).toBe('4000 MB');
    expect(releaseLeaseMemory({ releaseMemory: 0 })).toBe('0 MB (takes none)');
    expect(releaseLeaseMemory({ releaseMemory: null } as never)).toBe('—');
  });

  it('counts its age from the grant, or from the request while queued', () => {
    const asked = '2026-01-01T00:00:00Z';
    const granted = '2026-01-01T00:05:00Z';
    expect(releaseLeaseSince({ state: 'RUNNING', requestedAt: asked, grantedAt: granted })).toBe(
      granted,
    );
    expect(releaseLeaseSince({ state: 'QUEUED', requestedAt: asked, grantedAt: null })).toBe(asked);
    expect(releaseLeaseSince({ state: 'GRANTED', requestedAt: asked, grantedAt: null })).toBe(
      asked,
    );
  });
});
