import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  PLATFORM_ID,
} from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
  type QitsDomainEvent,
} from '@qits/angular';
import {
  LinesOfCode,
  projectLineRows,
  unreadableRepositories,
  type LanguageLines,
} from '$core/loc/lines-of-code';
import type { Project } from '$core/projects/selected-project';
import { PROJECT_CARD_REPOSITORIES } from '$core/repositories/repository-records.operations';
import { movesWrapper } from '$core/repositories/wrapper-commits';
import { loadState } from '$core/resources/load-state';
import { countsAsWork } from '$core/work/work.consumes';
import { PROJECT_CARD_WORK } from '$core/work/work.operations';
import { REFINED_WORK } from '$core/work/work-queries';
import { LanguageLinesTable } from '$patterns/loc/language-lines/language-lines';
import { CardBody, CardExpandable, CardHeader } from '$ui/components/card/base-card';
import { CardSilent } from '$ui/components/card/card-silent';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { Stat } from '$ui/components/stat/stat';
import { rereadAfterFollowLag } from '$core/events/reread-after-follow-lag';
import { refOf } from '$core/repositories/repository-ref';

/**
 * One project in the picker: its name, and facts about it read from its repositories. It holds three
 * links (qits-4747), the declared exits of `open-project-card`: the header opens the project, the
 * Work tile its Work page and the Components tile its Components page.
 *
 * - Two `ui-stat` tiles side by side: "Work", the project's work entities that count as work
 *   (`countsAsWork` in `core/work/work.consumes.ts`, REFINED for now), and "Components".
 * - Every live repository counts as one component; an archived one does not. The list answer
 *   carries the project's wrapper in a field of its own, so it is not counted.
 * - Its lines of code per language, summed over its live repositories, main and test lines apart,
 *   largest first: the first `LANGUAGES_SHOWN` by name, and the rest summed as "Other"; then the
 *   archived repositories' lines as one "Archived" row (`projectLineRows`; `LinesOfCode`, one
 *   request for all cards), drawn by `app-language-lines`. No grand total: the rows say it.
 * - A repository qits-githost counts only at an older commit (`STALE`) shows that count; one never
 *   counted is left out. The table shows its loading spinner only while nothing at all is counted.
 * - When the git host cannot read some of the repositories (`UNREADABLE`, qits-4766), the table says
 *   how many, and that the sums are not complete (`unreadableRepositories`).
 *
 * It reads through `qitsResource` (qits-2146): the project's repositories (`PROJECT_CARD_REPOSITORIES`)
 * and its REFINED work (`PROJECT_CARD_WORK` with `status=REFINED`), in the browser only (the server render has no
 * session to send); the lines of code are `LinesOfCode`'s, shared by every card. It marks what it
 * shows (qits-2141): the card is the project, its title the project's name, each tile the read it
 * counts, the language rows derived from the repositories' ids (their lines are qits-githost's
 * `listLoc`, which the table names as its source).
 *
 * Staleness (qits-1270): "Components" → the repositories' `refreshOn` (a commit to the project's
 * wrapper on its main branch reads them again, `movesWrapper`).
 * The lines of code are read once (`LinesOfCode`): qits-githost emits no event when it has counted
 * a commit, so none can say they moved. "Work" is read once, as `WorkStore` read a card's.
 */
@Component({
  selector: 'app-project-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    CardSilent,
    CardHeader,
    CardBody,
    CardExpandable,
    LanguageLinesTable,
    Spinner,
    Stat,
  ],
  host: { class: 'block' },
  template: `
    <!-- Each link fills its own part of the card, so none lies over another's. -->
    <div [qitsEntity]="project()" entityKey="id">
      <ui-card-silent>
        <card-header class="bg-surface-muted text-center text-[1.35rem] text-fg">
          <!-- The negative margin and the padding fill the header's own padding. -->
          <a
            class="card-link -mx-6 -my-3 block rounded-t-xl px-6 py-3 text-inherit no-underline -outline-offset-1 outline-line-strong hover:outline-1 focus-visible:outline-2"
            [qitsExit]="opening.project"
            [exitParams]="{ slug: project().slug ?? '' }"
            [fieldOf]="project()"
            qitsField="name"
            >{{ project().name }}</a
          >
        </card-header>
        <card-body flush>
          <div class="w-full">
            <div class="grid grid-cols-2">
              <a
                class="work-link block text-inherit no-underline -outline-offset-1 outline-line-strong hover:outline-1 focus-visible:outline-2"
                [qitsExit]="opening.work"
                [exitParams]="{ slug: project().slug ?? '' }"
              >
                <ui-spinner [state]="workState()" [qitsEntityList]="work">
                  <ui-stat
                    class="work w-full"
                    label="Work"
                    mirrored
                    [fieldOf]="workShown()"
                    [qitsField]="{ derived: ['entities'] }"
                  >
                    {{ workCount() ?? '–' }}
                  </ui-stat>
                </ui-spinner>
              </a>
              <a
                class="components-link block text-inherit no-underline -outline-offset-1 outline-line-strong hover:outline-1 focus-visible:outline-2"
                [qitsExit]="opening.components"
                [exitParams]="{ slug: project().slug ?? '' }"
              >
                <ui-spinner [state]="componentsState()" [qitsEntityList]="repositories">
                  <ui-stat
                    class="components w-full [&_dt]:border-l-[0.5px] [&_dt]:border-line-strong"
                    label="Components"
                    [fieldOf]="repositoriesShown()"
                    [qitsField]="{ derived: ['entries'] }"
                  >
                    {{ componentCount() ?? '–' }}
                  </ui-stat>
                </ui-spinner>
              </a>
            </div>
          </div>
        </card-body>
        <card-expandable (opened)="loadLines()">
          <ui-spinner
            [state]="linesState()"
            [qitsEntityList]="repositories"
            [fieldOf]="repositoriesShown()"
            [qitsField]="{ derived: ['entries'] }"
          >
            <app-language-lines
              [rows]="languageRows()"
              [loaded]="linesState() === 'loaded'"
              [unreadable]="unreadable()"
            />
          </ui-spinner>
        </card-expandable>
      </ui-card-silent>
    </div>
  `,
})
export class ProjectCard {
  readonly project = input.required<Project>();

