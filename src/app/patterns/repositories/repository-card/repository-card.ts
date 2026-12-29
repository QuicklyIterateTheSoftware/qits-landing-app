import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField, sourceMark } from '@qits/angular';
import { APPLICATION_CONTAINERS } from '$core/deployments/deployments.operations';
import {
  languageRows,
  unreadableRepository,
  type LanguageLines,
  type LineTotals,
} from '$core/loc/lines-of-code';
import { LOC_LIST } from '$core/loc/loc.operations';
import { ARTIFACT_PUBLISHERS, LIBRARY_ADOPTION } from '$core/maintenance/maintenance.operations';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { ticking } from '$core/time/clock';
import { formatSeconds } from '$core/time/duration';
import { isLiveTicking, liveReleaseSeconds } from '$core/release/last-release';
import { PROJECT_RELEASES } from '$core/release/project-releases.operations';
import { PROJECT_PARITY } from '$core/release/parity.operations';
import type { RepositoryFacts } from '$core/repositories/component-facts';
import type { RepositoryEntry } from '$core/repositories/repository-records.consumes';
import { SWARM_SERVICE_STATES } from '$core/system/swarm.operations';
import { LanguageLinesTable } from '$patterns/loc/language-lines/language-lines';
import { CardBody, CardExpandable, CardFooter, CardHeader } from '$ui/components/card/base-card';
import { CardSilent } from '$ui/components/card/card-silent';
import { Chip } from '$ui/components/chip/chip';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { Stat } from '$ui/components/stat/stat';

/** A repository as the card shows it: the entry's, cut to what `PROJECT_REPOSITORIES` reads. */
type Repository = Partial<NonNullable<RepositoryEntry['repository']>>;

/** What the card shows before (or without) a repository: nothing. */
const NO_REPOSITORY: Repository = {};

/** What the card shows before (or without) the page's facts: nothing known yet. */
const NO_FACTS: RepositoryFacts = {
  lines: undefined,
  artifacts: undefined,
  services: [],
  release: undefined,
  adoption: undefined,
};

/** A tone of the tile's texts: on its way or done, waiting, stuck, or other. */
type Tone = 'ok' | 'waiting' | 'failed' | 'neutral';

/** The text colour of each tone, written out in full so Tailwind finds them. */
const TONE_TEXT: Readonly<Record<Tone, string>> = {
  ok: 'text-success',
  waiting: 'text-warning-strong',
  failed: 'text-danger',
  neutral: 'text-fg-soft',
};

/** How a repository's backup reads in its tile's corner, its colour, and its tooltip. */
interface Backup {
  readonly label: string;
  readonly tone: Tone;
  readonly title: string;
}

