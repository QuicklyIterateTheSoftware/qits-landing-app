import { QitsApiError, QitsOfflineError } from '@qits/angular';
import {
  explainSignInRefusal,
  isTerminalSignIn,
  loginStateChip,
  runningSignInId,
  signInHarnessLabel,
  signInRefusalOf,
  signInSentence,
} from './harness-logins';
import { HARNESS_SIGN_IN_START } from './harness-logins.operations';

describe('harness-logins helpers (qits-5830)', () => {
  it('identifies terminal sign-in states', () => {
    expect(isTerminalSignIn('STARTING')).toBe(false);
    expect(isTerminalSignIn('AWAITING_CODE')).toBe(false);
    expect(isTerminalSignIn('COMPLETED')).toBe(true);
    expect(isTerminalSignIn('FAILED')).toBe(true);
    expect(isTerminalSignIn('CANCELLED')).toBe(true);
    expect(isTerminalSignIn(null)).toBe(false);
  });

  it('names Claude and Antigravity', () => {
    expect(signInHarnessLabel('claude')).toBe('Claude Code');
    expect(signInHarnessLabel('agy')).toBe('Antigravity');
  });

  it('maps egress login states to chip labels and tones', () => {
    expect(loginStateChip('OK')).toEqual({ label: 'Signed in', tone: 'ok' });
    expect(loginStateChip('EXPIRING')).toEqual({ label: 'Expiring', tone: 'waiting' });
    expect(loginStateChip('FAILED')).toEqual({ label: 'Failed', tone: 'failed' });
    expect(loginStateChip('MISSING')).toEqual({ label: 'Signed out', tone: 'failed' });
    expect(loginStateChip('UNAVAILABLE')).toEqual({ label: 'Unavailable', tone: 'waiting' });
  });

  it('describes each sign-in state in one sentence', () => {
    expect(signInSentence('STARTING')).toBe('Starting the sign-in…');
    expect(signInSentence('AWAITING_CODE')).toContain('paste the code');
    expect(signInSentence('COMPLETED')).toBe('Signed in.');
    expect(signInSentence('FAILED', 'token exchange refused')).toBe(
      'The sign-in failed. token exchange refused.',
    );
    expect(signInSentence('CANCELLED')).toBe('The sign-in was cancelled.');
  });

  it('extracts a running sign-in id from a SIGN_IN_RUNNING message', () => {
    expect(
      runningSignInId('A claude sign-in is running: 00000000-0000-4000-8000-000000000003'),
    ).toBe('00000000-0000-4000-8000-000000000003');
    expect(runningSignInId('already running')).toBeUndefined();
  });

  it('explains sign-in refusals clearly', () => {
    expect(
      explainSignInRefusal(signInRefusalOf(new QitsOfflineError('offline')), 'start the sign-in'),
    ).toContain('offline');
    expect(
      explainSignInRefusal(
        signInRefusalOf(new QitsApiError(403, {}, HARNESS_SIGN_IN_START)),
        'start the sign-in',
      ),
    ).toContain('qits:admin');
    expect(
      explainSignInRefusal(
        signInRefusalOf(
          new QitsApiError(503, { message: 'no healthy docker node' }, HARNESS_SIGN_IN_START),
        ),
        'start the sign-in',
      ),
    ).toContain('no healthy docker node');
  });
});
