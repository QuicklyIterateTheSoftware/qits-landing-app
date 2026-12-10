import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField, sourceMark } from '@qits/angular';
import { REPOSITORY_SUMMARIES } from '$core/ci/ci.operations';
import { APPLICATION_CONTAINERS } from '$core/deployments/deployments.operations';
import { languageRows, type LanguageLines, type LineTotals } from '$core/loc/lines-of-code';
import { LOC_LIST } from '$core/loc/loc.operations';
import { ARTIFACT_PUBLISHERS } from '$core/maintenance/maintenance.operations';
import { formatSeconds } from '$core/release/shadow-release';
import { PROJECT_RELEASES } from '$core/release/shadow-release.operations';
import type { RepositoryFacts } from '$core/repositories/component-facts';
import type { RepositoryEntry } from '$core/repositories/repository-records.consumes';
import { SWARM_SERVICE_STATES } from '$core/system/swarm.operations';
import { LanguageLinesTable } from '$patterns/loc/language-lines/language-lines';
import { CardBody, CardExpandable, CardHeader } from '$ui/components/card/base-card';
import { CardSilent } from '$ui/components/card/card-silent';
import { Chip } from '$ui/components/chip/chip';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { Stat } from '$ui/components/stat/stat';

/** A repository as the card shows it: the entry's, cut to what `PROJECT_REPOSITORIES` reads. */
type Repository = NonNullable<RepositoryEntry['repository']>;

/** What the card shows before (or without) a repository: nothing. */
const NO_REPOSITORY: Repository = {};

/** What the card shows before (or without) the page's facts: nothing known yet. */
const NO_FACTS: RepositoryFacts = {
  lines: undefined,
  pipeline: undefined,
  artifacts: undefined,
  services: [],
  release: undefined,
};

/** How a repository's last backup reads on its card, and the colour it reads in. */
interface Backup {
  readonly label: string;
  readonly tone: 'ok' | 'failed' | 'neutral';
}

/**
 * One repository of the Components page (qits-3653): its name, with a badge set into each corner of
 * the tile, then a 50/50 row of its backup state (left, mirrored) and its deployment (right).
 *
 * - Top left: `Artifacts <n>`, how many artifacts it publishes, linking its Artifacts page
 *   (`open-repository-facts` `artifacts`).
 * - Top right: its CI pipeline, the release archetype its `release.yml` names (`app`,
 *   `java-service`, …), linking its CI runs (`open-repository-facts` `ci`).
 * - Bottom left: `loc <n>k`, its main lines of code; bottom right: `test loc <n>k`, its test lines.
 *   Always in thousands, rounded (`thousands`), so 400 lines read `0k` and 1.2 million `1200k`.
 *
 * A badge sits in the very corner: square where it meets the tile's edges, whose clip rounds the
 * outer corner, and rounded on the one inner corner (the Stat tab's shape).
 *
 * The backup state: "No twin" without a forge twin (no backup URL), "Never" for a twin never backed
 * up, else the last outcome: Succeeded (the success tone), Failed / Unreachable / Auth needed (the
 * danger tone). The deployment: the state of each swarm service it runs as, as the System
 * section's services page words it, linking the service's page (`service`); "–" when it runs as
 * none. Its last release, when the new release model has one, follows the row: its version and
 * release time, waits on people left out (`releaseSeconds`), linking its release requests
 * (`releases`).
 *
 * The expandable section holds its clone URL, backup URL and main branch, each selectable as a
 * whole for copying, and its lines of code per language, main and test apart (`app-language-lines`,
 * the project card's table, with its "Other" rule). Its pages (contracts, entities, UI builder,
 * docs) are linked from the repository's own page, which its name opens (`open-repository` `page`,
 * qits-2478).
 *
 * What the page knows of the repository beside its row comes as `facts` (`ComponentFacts`). A fact
 * still unknown, refused or failed is not drawn: each read hides only its own part. The facts are
 * the page's reads, joined per repository, so they carry plain marks naming their read (`marks`).
 *
 * It marks what it shows (qits-2146): the card is the repository (`qitsEntity`, by `id`), its name,
 * clone URL, backup URL and main branch are fields, and the backup state is marked derived from the
 * fields it reads. The entry is typed from the consumed client answer (`RepositoryEntry`,
 * `PROJECT_REPOSITORIES`).
 */