/**
 * One repository of the Components page (qits-3653): its name, with a badge set into each corner of
 * the tile, then a 50/50 row: its release request (left, mirrored) and its deployment, or for a
 * library its adoption (right).
 *
 * - Top left: its backup (`backupOf`): "Backup 3h ago" when one last succeeded, "Backup 3 unsynced"
 *   when the last one failed and qits-githost counted the commits of main its twin misses, else
 *   the failure ("Backup unreachable"); "No twin" without a backup URL, "Backup never" before the
 *   first one. Coloured by outcome; the tooltip says when.
 * - Top right: its CI pipeline, the release archetype its `release.yml` names (`app`,
 *   `java-service`, …), linking its CI runs (`open-repository-facts` `ci`).
 * - Bottom left: `<n> unmatched`, its unmatched CLI/landing feature parity entries (qits-3721,
 *   only when n > 0; ignored entries do not count), opening its Feature parity page (`parity`).
 *   Bottom right: `loc: <n>k, test: <n>k`, its main and test lines of code in one badge. Always in
 *   thousands, rounded (`thousands`), so 400 lines read `0k` and 1.2 million `1200k`. When the git
 *   host cannot read the repository it is `loc: unreadable` instead (qits-4766), and the table in the
 *   expandable section says so too, with the last count if there is one. The corner badges
 *   sit in the card's footer, below the expandable section, so they stay at the tile's bottom edge
 *   when it opens.
 *
 * A badge sits in the very corner: square where it meets the tile's edges, whose clip rounds the
 * outer corner, and rounded on the one inner corner (the Stat tab's shape).
 *
 * The release (`lastRelease`, the new release model): its open request, by version, or by its short
 * id (`rr-4`) while it has none; else its last released one, by version, with its release time
 * below (its latest attempt, queue waits and waits on people left out: qits-3996). Coloured by
 * the request's state (`requestTone`), linking its release requests (`releases`). Until its read
 * answers it shows loading (`ui-spinner`), and "No release" only once the read answered without
 * one (qits-4011); a refused or failed read is a dash, as for every other fact. The
 * deployment: the state of each swarm service it runs as, as the System section's services page
 * words it, linking the service's page (`service`); "–" when it runs as none. A library
 * (`library`) counts instead how many of the downstream repositories consuming its newest release
 * adopted it (`Adopted 1/2`, in the success colour once all did), linking that release's adoption
 * page (`adoption`).
 *
 * The expandable section holds its clone URL, backup URL and main branch, each selectable as a
 * whole for copying, `Artifacts <n> →`, how many artifacts it publishes, linking its Artifacts page
 * (`artifacts`), and its lines of code per language, main and test apart (`app-language-lines`,
 * the project card's table, with its "Other" rule). Its pages (contracts, entities, UI builder,
 * docs) are linked from the repository's own page, which its name opens (`open-repository` `page`,
 * qits-2478).
 *
 * What the page knows of the repository beside its row comes as `facts` (`ComponentFacts`). A fact
 * still unknown, refused or failed is not drawn: each read hides only its own part. The facts are
 * the page's reads, joined per repository, so they carry plain marks naming their read (`marks`).
 *
 * It marks what it shows (qits-2146): the card is the repository (`qitsEntity`, by `id`), its name,
 * clone URL, backup URL and main branch are fields, and the backup corner is marked derived from
 * the fields it reads. The entry is typed from the consumed client answer (`RepositoryEntry`,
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
    CardFooter,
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
        @let backup = backupOf(repository);
        <span
          class="backup corner absolute top-0 left-0 rounded-br-lg"
          [class]="toneText[backup.tone]"
          [title]="backup.title"
          [fieldOf]="repository"
          [qitsField]="{
            derived: [
              'backupUrl',
              'lastBackup.outcome',
              'lastBackup.at',
              'lastBackup.succeededAt',
              'lastBackup.unsyncedCommits',
            ],
          }"
          >{{ backup.label }}</span
        >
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
        <!-- The stats' background also under the shorter one, when the release takes two lines. -->
        <div class="grid grid-cols-2 bg-surface-muted">
          <ui-stat class="release w-full" label="Release" mirrored>
            @let releaseRead = releaseState();
            <ui-spinner
              [state]="releaseRead === 'loading' ? 'loading' : 'loaded'"
              label="Loading the release"
            >
              <span
                class="flex min-h-6 min-w-0 flex-col leading-tight"
                [attr.data-qits-source]="marks.release"
                data-qits-derived="requests"
              >
                @if (releaseRead === 'loading') {
                  <!-- Nothing under the spinner: a dash would read as no release. -->
                } @else if (releaseRead === 'none') {
                  <span class="no-release text-xs font-normal text-fg-soft">No release</span>
                } @else if (release(); as release) {
                  <a
                    class="truncate font-mono text-xs no-underline hover:underline"
                    [class]="toneText[release.tone]"
                    [qitsExit]="factLinks.releases"
                    [exitParams]="params()"
                    >{{ release.label }}</a
                  >
                  @let elapsed = elapsedSeconds();
                  @if (elapsed !== undefined || release.p95Seconds !== undefined) {
                    <span
                      class="flex flex-wrap items-baseline gap-x-1 text-xs leading-tight font-normal"
                    >
                      @if (elapsed !== undefined) {
                        <span class="release-time text-fg-soft" [title]="releaseTimeTitle()">{{
                          duration(elapsed)
                        }}</span>
                      }
                      @if (release.p95Seconds !== undefined) {
                        <span
                          class="release-p95 text-fg-muted"
                          title="Historical p95 release duration"
                          >{{ elapsed !== undefined ? '· ' : '' }}p95
                          {{ duration(release.p95Seconds) }}</span
                        >
                      }
                    </span>
                  }
                } @else {
                  <span class="text-fg-soft">–</span>
                }
              </span>
            </ui-spinner>
          </ui-stat>
          @if (library()) {
            <ui-stat
              class="adoption w-full [&_dt]:border-l-[0.5px] [&_dt]:border-line-strong"
              label="Adopted"
            >
              <span
                class="block text-right"
                [attr.data-qits-source]="marks.adoption"
                data-qits-derived="repositories.adopted repositories.adopters"
              >
                @if (known.adoption; as adoption) {
                  <a
                    class="font-mono text-xs no-underline hover:underline"
                    [class]="adoption.adopted === adoption.adopters ? 'text-success' : 'text-fg'"
                    [title]="'Of the repositories consuming ' + adoption.version"
                    [qitsExit]="factLinks.adoption"
                    [exitParams]="{
                      slug: slug(),
                      repo: repository.name ?? '',
                      version: adoption.version,
                    }"
                    >{{ adoption.adopted }}/{{ adoption.adopters }}</a
                  >
                } @else {
                  <span class="text-fg-soft">–</span>
                }
              </span>
            </ui-stat>
          } @else {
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
                  @if (service.id; as id) {
                    <a
                      class="no-underline"
                      [title]="service.name"
                      [qitsExit]="factLinks.nodesService"
                      [exitParams]="{ service: id }"
                      ><ui-chip [label]="service.state.label" [tone]="service.state.tone"
                    /></a>
                  } @else {
                    <a
                      class="no-underline"
                      [title]="service.name"
                      [qitsExit]="factLinks.service"
                      [exitParams]="{ id: service.name }"
                      ><ui-chip [label]="service.state.label" [tone]="service.state.tone"
                    /></a>
                  }
                } @empty {
                  <span class="text-fg-soft">–</span>
                }
              </span>
            </ui-stat>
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
        @if (known.artifacts !== undefined) {
          <p class="m-0 px-3 pt-2 text-[0.8125rem]">
            <a
              class="artifacts font-semibold text-accent no-underline hover:underline"
              [qitsExit]="factLinks.artifacts"
              [exitParams]="params()"
              [attr.data-qits-source]="marks.artifacts"
              data-qits-derived="repository"
              >Artifacts {{ known.artifacts }} →</a
            >
          </p>
        }
        <ui-spinner class="mt-2" [state]="linesState()">
          <app-language-lines
            [rows]="languageRows()"
            [loaded]="linesState() === 'loaded'"
            [unreadable]="unreadable()"
          />
        </ui-spinner>
      </card-expandable>
      <card-footer
        class="relative h-5 border-t-[0.5px] border-line-strong"
        [attr.data-qits-source]="marks.lines"
        data-qits-derived="entries.languages"
      >
        @if (unmatched(); as count) {
          <a
            class="unmatched corner absolute bottom-0 left-0 rounded-tr-lg text-warning-strong"
            title="Operations this app makes that the other app does not (ignored ones not counted)"
            [qitsExit]="factLinks.parity"
            [exitParams]="params()"
            [attr.data-qits-source]="marks.parity"
            data-qits-derived="repositories.unmatched"
            >{{ count }} unmatched</a
          >
        }
        @if (unreadable(); as message) {
          <span
            class="loc corner absolute right-0 bottom-0 rounded-tl-lg text-danger"
            [title]="message"
            data-qits-derived="entries.status"
            >loc: unreadable</span
          >
        } @else if (lines) {
          <span class="loc corner absolute right-0 bottom-0 rounded-tl-lg text-fg"
            >loc: {{ thousands(lines.main) }}, test: {{ thousands(lines.test) }}</span
          >
        }
      </card-footer>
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
    services: `${sourceMark(APPLICATION_CONTAINERS)} ${sourceMark(SWARM_SERVICE_STATES)}`,
    release: sourceMark(PROJECT_RELEASES),
    adoption: sourceMark(LIBRARY_ADOPTION),
    parity: sourceMark(PROJECT_PARITY),
  } as const;

  /** The facts' links: Artifacts, the swarm service's page, the release requests. */
  protected readonly factLinks = outcomes('open-repository-facts', {
    artifacts: exit('projects/:slug/components/:repo/artifacts'),
    service: exit('system/swarm/services/:id'),
    nodesService: exit('nodes/-/services/:service'),
    releases: exit('projects/:slug/components/:repo/release-requests'),
    adoption: exit('projects/:slug/components/:repo/adoption/:version'),
    parity: exit('projects/:slug/components/:repo/parity'),
  });

  /** Its unmatched parity entries (qits-3721), when there are any; undefined otherwise. */
  protected readonly unmatched = computed(() => this.facts()?.unmatched || undefined);

  /** The lines, once read; undefined while unread or failed. */
  protected readonly totals = computed((): LineTotals | undefined => {
    const lines = this.facts()?.lines;
    return lines && lines !== 'error' ? lines : undefined;
  });

  /** What the lines say when the git host cannot read the repository. */
  protected readonly unreadable = computed((): string | undefined => {
    const lines = this.totals();
    return lines && unreadableRepository(lines);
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

  /** The release shown, once known; undefined while loading, without one, or unknown. */
  protected readonly release = computed(() => {
    const release = this.facts()?.release;
    return typeof release === 'object' ? release : undefined;
  });

  /** Where the release stands: loading, known to be none, or anything else (shown or a dash). */
  protected readonly releaseState = computed(() => {
    const release = this.facts()?.release;
    return release === 'loading' || release === 'none' ? release : 'other';
  });

  /** Ticks once a second while this card's release is actively running (qits-4160). */
  private readonly now = ticking(() => isLiveTicking(this.release()?.activeStartedAtMs));

  /** Current release duration in seconds: finalized, paused elapsed, or live-ticking elapsed. */
  protected readonly elapsedSeconds = computed((): number | undefined => {
    const release = this.release();
    return release ? liveReleaseSeconds(release, this.now()) : undefined;
  });

  /** Tooltip for the release time: live, paused in queue/approval, or finalized. */
  protected readonly releaseTimeTitle = computed((): string => {
    const release = this.release();
    if (!release) return '';
    if (release.activeStartedAtMs !== undefined) {
      return 'Live active release duration (excluding queue and approval waits)';
    }
    if (release.paused) {
      return 'Elapsed active release duration so far (paused in queue or waiting on approval)';
    }
    return 'Release duration of the latest attempt (excluding queue and approval waits)';
  });

  /** A release time as a duration (`30m 0s`), as the shadow panel words one. */
  protected duration(seconds: number): string {
    return formatSeconds(seconds);
  }

  /** A library, whose tile counts its adoption instead of a deployment. */
  protected readonly library = computed(() => this.shown().archetype === 'LIBRARY');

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

  /** The text colour of each tone. */
  protected readonly toneText = TONE_TEXT;

  /**
   * How the repository's backup reads: when a backup last succeeded ("Backup 3h ago"); after a
   * failure, how many commits of main its twin misses ("Backup 3 unsynced"), or the failure when
   * nothing counted them ("Backup unreachable"); "No twin" without a backup URL; "Backup never" before
   * the first one.
   */
  protected backupOf(repository: Repository): Backup {
    if (!repository.backupUrl) {
      return { label: 'No twin', tone: 'neutral', title: 'No backup twin' };
    }
    const last = repository.lastBackup;
    if (!last?.outcome) return { label: 'Backup never', tone: 'neutral', title: 'Never backed up' };
    const succeeded = last.succeededAt ?? (last.outcome === 'SUCCEEDED' ? last.at : undefined);
    const since = succeeded ? `last succeeded ${formatInstant(succeeded)}` : 'never succeeded';
    if (last.outcome === 'SUCCEEDED') {
      return {
        label: `Backup ${formatRelativeTime(succeeded)}`,
        tone: 'ok',
        title: `Backup ${since}`,
      };
    }
    const failure = FAILURES[last.outcome] ?? 'failed';
    const unsynced = last.unsyncedCommits;
    return {
      label: unsynced ? `Backup ${unsynced} unsynced` : `Backup ${failure}`,
      tone: 'failed',
      title: `Last backup ${failure} ${formatInstant(last.at)}; ${since}`,
    };
  }
}

/** A failed backup's outcome, as its tile words it. */
const FAILURES: Readonly<Record<string, string>> = {
  FAILED: 'failed',
  UNREACHABLE: 'unreachable',
  AUTH_REQUIRED: 'needs auth',
};
