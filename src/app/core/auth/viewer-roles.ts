import { isPlatformBrowser } from '@angular/common';
import {
  assertInInjectionContext,
  effect,
  inject,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import { QITS_SIGN_IN, QitsTokens } from '@qits/angular';

/**
 * Decodes the `groups` claim from an unverified JWT access token. Malformed tokens or missing
 * claims yield an empty list.
 */
export function jwtGroups(token: string | null | undefined): readonly string[] {
  if (!token) return [];
  const parts = token.split('.');
  if (parts.length < 2 || !parts[1]) return [];
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = JSON.parse(atob(padded)) as { groups?: unknown };
    return Array.isArray(json.groups)
      ? json.groups.filter((entry): entry is string => typeof entry === 'string')
      : [];
  } catch {
    return [];
  }
}

/** Whether `token` carries one of `roles`. */
export function hasRole(token: string | null | undefined, roles: readonly string[]): boolean {
  const groups = jwtGroups(token);
  return roles.some((role) => groups.includes(role));
}

/**
 * Reactive signal for whether the signed-in viewer holds one of `roles`, to offer only what they may do;
 * the service decides all the same.
 * Starts as `false` before roles are known (or outside a browser / without sign-in) and updates
 * whenever `QitsTokens.renewals()` or `QitsTokens.subject()` changes.
 */
export function viewerHasRole(roles: readonly string[]): Signal<boolean> {
  assertInInjectionContext(viewerHasRole);
  const has = signal(false);
  if (!isPlatformBrowser(inject(PLATFORM_ID))) return has.asReadonly();
  const tokens = inject(QITS_SIGN_IN, { optional: true }) ? inject(QitsTokens) : null;
  if (!tokens) return has.asReadonly();

  let generation = 0;
  effect((onCleanup) => {
    void tokens.renewals();
    void tokens.subject();
    const current = ++generation;
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });
    void tokens.accessToken().then(
      (token) => {
        if (!cancelled && current === generation) {
          has.set(hasRole(token, roles));
        }
      },
      () => {
        if (!cancelled && current === generation) {
          has.set(false);
        }
      },
    );
  });
  return has.asReadonly();
}
