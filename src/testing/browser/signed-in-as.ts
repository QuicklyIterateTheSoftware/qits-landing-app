import type { EnvironmentProviders, Provider } from '@angular/core';
import { provideQitsBearerSignIn } from '@qits/angular';

/** Where `QitsTokens` keeps this app's tokens (client `qits-spa`). */
const TOKENS = 'qits.sign-in.qits-spa.tokens';

/** A JWT whose payload names `sub`, as `QitsTokens` decodes it (unverified). */
function jwt(sub: string): string {
  const part = (value: object) =>
    btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${part({ alg: 'none' })}.${part({ sub })}.signature`;
}

/**
 * Signs `subject` in for a page spec, so `QitsTokens.subject()` answers it: what a page offers only
 * to the author of something needs one (qits-3668). Put it BEFORE `provideAppRoute()`, whose session
 * lets every navigation through. The token is unsigned and nothing sends it. Undo it in `afterEach`
 * with {@link signOut}.
 */
export function signedInAs(subject: string): (Provider | EnvironmentProviders)[] {
  sessionStorage.setItem(
    TOKENS,
    JSON.stringify({
      accessToken: jwt(subject),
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
