import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_SIGN_IN, QitsTokens } from '@qits/angular';
import { jwtGroups } from '$core/auth/viewer-roles';
import {
  hasMirrorAdminRole,
  hasOpenReset,
  isMirrorSwitching,
  mirrorAdminSignal,
  mirrorOverviewLabel,
  mirrorStateTone,
  openResetParts,
} from './node-mirror';
import type { NodeMirrorDetails, NodeMirrorSummary } from './nodes.consumes';

/** Builds an unsigned test JWT from parts so secret scanning never flags it. */
function testJwt(payload: object): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return [encode({ alg: 'none' }), encode(payload), 'sig'].join('.');
}

describe('node-mirror helpers', () => {
  describe('jwtGroups & hasMirrorAdminRole', () => {
    it('decodes string groups from a JWT payload', () => {
      const token = testJwt({ sub: 'alice', groups: ['qits:admin', 'qits:desk', 42] });
      expect(jwtGroups(token)).toEqual(['qits:admin', 'qits:desk']);
      expect(hasMirrorAdminRole(token)).toBe(true);
    });

    it.each(['qits:admin', 'qits:admin-agent', 'qits:desk-admin'])(
      'recognizes %s as a mirror admin role',
      (role) => {
        expect(hasMirrorAdminRole(testJwt({ sub: 'alice', groups: [role] }))).toBe(true);
      },
    );

    it.each([
      ['non-admin groups', testJwt({ sub: 'bob', groups: ['qits:desk', 'qits:agent'] })],
      ['empty groups', testJwt({ sub: 'bob', groups: [] })],
      ['missing groups', testJwt({ sub: 'bob' })],
      ['malformed token', 'not-a-jwt'],
      ['null', null],
      ['undefined', undefined],
    ])('returns false for %s', (_, token) => {
      expect(hasMirrorAdminRole(token)).toBe(false);
    });
  });

  describe('mirrorAdminSignal', () => {
    it('is false without QITS_SIGN_IN', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });
      const admin = TestBed.runInInjectionContext(() => mirrorAdminSignal());
      expect(admin()).toBe(false);
    });

    it('tracks accessToken groups and reacts to renewals()', async () => {
      const renewals = signal(0);
      const subject = signal<string | null>('alice');
      let currentToken: string | null = testJwt({ sub: 'alice', groups: ['qits:desk'] });
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: QITS_SIGN_IN, useValue: {} },
          {
            provide: QitsTokens,
            useValue: {
              renewals,
              subject,
              accessToken: () => Promise.resolve(currentToken),
            },
          },
        ],
      });
      const admin = TestBed.runInInjectionContext(() => mirrorAdminSignal());
      TestBed.tick();
      await Promise.resolve();
      expect(admin()).toBe(false);

      currentToken = testJwt({ sub: 'alice', groups: ['qits:admin'] });
      renewals.update((n) => n + 1);
      TestBed.tick();
      await Promise.resolve();
      expect(admin()).toBe(true);

      currentToken = testJwt({ sub: 'alice', groups: ['qits:agent'] });
      renewals.update((n) => n + 1);
      TestBed.tick();
      await Promise.resolve();
      expect(admin()).toBe(false);
    });
  });

  describe('overview & state helpers', () => {
    const base: NodeMirrorSummary = {
      node: { target: 'laptop' },
      manager: 'agent',
      serves: true,
      reported: { manager: 'agent', state: 'serves' },
    };

    it('formats agent, runner, handoff, non-serving and unreported overview labels', () => {
      expect(mirrorOverviewLabel(base)).toBe('agent, serves');
      expect(isMirrorSwitching(base)).toBe(false);

      const handoff: NodeMirrorSummary = {
        ...base,
        manager: 'agent',
        reported: { manager: 'runner', state: 'serves' },
      };
      expect(isMirrorSwitching(handoff)).toBe(true);
      expect(mirrorOverviewLabel(handoff)).toBe('runner → agent, serves');

      expect(
        mirrorOverviewLabel({
          ...base,
          serves: false,
          reported: { manager: 'agent', state: 'partly' },
        }),
      ).toBe('agent, partly');

      expect(
        mirrorOverviewLabel({
          ...base,
          serves: false,
          reported: { manager: 'agent', state: 'serves' },
        }),
      ).toBe('agent, not serving');

      expect(
        mirrorOverviewLabel({ ...base, manager: 'runner', serves: false, reported: null }),
      ).toBe('runner, not reported');
    });

    it('detects open resets per part', () => {
      const mirror = {
        resets: { git: 2, packages: 1, images: 0 },
        reported: { resets: { git: 1, packages: 1, images: 0 } },
      } as Pick<NodeMirrorDetails, 'resets' | 'reported'>;
      expect(hasOpenReset(mirror, 'git')).toBe(true);
      expect(hasOpenReset(mirror, 'packages')).toBe(false);
      expect(openResetParts(mirror)).toEqual(['git']);
    });

    it('maps mirror serving state to chip tones', () => {
      expect(mirrorStateTone(true, 'serves')).toBe('ok');
      expect(mirrorStateTone(false, 'serves')).toBe('waiting');
      expect(mirrorStateTone(false, 'starting')).toBe('waiting');
      expect(mirrorStateTone(false, 'partly')).toBe('waiting');
      expect(mirrorStateTone(false, 'down')).toBe('failed');
      expect(mirrorStateTone(false, 'absent')).toBe('failed');
      expect(mirrorStateTone(false, 'unknown')).toBe('neutral');
    });
  });
});
