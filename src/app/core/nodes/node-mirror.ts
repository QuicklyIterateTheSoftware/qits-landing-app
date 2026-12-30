import type { Signal } from '@angular/core';
import { hasRole, viewerHasRole } from '$core/auth/viewer-roles';
import type { MirrorPart } from '../../api/nodes';
import type { NodeMirrorDetails, NodeMirrorSummary } from './nodes.consumes';

/** Roles that may switch or reset a node's mirror (nodes-control contract §23). */
export const MIRROR_ADMIN_ROLES = ['qits:admin', 'qits:admin-agent', 'qits:desk-admin'] as const;

/** The three parts of a node's mirror, in display order. */
export const MIRROR_PARTS: readonly MirrorPart[] = ['git', 'packages', 'images'] as const;

/** Whether `token` carries any role that may switch or reset a node's mirror. */
export function hasMirrorAdminRole(token: string | null | undefined): boolean {
  return hasRole(token, MIRROR_ADMIN_ROLES);
}

/** Whether the signed-in viewer holds an admin role for mirror writes ({@link viewerHasRole}). */
export const mirrorAdminSignal = (): Signal<boolean> => viewerHasRole(MIRROR_ADMIN_ROLES);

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
