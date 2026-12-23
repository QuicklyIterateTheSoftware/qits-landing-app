import { isPlatformBrowser } from '@angular/common';
import {
  inject,
  Injectable,
  InjectionToken,
  makeEnvironmentProviders,
  PLATFORM_ID,
  signal,
  type EnvironmentProviders,
  type FactoryProvider,
  type Signal,
  type WritableSignal,
} from '@angular/core';
import { exit, outcomes, type ExitOutcome, type PathParams } from '@qits/angular';
import { textRefLink } from '$core/refs/text-ref-links';
import { WORK_BRIEFS } from './work-briefs.operations';

/**
 * One work item, as small as a reference's popover needs it — the row qits-projects answers
 * `GET /projects/api/projects/{project}/work/briefs` with (qits-1897).
 */
export interface QitsWorkBrief {
  readonly id: string;
  /** `<project slug>-<number>`, e.g. `qits-1897`: what a commit subject spells. */
  readonly qualifiedId: string;
  readonly archetype: string;
  readonly status: string;
  readonly title: string;
  /** The instant it last changed, ISO-8601. */
  readonly updatedAt: string;
}

/**
 * What a reference knows about its item: the brief, `'pending'` while it is being asked for, and
 * `undefined` where there is none to show — unknown to qits-projects, a read that failed, or a
 * server render, which never asks.
 */
export type QitsWorkBriefState = QitsWorkBrief | 'pending' | undefined;

/**
 * Where the briefs come from: the briefs of `ids` (qualified ids) in `project` (a slug or an id).
 * An id it does not answer for is missing; a rejection marks every id of the call missing.
 */
export type QitsWorkBriefSource = (
  project: string,
  ids: readonly string[],
) => Promise<readonly QitsWorkBrief[]>;

/** The most ids one call asks for — the door's own limit; more are split into several calls. */
export const QITS_WORK_BRIEFS_MAX_IDS = 200;

/**
 * The source `QitsWorkBriefs` reads through. Default returns no briefs; `app.config.ts` installs
 * {@link workBriefSource} via {@link provideWorkReferences}.
 */
export const QITS_WORK_BRIEF_SOURCE = new InjectionToken<QitsWorkBriefSource>(
  'QITS_WORK_BRIEF_SOURCE',
  { providedIn: 'root', factory: () => async () => [] },
);

/**
 * Replace where briefs come from.
 */
export function provideQitsWorkBriefs(source?: QitsWorkBriefSource): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: QITS_WORK_BRIEF_SOURCE, useValue: source ?? (async () => []) },
  ]);
}

const NOTHING: Signal<QitsWorkBriefState> = signal<QitsWorkBriefState>(undefined).asReadonly();

/**
 * Work briefs by qualified id, asked for in batches and kept for the life of the application.
 *
 * - **One call per project per tick.** Every `request` made in the same turn of the event loop is
 *   queued, and one microtask later each project's ids go out together, split at
 *   {@link QITS_WORK_BRIEFS_MAX_IDS}. A microtask rather than a zone hook, so it works zoneless.
 * - **Asked once.** A brief that arrived, and an id that came back missing or failed, are both
 *   answers: nothing is asked twice.
 * - **Never on the server.** A server render asks nothing and gets `undefined` for every id.
 */
@Injectable({ providedIn: 'root' })
export class QitsWorkBriefs {
  private readonly source = inject(QITS_WORK_BRIEF_SOURCE);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly known = new Map<string, WritableSignal<QitsWorkBriefState>>();
  private readonly queued = new Map<string, string[]>();
  private scheduled = false;

  request(project: string, qualifiedId: string): Signal<QitsWorkBriefState> {
    if (!this.browser || !project || !qualifiedId) return NOTHING;
    const key = keyOf(project, qualifiedId);
    let state = this.known.get(key);
    if (!state) {
      state = signal<QitsWorkBriefState>('pending');
      this.known.set(key, state);
      const ids = this.queued.get(project) ?? [];
      ids.push(qualifiedId);
      this.queued.set(project, ids);
      this.schedule();
    }
    return state.asReadonly();
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      const batches = [...this.queued];
      this.queued.clear();
      for (const [project, ids] of batches) {
        for (let i = 0; i < ids.length; i += QITS_WORK_BRIEFS_MAX_IDS) {
          this.ask(project, ids.slice(i, i + QITS_WORK_BRIEFS_MAX_IDS));
        }
      }
    });
  }

  private ask(project: string, ids: readonly string[]): void {
    const settle = (briefs: readonly QitsWorkBrief[]) => {
      const byId = new Map(briefs.map((brief) => [brief.qualifiedId, brief]));
      for (const id of ids) this.known.get(keyOf(project, id))?.set(byId.get(id));
    };
    Promise.resolve()
      .then(() => this.source(project, ids))
      .then(
        (briefs) => settle(Array.isArray(briefs) ? briefs : []),
        () => settle([]),
      );
  }
}