  /** What the card opens (`open-project-card`, epic qits-2000): the project, its Work, its Components. */
  protected readonly opening = outcomes('open-project-card', {
    project: exit('projects/:slug'),
    work: exit('projects/:slug/work'),
    components: exit('projects/:slug/components'),
  });

  private readonly loc = inject(LinesOfCode);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The project's id, in the browser only: the work's read waits for it. */
  private readonly projectId = computed(() => (this.browser ? this.project().id : undefined));

  /** The project's slug, in the browser only: the repositories' read asks by it (qits-4946). */
  private readonly projectSlug = computed(() => (this.browser ? this.project().slug : undefined));

  /** The project's repositories, read again after a commit to its wrapper's main branch. */
  protected readonly repositories = qitsResource(
    PROJECT_CARD_REPOSITORIES,
    () => {
      const project = this.projectSlug();
      return project ? { path: { project } } : undefined;
    },
    { refreshOn: { names: ['SCMPublishCommit'], when: (event) => this.commitsToWrapper(event) } },
  );

  /** Staleness: repositories once more after the githost's follow lag (qits-3387). */
  private readonly repositoriesFollowLag = rereadAfterFollowLag(this.repositories, {
    names: ['SCMPublishCommit'],
    when: (event) => this.commitsToWrapper(event),
  });

  /**
   * The project's REFINED work, read once: the items the card counts (`countsAsWork`), and no
   * other (`REFINED_WORK`, qits-5108; the whole planning tree before, once per card).
   */
  protected readonly work = qitsResource(PROJECT_CARD_WORK, () => {
    const project = this.projectId();
    return project ? { path: { project }, query: REFINED_WORK } : undefined;
  });

  /** The repositories read; an empty one until it answered. */
  protected readonly repositoriesShown = computed(
    () => (this.repositories.hasValue() ? this.repositories.value() : undefined) ?? NO_ANSWER,
  );

  /** The planning tree read; an empty one until it answered. */
  protected readonly workShown = computed(
    () => (this.work.hasValue() ? this.work.value() : undefined) ?? NO_ANSWER,
  );

  protected readonly workState = computed((): LoadState => loadState(this.work));

  /** How many of the project's work entities count as work (`countsAsWork`), once loaded. */
  protected readonly workCount = computed(() =>
    this.work.hasValue()
      ? (this.work.value()?.entities ?? []).filter(countsAsWork).length
      : undefined,
  );

  /** Loading until the repositories answer (or fail). */
  protected readonly componentsState = computed((): LoadState => loadState(this.repositories));

  /** The project's repositories, live and archived apart; undefined until read. */
  private readonly repositoriesByKind = computed(() => {
    if (!this.repositories.hasValue()) return undefined;
    const rows = (this.repositories.value()?.entries ?? []).flatMap(
      (entry) => entry.repository ?? [],
    );
    return {
      live: rows.filter((row) => !row.archived),
      archived: rows.filter((row) => row.archived),
    };
  });

  /** How many live repositories the project has. */
  protected readonly componentCount = computed(() => this.repositoriesByKind()?.live.length);

  /**
   * The project's lines of code, its live and its archived repositories apart; 'error' when
   * qits-githost failed, undefined until known.
   */
  protected readonly lines = computed(() => {
    if (this.loc.status() === 'error') return 'error' as const;
    const rows = this.repositoriesByKind();
    if (!rows) return undefined;
    const live = this.loc.totals(rows.live.flatMap((row) => refOf(row) ?? []));
    const archived = this.loc.totals(rows.archived.flatMap((row) => refOf(row) ?? []));
    return live && archived ? { live, archived } : undefined;
  });

  /** What the lines say when the git host cannot read some of the repositories. */
  protected readonly unreadable = computed((): string | undefined => {
    const lines = this.lines();
    return lines && lines !== 'error'
      ? unreadableRepositories(lines.live, lines.archived)
      : undefined;
  });

  /** Loading until something is counted or unreadable; an error when qits-githost failed. */
  protected readonly linesState = computed((): LoadState => {
    const lines = this.lines();
    if (lines === 'error') return 'error';
    if (!lines) return 'loading';
    if (this.unreadable()) return 'loaded';
    const { live, archived } = lines;
    const uncounted = live.uncounted || archived.uncounted;
    if (uncounted && !live.languages.length && !archived.languages.length) return 'loading';
    return 'loaded';
  });

  /** The lines per language (`projectLineRows`): live languages, then one "Archived" row. */
  protected readonly languageRows = computed((): readonly LanguageLines[] => {
    const lines = this.lines();
    return !lines || lines === 'error' ? [] : projectLineRows(lines.live, lines.archived);
  });

  /** The lines are loaded on first opening only (one request for every card, then shared). */
  protected loadLines(): void {
    this.loc.load();
  }

  /** Whether a commit is to the wrapper's main branch, as the repositories read names them. */
  private commitsToWrapper(event: QitsDomainEvent): boolean {
    return movesWrapper(
      event,
      this.repositories.hasValue() ? this.repositories.value() : undefined,
    );
  }
}

/** What a tile's mark reads before its read answered: nothing. */
const NO_ANSWER: { readonly entries?: readonly unknown[] } = {};