@Component({
  selector: 'app-repository-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CardSilent,
    CardHeader,
    CardBody,
    CardExpandable,
    Chip,
    LanguageLinesTable,
    Spinner,
    Stat,
    QitsEntity,
    QitsExit,
    QitsField,
  ],
  host: { class: 'block' },
  template: `
    @let repository = shown();
    @let known = facts() ?? noFacts;
    @let lines = totals();
    <ui-card-silent [qitsEntity]="repository" entityKey="id">
      <card-header class="relative bg-surface-muted px-3 pt-6 pb-2 text-center font-mono text-fg">
        @if (known.artifacts !== undefined) {
          <a
            class="artifacts corner absolute top-0 left-0 rounded-br-lg"
            [qitsExit]="factLinks.artifacts"
            [exitParams]="params()"
            [attr.data-qits-source]="marks.artifacts"
            data-qits-derived="repository"
            >Artifacts {{ known.artifacts }}</a
          >
        }
        @if (known.pipeline; as pipeline) {
          <a
            class="pipeline corner absolute top-0 right-0 rounded-bl-lg"
            title="CI pipeline"
            [qitsExit]="factLinks.ci"
            [exitParams]="params()"
            [attr.data-qits-source]="marks.pipeline"
            data-qits-derived="repositories.archetypeName"
            >{{ pipeline }}</a
          >
        }
        <a
          class="name text-fg no-underline hover:underline"
          [qitsExit]="opening.page"
          [exitParams]="params()"
          [fieldOf]="repository"
          qitsField="name"
          >{{ repository.name ?? '' }}</a
        >
      </card-header>
      <card-body flush>
        <div class="grid grid-cols-2">
          <ui-stat class="backup w-full" label="Backup" mirrored>
            @let backup = backupOf(repository);
            <span
              class="whitespace-nowrap"
              [class]="
                backup.tone === 'ok'
                  ? 'text-success'
                  : backup.tone === 'failed'
                    ? 'text-danger'
                    : 'text-fg-soft'
              "
              [fieldOf]="repository"
              [qitsField]="{ derived: ['backupUrl', 'lastBackup.outcome'] }"
              >{{ backup.label }}</span
            >
          </ui-stat>
          <ui-stat
            class="deployment w-full [&_dt]:border-l-[0.5px] [&_dt]:border-line-strong"
            label="Deployment"
          >
            <span
              class="flex flex-wrap justify-end gap-1"
              [attr.data-qits-source]="marks.services"
              data-qits-derived="replicas"
            >
              @for (service of known.services; track service.name) {
                <a
                  class="no-underline"
                  [title]="service.name"
                  [qitsExit]="factLinks.service"
                  [exitParams]="{ id: service.name }"
                  ><ui-chip [label]="service.state.label" [tone]="service.state.tone"
                /></a>
              } @empty {
                <span class="text-fg-soft">–</span>
              }
            </span>
          </ui-stat>
        </div>
        @if (known.release; as release) {
          <div
            class="release truncate border-t-[0.5px] border-line-strong px-2 py-1 text-xs"
            [attr.data-qits-source]="marks.release"
            data-qits-derived="requests"
          >
            <span class="text-fg-soft">Release </span>
            <a
              class="font-mono text-fg no-underline hover:underline"
              [qitsExit]="factLinks.releases"
              [exitParams]="params()"
              >{{ release.version }}</a
            >
            @if (release.seconds !== undefined) {
              <span class="text-fg-soft"> · {{ duration(release.seconds) }}</span>
            }
          </div>
        }
        <div
          class="relative h-5 border-t-[0.5px] border-line-strong"
          [attr.data-qits-source]="marks.lines"
          data-qits-derived="entries.languages"
        >
          @if (lines) {
            <span class="loc corner absolute bottom-0 left-0 rounded-tr-lg"
              >loc {{ thousands(lines.main) }}</span
            >
            <span class="test-loc corner absolute right-0 bottom-0 rounded-tl-lg"
              >test loc {{ thousands(lines.test) }}</span
            >
          }
        </div>
      </card-body>
      <card-expandable>
        <dl class="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-3 pt-2 text-[0.8125rem]">
          <dt class="text-fg-soft">Clone</dt>
          <dd
            class="clone m-0 font-mono break-all select-all"
            [fieldOf]="repository"
            qitsField="cloneUrl"
          >
            {{ repository.cloneUrl ?? '–' }}
          </dd>
          <dt class="text-fg-soft">Backup</dt>
          <dd
            class="backup-url m-0 font-mono break-all select-all"
            [fieldOf]="repository"
            qitsField="backupUrl"
          >
            {{ repository.backupUrl ?? '–' }}
          </dd>
          <dt class="text-fg-soft">Main branch</dt>
          <dd
            class="main-branch m-0 font-mono select-all"
            [fieldOf]="repository"
            qitsField="mainBranch"
          >
            {{ repository.mainBranch ?? '–' }}
          </dd>
        </dl>
        <ui-spinner class="mt-2" [state]="linesState()">
          <app-language-lines [rows]="languageRows()" [loaded]="linesState() === 'loaded'" />
        </ui-spinner>
      </card-expandable>
    </ui-card-silent>
  `,
  styles: `
    .corner {
      background: var(--color-surface-active);
      padding: 0.125rem 0.5rem;
      font-family: var(--font-sans);
      font-size: 0.75rem;
      line-height: 1rem;
      font-weight: 600;
      color: var(--color-fg);
      text-decoration: none;
      white-space: nowrap;
    }
    a.corner:hover {
      text-decoration: underline;
    }
  `,
})
export class RepositoryCard {
  readonly entry = input.required<RepositoryEntry>();
  /** The open project's slug, for the links to the repository's pages. */
  readonly slug = input.required<string>();
  /** What the page knows of the repository beside its row (qits-3653); nothing while unset. */
  readonly facts = input<RepositoryFacts>();