function keyOf(project: string, qualifiedId: string): string {
  return `${project}\u0000${qualifiedId}`;
}

/**
 * An in-app work link: an exit the application declares with `@qits/angular`'s `outcomes()`, and
 * the params its path takes.
 */
export interface QitsWorkExitLink<P extends string = string> {
  readonly exit: ExitOutcome<P>;
  readonly params: PathParams<P>;
}

/**
 * Where a work reference leads: `{ href }` or `{ exit, params }`.
 */
export type QitsWorkLink = { readonly href: string } | QitsWorkExitLink;

/** An exit link, its params checked against the exit's path: `qitsWorkExit(refs.opened, { slug, id })`. */
export function qitsWorkExit<P extends string>(
  exitOutcome: ExitOutcome<P>,
  params: PathParams<P>,
): QitsWorkExitLink<P> {
  return { exit: exitOutcome, params };
}

/** Maps an item — its project as the reference was given it, and its qualified id — to its link. */
export type QitsWorkLinkFactory = (project: string, qualifiedId: string) => QitsWorkLink;

/** `/projects/<slug>/work/detail/<qualifiedId>`: a work item's page. */
export function qitsWorkDetailPath(project: string, qualifiedId: string): string {
  return `/projects/${encodeURIComponent(project)}/work/detail/${encodeURIComponent(qualifiedId)}`;
}

/**
 * Where `<qits-work-ref>` links to. Default returns the bare work item path; `app.config.ts`
 * installs {@link workLink} via {@link provideWorkReferences}.
 */
export const QITS_WORK_LINK = new InjectionToken<QitsWorkLinkFactory>('QITS_WORK_LINK', {
  providedIn: 'root',
  factory: () => (project, qualifiedId) => ({ href: qitsWorkDetailPath(project, qualifiedId) }),
});

/**
 * The briefs of the work items commit subjects name (qits-1897), for `<qits-commit-message>`:
 * qits-projects' `listProjectWorkBriefs` (`WORK_BRIEFS`), through this app's generated client.
 */
export const workBriefSource: QitsWorkBriefSource = async (project, ids) => {
  const { data, error } = await WORK_BRIEFS.fetch({
    path: { project },
    query: { id: [...ids] },
    querySerializer: { array: { explode: false, style: 'form' } },
  });
  if (error !== undefined || !data) throw new Error('The work briefs could not be read');
  return (data.briefs ?? []).map((brief): QitsWorkBrief => ({
    id: brief.qualifiedId,
    qualifiedId: brief.qualifiedId,
    archetype: '',
    status: brief.status,
    title: brief.title,
    updatedAt: brief.updatedAt,
  }));
};

/**
 * A work reference leads to the item's page in this app: `/projects/<slug>/work/detail/<id>`, as
 * the exit `open-work-ref:opened` (qits-2042).
 */
export const workLink: FactoryProvider = {
  provide: QITS_WORK_LINK,
  useFactory: (): QitsWorkLinkFactory => {
    const refs = outcomes('open-work-ref', { opened: exit('projects/:slug/work/detail/:id') });
    return (slug, id) => qitsWorkExit(refs.opened, { slug, id });
  },
};

/**
 * The work references in commit subjects (`<qits-commit-message>`) and work text
 * (`[qitsWorkRefs]`): briefs from {@link workBriefSource}, links from {@link workLink}; and
 * the links of the other references there ({@link textRefLink}).
 */
export function provideWorkReferences(): EnvironmentProviders {
  return makeEnvironmentProviders([provideQitsWorkBriefs(workBriefSource), workLink, textRefLink]);
}
