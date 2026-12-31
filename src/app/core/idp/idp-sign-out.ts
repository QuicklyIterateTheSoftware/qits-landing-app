import { DOCUMENT } from '@angular/common';
import { inject, Injectable, InjectionToken } from '@angular/core';
import { QITS_SIGN_IN, QITS_SIGN_IN_FETCH, QitsTokens } from '@qits/angular';
import { PlatformOrigins } from '$core/platform/platform-origins';

/** The idp's cookie-only logout endpoint, clearing `qits-session` and `qits-device`. */
export const IDP_LOGOUT_PATH = '/idp/api/auth/logout';

/** The idp's login page, where Sign out leaves to. */
export const IDP_LOGIN_PATH = '/idp/login';

/**
 * Full-document navigation seam for Sign out, defaulting to `document.location.assign`.
 * Specs override it so jsdom does not attempt a real navigation.
 */
export const IDP_SIGN_OUT_ASSIGN = new InjectionToken<(url: string) => void>(
  'IDP_SIGN_OUT_ASSIGN',
  {
    providedIn: 'root',
    factory: () => {
      const document = inject(DOCUMENT);
      return (url: string) => document.location.assign(url);
    },
  },
);

/**
 * Signs the visitor out of both the browser session cookie (`POST /idp/api/auth/logout` with
 * `credentials: 'include'` and no `Authorization` header) and the SPA's bearer tokens
 * (`QitsTokens.logout()` + `QitsTokens.forgetUser()`), then navigates to `${idpOrigin}/idp/login`
 * even if the logout POST fails (qits-6073).
 */
@Injectable({ providedIn: 'root' })
export class IdpSignOut {
  private readonly fetch = inject(QITS_SIGN_IN_FETCH);
  private readonly origins = inject(PlatformOrigins);
  private readonly assign = inject(IDP_SIGN_OUT_ASSIGN);
  private readonly tokens = inject(QITS_SIGN_IN, { optional: true })
    ? inject(QitsTokens, { optional: true })
    : null;

  async signOut(): Promise<void> {
    const idpOrigin = this.origins.page('idp') || this.origins.api('idp');
    if (idpOrigin) {
      try {
        await this.fetch(`${idpOrigin}${IDP_LOGOUT_PATH}`, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
        });
      } catch {
        // Leave for the login page even when the logout POST fails.
      }
    }
    this.tokens?.logout();
    this.tokens?.forgetUser();
    this.assign(`${idpOrigin}${IDP_LOGIN_PATH}`);
  }
}
