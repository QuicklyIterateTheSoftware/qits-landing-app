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
import type { MirrorPart } from '../../api/nodes';
import type { NodeMirrorDetails, NodeMirrorSummary } from './nodes.consumes';

/** Roles that may switch or reset a node's mirror (nodes-control contract §23). */
export const MIRROR_ADMIN_ROLES = ['qits:admin', 'qits:admin-agent', 'qits:desk-admin'] as const;

/** The three parts of a node's mirror, in display order. */
export const MIRROR_PARTS: readonly MirrorPart[] = ['git', 'packages', 'images'] as const;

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

/** Whether `token` carries any role that may switch or reset a node's mirror. */
export function hasMirrorAdminRole(token: string | null | undefined): boolean {
  const groups = jwtGroups(token);
  return MIRROR_ADMIN_ROLES.some((role) => groups.includes(role));
}

/**
 * Reactive signal for whether the signed-in viewer holds an admin role for mirror writes.
 * Starts as `false` before roles are known (or outside a browser / without sign-in) and updates
 * whenever `QitsTokens.renewals()` or `QitsTokens.subject()` changes.
 */
export function mirrorAdminSignal(): Signal<boolean> {
  assertInInjectionContext(mirrorAdminSignal);
  const admin = signal(false);
  if (!isPlatformBrowser(inject(PLATFORM_ID))) return admin.asReadonly();
  const tokens = inject(QITS_SIGN_IN, { optional: true }) ? inject(QitsTokens) : null;
  if (!tokens) return admin.asReadonly();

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
          admin.set(hasMirrorAdminRole(token));
        }
      },
      () => {
        if (!cancelled && current === generation) {
          admin.set(false);
        }
      },
    );
  });
  return admin.asReadonly();
}

/** Whether a handoff between runner and agent is pending. */
export function isMirrorSwitching(
  mirror: Pick<NodeMirrorSummary, 'manager' | 'reported'>,
): boolean {
  return mirror.reported !== null && mirror.manager !== mirror.reported.manager;
}

/** Compact one-line summary for a machine row on `/nodes`. */
export function mirrorOverviewLabel(
  entry: Pick<NodeMirrorSummary, 'manager' | 'serves' | 'reported'>,
): string {
  if (!entry.reported) {
    return `${entry.manager}, not reported`;
  }
  const who =
    entry.manager !== entry.reported.manager
      ? `${entry.reported.manager} → ${entry.manager}`
      : entry.reported.manager;
  const serving = entry.serves
    ? 'serves'
    : entry.reported.state === 'serves'
      ? 'not serving'
      : entry.reported.state;
  return `${who}, ${serving}`;
}

/** Whether `part` has an open (waiting or running) reset. */
export function hasOpenReset(
  mirror: Pick<NodeMirrorDetails, 'resets' | 'reported'>,
  part: MirrorPart,
): boolean {
  return mirror.resets[part] > (mirror.reported?.resets[part] ?? 0);
}

/** Parts of the mirror that currently have an open reset. */
export function openResetParts(
  mirror: Pick<NodeMirrorDetails, 'resets' | 'reported'>,
): readonly MirrorPart[] {
  return MIRROR_PARTS.filter((part) => hasOpenReset(mirror, part));
}

/** Chip tone for a mirror's serving state. */
export function mirrorStateTone(
  serves: boolean,
  state: string | null | undefined,
): 'ok' | 'waiting' | 'failed' | 'neutral' {
  if (serves && state === 'serves') return 'ok';
  if (state === 'starting' || state === 'partly' || state === 'serves') return 'waiting';
  if (state === 'down' || state === 'absent') return 'failed';
  return 'neutral';
}
