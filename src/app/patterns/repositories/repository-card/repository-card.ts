import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField, sourceMark } from '@qits/angular';
import { APPLICATION_CONTAINERS } from '$core/deployments/deployments.operations';
import { languageRows, type LanguageLines } from '$core/loc/lines-of-code';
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
import { Tag } from '$ui/components/tag/tag';

/** A repository as the card shows it: the entry's, cut to what `PROJECT_REPOSITORIES` reads. */
type Repository = NonNullable<RepositoryEntry['repository']>;

/** What the card shows before (or without) a repository: nothing. */
const NO_REPOSITORY: Repository = {};

/** What the card shows before (or without) the page's facts: nothing known yet. */
const NO_FACTS: RepositoryFacts = {
  lines: undefined,
  stack: [],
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
 * One repository of the Components page: its name, then a 50/50 row of its backup state (left,
 * mirrored) and its archetype (right); the expandable section holds its clone URL, backup URL and
 * main branch, each selectable as a whole for copying.
 *
 * - A repository without a forge twin (no backup URL) reads "No twin".
 * - A twin never backed up reads "Never".
 * - Otherwise the last outcome: Succeeded (the success tone), Failed / Unreachable / Auth needed
 *   (the danger tone).
 *
 * A repository whose declared archetype is FRONTEND or APP (never judged by its name) links its UI
 * builder at the bottom of the body (qits-1951). A SERVICE links its contracts (provider states)
 * and its entity map there instead (qits-1994). Every card links its Docs page last there (the
 * docs sites it published, qits-2336). Each link is a declared exit of the open project (`slug`):
 * `open-repository-pages` `uiBuilder`, `contracts` and `entities` (epic qits-2000), and
 * `open-repository-docs` `repository`.
 *
 * Its name links the repository's own page (`open-repository` `page`, qits-2478).
 *
 * What the page knows of the repository beside its row (qits-3653, `facts`, `ComponentFacts`):
 *
 * - a row under the name: `Artifacts: <n>` on the left, linking its Artifacts page
 *   (`open-repository-facts` `artifacts`), and its tech stack on the right, its largest code
 *   languages as tags (`techStack`);
 * - under the backup and archetype: `Deployment` with the state of each swarm service it runs as,
 *   as the System section's services page words it, linking the service's page (`service`), and
 *   `Release` with its last release's version and release time, waits on people left out
 *   (`releaseSeconds`), linking its release requests (`releases`). No service, no release: no
 *   line; the block keeps two lines' room, so the tiles of a row keep one height;
 * - its lines of code per language, main and test apart, in the expandable section under the
 *   clone URL, backup URL and main branch (`app-language-lines`, the project card's table, with its
 *   "Other" rule).
 *
 * A fact still unknown, refused or failed is not drawn: each read hides only its own part. The
 * facts are the page's reads, joined per repository, so they carry plain marks naming their read
 * (`marks`).
 *
 * It marks what it shows (qits-2146): the card is the repository (`qitsEntity`, by `id`), its
 * name, clone URL, backup URL and main branch are fields, and the backup state and the archetype
 * are marked derived from the fields they read. The entry is typed from the consumed client
 * answer (`RepositoryEntry`, `PROJECT_REPOSITORIES`).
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
    Tag,
    QitsEntity,
    QitsExit,
    QitsField,
  ],
  host: { class: 'block' },
  template: `
    @let repository = shown();
    <ui-card-silent [qitsEntity]="repository" entityKey="id">
      <card-header class="bg-surface-muted text-center font-mono text-fg">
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
        @let known = facts() ?? noFacts;
        <div
          class="facts flex min-h-6 items-center justify-between gap-2 border-b-[0.5px] border-line-strong px-2 py-0.5 text-xs"
        >
          <span>
            @if (known.artifacts !== undefined) {
              <a
                class="artifacts font-semibold text-fg no-underline hover:underline"
                [qitsExit]="factLinks.artifacts"
                [exitParams]="params()"
                [attr.data-qits-source]="marks.artifacts"
                data-qits-derived="repository"
                >Artifacts: {{ known.artifacts }}</a
              >
            }
          </span>
          <span
            class="stack flex flex-wrap justify-end gap-1"
            [attr.aria-label]="known.stack.length ? 'Tech stack' : null"
            [attr.data-qits-source]="marks.lines"
            data-qits-derived="entries.languages"
          >
            @for (language of known.stack; track language) {
              <ui-tag [label]="language" />
            }
          </span>
        </div>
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
            class="archetype w-full [&_dt]:border-l-[0.5px] [&_dt]:border-line-strong"
            label="Archetype"
          >
            <span [fieldOf]="repository" [qitsField]="{ derived: ['archetype'] }">{{
              archetypeOf(repository)
            }}</span>
          </ui-stat>
        </div>
        <dl
          class="m-0 grid min-h-[2.75rem] grid-cols-[auto_1fr] content-center items-center gap-x-2 gap-y-0.5 border-t-[0.5px] border-line-strong px-2 py-1 text-xs"
        >
          @if (known.services.length) {
            <dt class="text-fg-soft">Deployment</dt>
            <dd
              class="deployment m-0 flex flex-wrap gap-1"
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
              }
            </dd>
          }
          @if (known.release; as release) {
            <dt class="text-fg-soft">Release</dt>
            <dd
              class="release m-0 truncate"
              [attr.data-qits-source]="marks.release"
              data-qits-derived="requests"
            >
              <a
                class="font-mono text-fg no-underline hover:underline"
                [qitsExit]="factLinks.releases"
                [exitParams]="params()"
                >{{ release.version }}</a
              >
              @if (release.seconds !== undefined) {
                <span class="text-fg-soft"> · {{ duration(release.seconds) }}</span>
              }
            </dd>
          }
        </dl>
        <div class="flex justify-end gap-3 border-t-[0.5px] border-line-strong px-2 py-1">
          @if (frontend()) {
            <a
              class="ui-builder text-xs font-semibold text-fg no-underline hover:underline"
              [qitsExit]="pages.uiBuilder"
              [exitParams]="params()"
              >UI builder →</a
            >
          }
          @if (service()) {
            <a
              class="contracts text-xs font-semibold text-fg no-underline hover:underline"
              [qitsExit]="pages.contracts"
              [exitParams]="params()"
              >Contracts →</a
            >
            <a
              class="entities text-xs font-semibold text-fg no-underline hover:underline"
              [qitsExit]="pages.entities"
              [exitParams]="params()"
              >Entities →</a
            >
          }
          <a
            class="docs text-xs font-semibold text-fg no-underline hover:underline"
            [qitsExit]="docs.repository"
            [exitParams]="params()"
            >Docs →</a
          >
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
    services: `${sourceMark(APPLICATION_CONTAINERS)} ${sourceMark(SWARM_SERVICE_STATES)}`,
    release: sourceMark(PROJECT_RELEASES),
  } as const;

  /** The facts' links: Artifacts, the swarm service's page, the release requests (qits-3653). */
  protected readonly factLinks = outcomes('open-repository-facts', {
    artifacts: exit('projects/:slug/components/:repo/artifacts'),
    service: exit('system/swarm/services/:id'),
    releases: exit('projects/:slug/components/:repo/release-requests'),
  });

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

  protected readonly pages = outcomes('open-repository-pages', {
    uiBuilder: exit('projects/:slug/components/:repo/ui-builder'),
    contracts: exit('projects/:slug/components/:repo/contracts'),
    entities: exit('projects/:slug/components/:repo/entities'),
  });

  /** The name: the repository's own page (qits-2478). */
  protected readonly opening = outcomes('open-repository', {
    page: exit('projects/:slug/components/:repo'),
  });

  /** Every card: the repository's Docs page (qits-2336). */
  protected readonly docs = outcomes('open-repository-docs', {
    repository: exit('projects/:slug/components/:repo/docs'),
  });

  /** The repository's pages' exit params. */
  protected readonly params = computed(() => ({ slug: this.slug(), repo: this.name() }));

  /** The archetype, as a word: SERVICE reads "Service". */
  protected archetypeOf(repository: Repository): string {
    const archetype = repository.archetype;
    return archetype ? archetype.charAt(0) + archetype.slice(1).toLowerCase() : '–';
  }

  /** Whether the repository declares itself a frontend, whose routes the UI builder shows. */
  protected readonly frontend = computed(() => {
    const archetype = this.entry().repository?.archetype;
    return archetype === 'FRONTEND' || archetype === 'APP';
  });

  /** Whether the repository declares itself a service, whose contracts and entities have pages. */
  protected readonly service = computed(() => this.entry().repository?.archetype === 'SERVICE');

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
