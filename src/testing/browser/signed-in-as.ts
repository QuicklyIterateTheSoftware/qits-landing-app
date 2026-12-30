import type { EnvironmentProviders, Provider } from '@angular/core';
import { provideQitsBearerSignIn } from '@qits/angular';

/** Where `QitsTokens` keeps this app's tokens (client `qits-spa`). */
const TOKENS = 'qits.sign-in.qits-spa.tokens';

/** A JWT whose payload names `sub` (and optional `groups`), as `QitsTokens` decodes it (unverified). */
function jwt(sub: string, groups?: readonly string[]): string {
  const part = (value: object) =>
    btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const payload = groups ? { sub, groups } : { sub };
  return `${part({ alg: 'none' })}.${part(payload)}.signature`;
}

/**
 * Signs `subject` in for a page spec, so `QitsTokens.subject()` answers it: what a page offers only
 * to the author of something needs one (qits-3668), and what a page offers only to an admin checks
 * `groups` (qits-5792). Put it BEFORE `provideAppRoute()`, whose session lets every navigation
 * through. The token is unsigned and nothing sends it. Undo it in `afterEach` with {@link signOut}.
 */
export function signedInAs(
  subject: string,
  groups?: readonly string[],
): (Provider | EnvironmentProviders)[] {
  sessionStorage.setItem(
    TOKENS,
    JSON.stringify({
      accessToken: jwt(subject, groups),
      // Past any clock a spec sets, so nothing refreshes it.
      accessExpiresAt: Date.parse('2100-01-01T00:00:00Z'),
      refreshToken: 'refresh-token',
      refreshExpiresAt: Date.parse('2100-01-01T00:00:00Z'),
    }),
  );
  return [
    provideQitsBearerSignIn({
      clientId: 'qits-spa',
      platformDomain: 'qits.example.test',
      callbackRoute: false,
    }),
  ];
}

/** Forgets who {@link signedInAs} signed in. */
export function signOut(): void {
  sessionStorage.removeItem(TOKENS);
}
