import type { RepositoryEntry, WrapperView } from './repository-records.consumes';
import { wrapperEntry } from './wrapper-commits';

/**
 * The GitHub token a project's backups push with (qits-3838), and what a person does to put a new
 * one in place when it is missing or GitHub refuses it.
 *
 * The backups reach GitHub through qits-egress-goservice (qits-3837): the project wrapper's
 * `.config/qits/egress.yml` grants `qits-githost-goservice` the routes `backup-git` and `backup-api`
 * with `secret: GITHUB_BACKUP`, which qits-deployments resolves to the project-namespaced setting
 * `QITS_EGRESS_SECRET_PROJECT_<SLUG>_GITHUB_BACKUP` of application `qits-egress-goservice` (the slug
 * upper-cased, `-` → `_`; `EgressDeclarationParser.projectSecret`). `qits egress secrets set`
 * prompts for the token, probes it at GitHub, and stores it; qits-deployments redeploys
 * `qits-egress-goservice` automatically.
 *
 * Everything here is derived from the githost's repository rows the page already reads: the backup
 * organisation is the GitHub organisation of the wrapper's backup url (else of any repository's
 * absolute github.com backup url). The environment is the platform's one environment, `dev`: the
 * rows do not name it.
 */

/** The secret's name in the project's `egress.yml` (`secret: GITHUB_BACKUP`). */
export const BACKUP_SECRET = 'GITHUB_BACKUP';

/** The application whose settings hold the egress secrets. */
export const EGRESS_APPLICATION = 'qits-egress-goservice';

/** The platform's one environment, where qits-egress-goservice runs. */
export const BACKUP_ENVIRONMENT = 'dev';

/**
 * Whether a last backup says the token is missing or refused: `AUTH_REQUIRED` (GitHub refused the
 * credentials), or a failure whose git output carries the egress's answer for a route whose secret
 * is not configured (`502`, `{"error":"secret not configured"}`).
 */
export function backupTokenNeeded(entries: readonly RepositoryEntry[]): boolean {
  return entries.some((entry) => {
    const last = entry.repository?.lastBackup;
    if (!entry.repository?.backupUrl || !last) return false;
    if (last.outcome === 'AUTH_REQUIRED') return true;
    const detail = last.detail ?? '';
    return (
      last.outcome === 'FAILED' &&
      (detail.includes('secret not configured') || detail.includes('returned error: 502'))
    );
  });
}

/** The GitHub organisation of an absolute `https://github.com/<org>/…` url, or null. */
export function githubOrganisation(url: string | null | undefined): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'github.com') return null;
  const org = parsed.pathname.split('/').filter(Boolean)[0];
  return org && /^[A-Za-z0-9][A-Za-z0-9-]*$/.test(org) ? org : null;
}

/**
 * The project's backup organisation: the wrapper's backup url's, else the first repository's with
 * an absolute github.com backup url. Null when no backup url names one.
 */
export function backupOrganisation(
  entries: readonly RepositoryEntry[],
  catalog: Pick<WrapperView, 'repositoryName'> | null | undefined,
): string | null {
  const wrapper = wrapperEntry(entries, catalog);
  const fromWrapper = githubOrganisation(wrapper?.repository?.backupUrl);
  if (fromWrapper) return fromWrapper;
  for (const entry of entries) {
    const org = githubOrganisation(entry.repository?.backupUrl);
    if (org) return org;
  }
  return null;
}

/**
 * GitHub's "new fine-grained personal access token" form, prefilled for the project's backups:
 * owned by the organisation, contents and administration write (push, and the twin's rename on
 * archive), a year's expiry. GitHub cannot preselect "All repositories"; the person picks it.
 */
export function backupTokenUrl(org: string, slug: string): string {
  const query = new URLSearchParams({
    name: `qits-backup-${org}`,
    description: `qits-egress backup git push and archive twin rename for project ${slug}`,
    target_name: org,
    contents: 'write',
    administration: 'write',
    expires_in: '365',
  });
  return `https://github.com/settings/personal-access-tokens/new?${query.toString()}`;
}

/** The project-namespaced egress secret name (and fragment on `/system/egress/secrets`). */
export function backupSecretName(slug: string): string {
  return `PROJECT_${slug.toUpperCase().replace(/-/g, '_')}_${BACKUP_SECRET}`;
}

/** The qits-egress-goservice setting the project's backup token goes into. */
export function backupSecretKey(slug: string): string {
  return `QITS_EGRESS_SECRET_${backupSecretName(slug)}`;
}

/** The single-statement command that prompts for, tests, and stores the backup token (qits-5777). */
export function backupSecretCommand(slug: string, environment = BACKUP_ENVIRONMENT): string {
  const base = `qits egress secrets set ${BACKUP_SECRET} --project ${slug}`;
  return environment === BACKUP_ENVIRONMENT ? base : `${base} --environment ${environment}`;
}
