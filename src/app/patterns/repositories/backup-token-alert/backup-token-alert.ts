import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { exit, outcomes, QitsExit } from '@qits/angular';
import {
  backupSecretCommand,
  backupSecretName,
  backupTokenUrl,
} from '$core/repositories/backup-token';

/**
 * The Components page's GitHub backup token alert (qits-3838, extended by qits-5777): tells the
 * owner to create a fine-grained token with "All repositories", links the prefilled GitHub form
 * when a backup URL names an organisation, links the platform's one Egress secrets page at
 * `#PROJECT_<SLUG>_GITHUB_BACKUP` (`open-backup-token-secret`), and prints the single-statement
 * `qits egress secrets set GITHUB_BACKUP --project <slug>` command.
 *
 * Held as a pattern component (like `RepositoryCard`) because no githost golden master records an
 * `AUTH_REQUIRED` backup outcome, so `backup-token-alert.browser.spec.ts` covers its screenshot
 * and exit outcome directly while `ProjectRepositoriesPage` renders it in the alert box.
 */
@Component({
  selector: 'app-backup-token-alert',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsExit],
  host: { class: 'backup-token flex flex-col items-start gap-1.5 text-warning-strong' },
  template: `
    <p class="m-0">
      The project’s GitHub backup token is missing or was rejected. Create a new fine-grained token,
      select <strong>All repositories</strong>, then store it with the command below
      (qits-egress-goservice redeploys automatically).
    </p>
    <div class="flex flex-wrap items-center gap-3">
      @if (tokenUrl(); as url) {
        <a
          class="font-medium underline"
          [href]="url"
          [attr.title]="'A fine-grained token owned by ' + backupOrg()"
          target="_blank"
          rel="noopener noreferrer"
          >Create the prefilled token on GitHub</a
        >
      } @else {
        <p class="m-0">No backup url names a GitHub organisation to prefill the token for.</p>
      }
      <a
        class="font-medium underline"
        [qitsExit]="backupSecret.secret"
        [exitFragment]="secretAnchor()"
        data-egress-secrets-link
        >Open in Egress secrets</a
      >
    </div>
    <code class="block max-w-full font-mono text-xs break-all">{{ secretCommand() }}</code>
  `,
})
export class BackupTokenAlert {
  /** The project slug whose `GITHUB_BACKUP` secret is missing or refused. */
  readonly slug = input.required<string>();

  /** The GitHub organisation from the project's backup URLs, if any. */
  readonly backupOrg = input<string | null>(null);

  /** Opens the platform's one Egress secrets page at this project's backup secret (qits-5777). */
  protected readonly backupSecret = outcomes('open-backup-token-secret', {
    secret: exit('system/egress/secrets'),
  });

  /** GitHub's prefilled fine-grained token form when a backup URL names an organisation. */
  protected readonly tokenUrl = computed(() => {
    const org = this.backupOrg();
    const slug = this.slug();
    return org && slug ? backupTokenUrl(org, slug) : null;
  });

  /** Fragment targeting this project's backup secret on `/system/egress/secrets`. */
  protected readonly secretAnchor = computed(() =>
    this.slug() ? backupSecretName(this.slug()) : undefined,
  );

  /** The single-statement command that prompts for, tests, and stores the backup token. */
  protected readonly secretCommand = computed(() => backupSecretCommand(this.slug()));
}
