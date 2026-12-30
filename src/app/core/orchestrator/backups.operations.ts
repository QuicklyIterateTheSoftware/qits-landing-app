import { qitsOperation } from '@qits/angular';
import { getComponentBackup, listBackups } from '../../api/orchestrator';
import { GET_COMPONENT_BACKUP, LIST_BACKUPS } from './backups.consumes';

/**
 * qits-orchestrator's backup read doors declared as operations (qits-6000), for the platform
 * Backups overview (`SystemBackupsPage`) and a component's Backup card (`ComponentBackupCard`);
 * `backups.operations.pact.spec.ts` binds each with the same provider, operationId and `consumes`.
 * Every door answers `qits:admin`, `qits:admin-agent`, `qits:desk-admin`, `qits:system` and
 * `qits:agent` only; anyone else gets a 403.
 */

/**
 * Platform-wide backup overview (`listBackups`, `GET /orchestrator/api/backups`): shared-once
 * repository total, latest backup and restore-test runs, and every component sorted largest-first.
 */
export const BACKUP_OVERVIEW = qitsOperation({
  provider: 'qits-orchestrator-goservice',
  operationId: 'listBackups',
  method: 'GET',
  call: listBackups,
  consumes: LIST_BACKUPS,
});

/**
 * One component's backup detail (`getComponentBackup`,
 * `GET /orchestrator/api/backups/projects/{slug}/components/{repo}`): what is backed up, copies,
 * default vs declared source, space, excluded tables/directories with reasons, recent snapshots,
 * and last restore test. 404: no backup record for that project and component.
 */
export const COMPONENT_BACKUP = qitsOperation({
  provider: 'qits-orchestrator-goservice',
  operationId: 'getComponentBackup',
  method: 'GET',
  call: getComponentBackup,
  consumes: GET_COMPONENT_BACKUP,
});