  protected readonly noFacts = NO_FACTS;

  /** The reads the facts come from, as plain marks (the page's reads, joined per repository). */
  protected readonly marks = {
    artifacts: sourceMark(ARTIFACT_PUBLISHERS),
    lines: sourceMark(LOC_LIST),
    pipeline: sourceMark(REPOSITORY_SUMMARIES),
    services: `${sourceMark(APPLICATION_CONTAINERS)} ${sourceMark(SWARM_SERVICE_STATES)}`,
    release: sourceMark(PROJECT_RELEASES),
  } as const;

  /** The facts' links: Artifacts, CI runs, the swarm service's page, the release requests. */
  protected readonly factLinks = outcomes('open-repository-facts', {
    artifacts: exit('projects/:slug/components/:repo/artifacts'),
    ci: exit('projects/:slug/releases/ci/:repo'),
    service: exit('system/swarm/services/:id'),
    releases: exit('projects/:slug/components/:repo/release-requests'),
  });

  /** The lines, once read; undefined while unread or failed. */
  protected readonly totals = computed((): LineTotals | undefined => {
    const lines = this.facts()?.lines;
    return lines && lines !== 'error' ? lines : undefined;
  });

  /** Lines as whole thousands: `150k`, also below a thousand (`0k`) and above a million. */
  protected thousands(lines: number): string {
    return `${Math.round(lines / 1000)}k`;
  }

  /** Loading until the lines are read; an error when qits-githost failed. */
  protected readonly linesState = computed((): LoadState => {
    const lines = this.facts()?.lines;
    if (lines === 'error') return 'error';
    return lines ? 'loaded' : 'loading';
  });

  /** The lines per language, as the project card cuts them (`languageRows`). */
  protected readonly languageRows = computed((): readonly LanguageLines[] => {
    const lines = this.facts()?.lines;
    return !lines || lines === 'error' ? [] : languageRows(lines.languages);
  });

  /** A release time as a duration (`30m 0s`), as the shadow panel words one. */
  protected duration(seconds: number): string {
    return formatSeconds(seconds);
  }

  /** The repository the entry holds; an empty one without. */
  protected readonly shown = computed(() => this.entry().repository ?? NO_REPOSITORY);

  /** The repository's name, for its pages' links. */
  private readonly name = computed(() => this.entry().repository?.name ?? '');

  /** The name: the repository's own page (qits-2478). */
  protected readonly opening = outcomes('open-repository', {
    page: exit('projects/:slug/components/:repo'),
  });

  /** The repository's pages' exit params. */
  protected readonly params = computed(() => ({ slug: this.slug(), repo: this.name() }));

  /** How the repository's last backup reads. */
  protected backupOf(repository: Repository): Backup {
    if (!repository.backupUrl) return { label: 'No twin', tone: 'neutral' };
    switch (repository.lastBackup?.outcome) {
      case undefined:
        return { label: 'Never', tone: 'neutral' };
      case 'SUCCEEDED':
        return { label: 'Succeeded', tone: 'ok' };
      case 'FAILED':
        return { label: 'Failed', tone: 'failed' };
      case 'UNREACHABLE':
        return { label: 'Unreachable', tone: 'failed' };
      case 'AUTH_REQUIRED':
        return { label: 'Auth needed', tone: 'failed' };
    }
  }
}
