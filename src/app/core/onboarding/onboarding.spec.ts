import {
  DEFAULT_TTL,
  MINT_FORBIDDEN,
  mintBlocked,
  mintBody,
  mintRefusal,
  MINTED_KINDS,
  newestFirst,
  REVOKE_FORBIDDEN,
  revokeRefusal,
  shortId,
  TTL_CHOICES,
} from './onboarding';
import type { AuditEntry } from './onboarding.consumes';

describe('onboarding', () => {
  const form = { kind: 'WORKSTATION' as const, label: 'laptop', ttl: DEFAULT_TTL, targetId: '' };

  it('mints for computers and targets only: phones and people get the idp’s link (qits-5480)', () => {
    expect(MINTED_KINDS).toEqual(['WORKSTATION', 'TARGET']);
  });

  it('offers 1h to 7d, 24h by default', () => {
    expect(TTL_CHOICES[0].ttl).toBe('1h');
    expect(TTL_CHOICES.at(-1)?.ttl).toBe('168h');
    expect(TTL_CHOICES.map((c) => c.ttl)).toContain(DEFAULT_TTL);
    expect(DEFAULT_TTL).toBe('24h');
  });

  it('blocks a mint without a label, with a label too long, or a TARGET without its target', () => {
    expect(mintBlocked(form)).toBeNull();
    expect(mintBlocked({ ...form, label: '  ' })).toContain('label');
    expect(mintBlocked({ ...form, label: 'x'.repeat(65) })).toContain('64');
    expect(mintBlocked({ ...form, kind: 'TARGET' })).toContain('target');
    expect(mintBlocked({ ...form, kind: 'TARGET', targetId: 't' })).toBeNull();
  });

  it('sends a TARGET’s target and no other kind’s, the label trimmed', () => {
    expect(mintBody({ ...form, label: ' laptop ', targetId: 'ignored' })).toEqual({
      kind: 'WORKSTATION',
      label: 'laptop',
      ttl: '24h',
    });
    expect(mintBody({ ...form, kind: 'TARGET', targetId: 't' })).toEqual({
      kind: 'TARGET',
      label: 'laptop',
      ttl: '24h',
      targetId: 't',
    });
  });

  it('says a refused mint by role, in the service’s words, or for qits-system', () => {
    expect(mintRefusal(undefined, 403)).toBe(MINT_FORBIDDEN);
    expect(mintRefusal({ error: 'bad-request', detail: 'ttl over 168h' }, 400)).toBe(
      'ttl over 168h',
    );
    expect(mintRefusal({ error: 'upstream' }, 502)).toContain('qits-system');
    expect(mintRefusal(undefined, 500)).toBe('The mint was refused (500).');
    expect(mintRefusal(undefined, undefined)).toBe('qits-onboarding could not be reached.');
  });

  it('says a refused revoke by role, as no longer active, or gone', () => {
    expect(revokeRefusal(undefined, 403)).toBe(REVOKE_FORBIDDEN);
    expect(revokeRefusal({ error: 'not-active' }, 409)).toContain('no longer active');
    expect(revokeRefusal({ error: 'not-found' }, 404)).toBe('The token no longer exists.');
    expect(revokeRefusal({ detail: 'boom' }, 500)).toBe('boom');
  });

  it('orders the audit newest first, a tie in its order', () => {
    const entry = (id: string, at: string): AuditEntry => ({ id, at });
    expect(
      newestFirst([
        entry('a', '2026-01-01T00:00:00Z'),
        entry('b', '2026-01-02T00:00:00Z'),
        entry('c', '2026-01-01T00:00:00Z'),
      ]).map((e) => e.id),
    ).toEqual(['b', 'a', 'c']);
  });

  it('shortens an id to eight characters', () => {
    expect(shortId('00000000-0000-4000-8000-000000000001')).toBe('00000000');
    expect(shortId(null)).toBe('');
  });
});
