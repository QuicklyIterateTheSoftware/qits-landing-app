import type { ExitOutcome, PathParams } from '@qits/angular';
import type { SearchEntityKind, SearchResultHit } from './search.consumes';

/**
 * Declared navigation exits for every confirmed platform logical-ID entity kind (qits-6187).
 * Matches `outcomes('open-global-search', …)` in `EntitySearch`.
 */
export interface GlobalSearchExits {
  readonly workItem: ExitOutcome<'work/detail/:id'>;
  readonly idea: ExitOutcome<'work/ideas/detail/:ideaId'>;
  readonly releaseRequest: ExitOutcome<'releases/requests/:requestId'>;
  readonly agent: ExitOutcome<'agents/:agentId'>;
  readonly desk: ExitOutcome<'desk'>;
  readonly workspace: ExitOutcome<'workspaces/:slotId'>;
  readonly repository: ExitOutcome<'projects/:slug/components/:repo'>;
  readonly project: ExitOutcome<'projects/:slug'>;
  readonly node: ExitOutcome<'nodes/:node'>;
  readonly service: ExitOutcome<'nodes/-/services/:service'>;
  readonly toggle: ExitOutcome<'toggles/:slug'>;
}

/** Where a search hit navigates: one declared exit and its route params. */
export interface SearchHitNavigation {
  readonly exit: ExitOutcome<string>;
  readonly params: PathParams<string>;
}

const WORK_ITEM_SUBTYPE_LABELS: Readonly<Record<string, string>> = {
  EPIC: 'Epic',
  TICKET: 'Ticket',
  FEATURE: 'Feature',
  TASK: 'Task',
  ISSUE: 'Issue',
};

const KIND_LABELS: Readonly<Record<SearchEntityKind, string>> = {
  WORK_ITEM: 'Work item',
  IDEA: 'Idea',
  RELEASE_REQUEST: 'Release request',
  AGENT: 'Agent',
  WORKSPACE: 'Workspace',
  REPOSITORY: 'Repository',
  PROJECT: 'Project',
  NODE: 'Node',
  SERVICE: 'Service',
  TOGGLE: 'Toggle',
};

/** Semantic badge classes per entity kind; every pair uses `@qits/ui-components` theme tokens. */
const KIND_BADGE_CLASSES: Readonly<Record<SearchEntityKind, string>> = {
  WORK_ITEM: 'border-accent-line bg-accent-soft text-accent',
  IDEA: 'border-warning-line bg-warning-soft text-warning-strong',
  RELEASE_REQUEST: 'border-success-line bg-success-soft text-success-strong',
  AGENT: 'border-accent-line bg-accent-soft text-accent',
  WORKSPACE: 'border-line-strong bg-surface-muted text-fg-soft',
  REPOSITORY: 'border-line-strong bg-surface-muted text-fg-soft',
  PROJECT: 'border-line-strong bg-surface-muted text-fg-soft',
  NODE: 'border-line-strong bg-surface-muted text-fg-soft',
  SERVICE: 'border-success-line bg-success-soft text-success-strong',
  TOGGLE: 'border-warning-line bg-warning-soft text-warning-strong',
};

/** Prominent entity kind badge label shown on a search tile. */
export function hitKindLabel(hit: Pick<SearchResultHit, 'kind' | 'subtype'>): string {
  if (hit.kind === 'WORK_ITEM' && hit.subtype) {
    return WORK_ITEM_SUBTYPE_LABELS[hit.subtype.toUpperCase()] ?? KIND_LABELS.WORK_ITEM;
  }
  return KIND_LABELS[hit.kind];
}

/** Semantic theme token classes for the entity kind badge on a search tile. */
export function hitKindBadgeClass(hit: Pick<SearchResultHit, 'kind' | 'subtype'>): string {
  if (hit.kind === 'WORK_ITEM' && hit.subtype?.toUpperCase() === 'ISSUE') {
    return 'border-danger-line bg-danger-soft text-danger-strong';
  }
  return KIND_BADGE_CLASSES[hit.kind];
}

/**
 * Brief contextual title shown below the logical ID; omitted when blank or identical to the
 * logical ID (such as a project whose title equals its slug).
 */
export function hitContextTitle(hit: Pick<SearchResultHit, 'logicalId' | 'title'>): string | null {
  const title = hit.title?.trim();
  if (!title || title.toLowerCase() === hit.logicalId.trim().toLowerCase()) return null;
  return title;
}

/** Human-readable state label (e.g. `IMPLEMENTING` → `Implementing`), or null when absent. */
export function hitStateLabel(state: string | null | undefined): string | null {
  const raw = state?.trim();
  if (!raw) return null;
  const words = raw.replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Maps a search hit to its declared `open-global-search` exit and route parameters. */
export function hitNavigation(
  hit: Pick<SearchResultHit, 'kind' | 'subtype' | 'targetId' | 'projectSlug' | 'route'>,
  exits: GlobalSearchExits,
): SearchHitNavigation | null {
  switch (hit.kind) {
    case 'WORK_ITEM':
      return { exit: exits.workItem, params: { id: hit.targetId } };
    case 'IDEA':
      return { exit: exits.idea, params: { ideaId: hit.targetId } };
    case 'RELEASE_REQUEST':
      return { exit: exits.releaseRequest, params: { requestId: hit.targetId } };
    case 'AGENT':
      if (hit.subtype?.toUpperCase() === 'DESK' || hit.route === '/desk') {
        return { exit: exits.desk, params: {} };
      }
      return { exit: exits.agent, params: { agentId: hit.targetId } };
    case 'WORKSPACE':
      return { exit: exits.workspace, params: { slotId: hit.targetId } };
    case 'REPOSITORY':
      if (!hit.projectSlug) return null;
      return { exit: exits.repository, params: { slug: hit.projectSlug, repo: hit.targetId } };
    case 'PROJECT':
      return { exit: exits.project, params: { slug: hit.targetId } };
    case 'NODE':
      return { exit: exits.node, params: { node: hit.targetId } };
    case 'SERVICE':
      return { exit: exits.service, params: { service: hit.targetId } };
    case 'TOGGLE':
      return { exit: exits.toggle, params: { slug: hit.targetId } };
  }
}
