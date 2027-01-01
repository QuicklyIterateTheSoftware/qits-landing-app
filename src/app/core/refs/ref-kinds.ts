import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import {
  exit,
  outcomes,
  qitsResource,
  type ExitOutcome,
  type PathParams,
  type QitsOperation,
} from '@qits/angular';
import type { NamedRepositories } from '$core/code/history.consumes';
import { NAMED_REPOSITORIES } from '$core/code/history.operations';
import { NODE_NAMES } from '$core/nodes/nodes.operations';
import { SelectedProject } from '$core/projects/selected-project';
import { TOGGLE_SLUGS } from '$core/toggles/toggles.operations';
import type { ReferableAgents } from '$core/workspaces/agents.consumes';
import { REFERABLE_AGENTS } from '$core/workspaces/agents.operations';
import { parseWorkspaceSlotId } from '$core/workspaces/workspace-previews';
import type { RefWord } from './ref-words';

/** Where a reference that is no work item leads: a declared exit with its params. */
export interface RefLink {
  readonly exit: ExitOutcome<string>;
  readonly params: PathParams<string>;
}

/**
 * What a word names: a work item of `project` (`<qits-work-ref>` draws it), a release request
 * (`<qits-rr-ref>` draws it), a workspace (`<app-workspace-ref>` draws it), an active agent
 * (`<app-agent-name>` draws it), or another thing with a page (`<qits-text-ref>` draws it).
 */
export type FoundRef =
  | { readonly kind: 'work-item'; readonly project: string }
  | { readonly kind: 'release-request'; readonly qualifiedId: string; readonly link: RefLink }
  | { readonly kind: 'workspace'; readonly slotId: number; readonly link: RefLink }
  | {
      readonly kind: 'agent';
      readonly agentId: string;
      readonly name: string;
      readonly link: RefLink;
    }
  | { readonly kind: 'link'; readonly link: RefLink };

/** The text a word is in: one object for all its words. */
export interface RefText {
  /** The slug of the project whose text it is. */
  readonly project: string;
  /** The whole text, for a kind that looks at what is said around the word. */
  readonly text: string;
  /** Whether the word is in a code span or block. */
  readonly code?: boolean;
}

/** One kind of id. */
interface IdKind {
  /**
   * Whether `word` may be one. Only then is the kind's list asked for, so this is as tight as the
   * ids allow: ordinary hyphenated words must not cause a read.
   */
  candidate(word: RefWord, text: RefText): boolean;
  /** What `word` names; none when it names nothing, or its list is not in. */
  find(word: RefWord, text: RefText): FoundRef | undefined;
  /** Whether it is one in code too. */
  readonly inCode?: boolean;
}

/** A repository's name ends in its role, with or without a language (`goservice`). */
const ROLE = /-[a-z]*(?:service|frontend|app|daemon|oci|cli|lib|monorepo)$/;
/** Archiving renames a repository to this and its name; its release requests keep their ids. */
const ARCHIVED = 'archived_';
const LOWER_CASE = /^[a-z][a-z0-9-]*$/;
/** `utf-8`, `java-21`: a word and a number. */
const NUMBERED = /^[a-z]+-\d+$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * The kinds of ids a text can name, and the one rule for all of them (qits-5272): a word is a
 * reference exactly when the thing it names exists, and it leads to the project that owns that
 * thing. Anything else stays text. `<qits-commit-message>` and `[qitsWorkRefs]` both ask `find`.
 *
 * A new kind is one entry in `kinds`: which words are candidates, how one is checked against what
 * exists, and where it leads (an exit of `open-text-ref`). Where two kinds fit a word, the first
 * entry that knows it wins.
 *
 * What exists comes from lists, each read at most once, in the browser only, when a text first
 * holds a candidate. Until a list is in, and when its read fails or is refused, its kind stays
 * text; a text that asked is drawn again when the list arrives, as `find` reads its signal. The
 * projects are `SelectedProject`'s list, which the shell reads anyway.
 *
 * Staleness (qits-1270): no list is read again. A thing made later is known after a reload.
 */
@Injectable({ providedIn: 'root' })
export class RefKinds {
  private readonly selected = inject(SelectedProject);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly pages = outcomes('open-text-ref', {
    releaseRequest: exit('releases/requests/:requestId'),
    idea: exit('work/ideas/detail/:ideaId'),
    desk: exit('desk'),
    repository: exit('projects/:slug/components/:repo'),
    workspace: exit('workspaces/:slotId'),
    machine: exit('nodes/:node'),
    toggle: exit('toggles/:slug'),
    agent: exit('agents/:agentId'),
  });

  private readonly projects = computed((): ReadonlySet<string> => {
    const { projects } = this.selected;
    const entries = projects.hasValue() ? (projects.value()?.entries ?? []) : [];
    return new Set(entries.flatMap((entry) => entry.project?.slug ?? []));
  });
  private readonly repositories = this.list(NAMED_REPOSITORIES, {}, repositoryIndex);
  private readonly agents = this.list(REFERABLE_AGENTS, { query: { state: 'ACTIVE' } }, agentIndex);
  private readonly machines = this.list(
    NODE_NAMES,
    {},
    (nodes) => new Set(nodes.map((node) => node.target)),
  );
  private readonly toggles = this.list(
    TOGGLE_SLUGS,
    {},
    (toggles) => new Set(toggles.map((toggle) => toggle.slug)),
  );

  private readonly toggleTexts = new WeakMap<RefText, boolean>();

  /** Every kind, the one that wins a word first. */
  private readonly kinds: readonly IdKind[] = [
    // `<short slug>-rr-<n>`, and for an older request `<repository name>-rr-<n>`.
    {
      candidate: (word) => word.kind === 'release-request' && word.place !== 'inside',
      find: ({ text: requestId }, { project }) => {
        const slug = this.repositories()?.prefixed(requestId.replace(/-rr-\d+$/, ''), project);
        return slug
          ? {
              kind: 'release-request',
              qualifiedId: requestId,
              link: { exit: this.pages.releaseRequest, params: { requestId } },
            }
          : undefined;
      },
    },
    // `<project slug>-i-<n>`, and `idea:<uuid>`, which names no project: the text's own.
    {
      candidate: (word) => word.kind === 'idea',
      find: ({ text, value }, { project }) => {
        const slug = text.startsWith('idea:')
          ? project
          : this.projectOf(text.replace(/-i-\d+$/, ''), project);
        return slug ? link(this.pages.idea, { ideaId: value }) : undefined;
      },
    },
    // `<project slug>-<n>`.
    {
      inCode: true,
      candidate: (word) => word.kind === 'work-item',
      find: ({ text }, { project }) => {
        const slug = this.projectOf(text.replace(/-\d+$/, ''), project);
        return slug ? { kind: 'work-item', project: slug } : undefined;
      },
    },
    // `ws-<n>`, a workspace that hosts an active agent: a resolved one has no page.
    {
      candidate: (word) => word.place === 'alone' && /^ws-\d+$/i.test(word.text),
      find: ({ text }) => {
        const slotId = parseWorkspaceSlotId(text);
        if (slotId === undefined) return undefined;
        const raw = String(slotId);
        return this.agents()?.workspaces.has(raw)
          ? {
              kind: 'workspace',
              slotId,
              link: { exit: this.pages.workspace, params: { slotId: raw } },
            }
          : undefined;
      },
    },
    // A repository's name, or `<project slug>/<name>`; an old name leads to the current one.
    {
      candidate: (word, { project }) =>
        word.kind === 'word' &&
        word.place !== 'inside' &&
        (ROLE.test(word.text) || this.startsWithProject(word.text, project)),
      find: ({ text, place }, { project }) => {
        const owner = typeof place === 'object' ? place.owner : undefined;
        const found = this.repositories()?.named(text, project, owner);
        return found
          ? link(this.pages.repository, { slug: found.project, repo: found.name })
          : undefined;
      },
    },
    // A machine, by its target's name. Any name is allowed there, so only what looks like one is
    // looked up: with a digit in it, or starting with `ws-` or a project's slug.
    {
      candidate: ({ kind, text: word, place }, { project }) =>
        (kind === 'word' || kind === 'work-item') &&
        place === 'alone' &&
        LOWER_CASE.test(word) &&
        !NUMBERED.test(word) &&
        !UUID.test(word) &&
        !ROLE.test(word) &&
        (/\d/.test(word) || word.startsWith('ws-') || this.startsWithProject(word, project)),
      find: ({ text: node }) =>
        this.machines()?.has(node) ? link(this.pages.machine, { node }) : undefined,
    },
    // A feature toggle's slug. It looks like any hyphenated word, so the text must speak of toggles.
    {
      candidate: ({ kind, text: word, place }, text) =>
        kind === 'word' && place === 'alone' && LOWER_CASE.test(word) && this.saysToggle(text),
      find: ({ text: slug }) =>
        this.toggles()?.has(slug) ? link(this.pages.toggle, { slug }) : undefined,
    },
    // An active ad-hoc or worker agent's name, `adhoc-<word>-<word>` or `worker-<n>`, mentioned (`@`) or not.
    {
      candidate: ({ kind, value, place }) =>
        (kind === 'mention' || ((kind === 'word' || kind === 'work-item') && place === 'alone')) &&
        /^(?:adhoc-[a-z0-9]+-[a-z0-9]+|worker-\d+)$/.test(value),
      find: ({ value }) => {
        const agentId = this.agents()?.byName.get(value);
        return agentId
          ? {
              kind: 'agent',
              agentId,
              name: value,
              link: { exit: this.pages.agent, params: { agentId } },
            }
          : undefined;
      },
    },
    // `@desk`: the platform's one Desk.
    {
      candidate: (word) => word.kind === 'mention' && word.value === 'desk',
      find: () => link(this.pages.desk, {}),
    },
  ];

  /** Whether `text` speaks of toggles: searched once a text, as each of its words asks. */
  private saysToggle(text: RefText): boolean {
    let says = this.toggleTexts.get(text);
    if (says === undefined) {
      says = /toggle/i.test(text.text);
      this.toggleTexts.set(text, says);
    }
    return says;
  }

  /** What `word` of `text` names, as far as is known now; none when it stays text. */
  find(word: RefWord, text: RefText): FoundRef | undefined {
    for (const kind of this.kinds) {
      if ((text.code && !kind.inCode) || !kind.candidate(word, text)) continue;
      const found = kind.find(word, text);
      if (found) return found;
    }
    return undefined;
  }

  /** `slug`, when it is a project's. The text's own counts before the list is in, and without it. */
  private projectOf(slug: string, own: string): string | undefined {
    return slug === own || this.projects().has(slug) ? slug : undefined;
  }

  private startsWithProject(word: string, own: string): boolean {
    return [own, ...this.projects()].some((slug) => word.startsWith(`${slug}-`));
  }

  /**
   * A list read once, on the first call of the answered function, and indexed; undefined until it
   * is in. The read starts a microtask later: a text asks while it is drawn, where no signal may
   * be set.
   */
  private list<Params, Value, Index>(
    operation: QitsOperation<Params, Value, 'read'>,
    params: Params,
    indexOf: (value: Value) => Index,
  ): () => Index | undefined {
    const wanted = signal(false);
    const read = qitsResource(operation, () => (this.browser && wanted() ? params : undefined));
    const index = computed(() => {
      const value = read.hasValue() ? read.value() : undefined;
      return value === undefined ? undefined : indexOf(value as Value);
    });
    let asked = false;
    return () => {
      if (!asked) {
        asked = true;
        queueMicrotask(() => wanted.set(true));
      }
      return index();
    };
  }
}

function link(page: ExitOutcome<string>, params: PathParams<string>): FoundRef {
  return { kind: 'link', link: { exit: page, params } };
}

interface NamedRepository {
  readonly project: string;
  /** Its name now, as its page's address has it. */
  readonly name: string;
}

/** The repositories by what texts call them: the short slug, and every name one has or had. */
function repositoryIndex(answer: NamedRepositories) {
  const byShortSlug = new Map<string, string>();
  const byName = new Map<string, NamedRepository[]>();
  for (const { name, names, shortSlug, projectSlug: project } of answer.repositories ?? []) {
    if (!project || !name) continue;
    if (shortSlug) byShortSlug.set(shortSlug, project);
    for (const known of new Set([name, ...(names ?? [])])) {
      byName.set(known, [...(byName.get(known) ?? []), { project, name }]);
    }
  }
  /**
   * The repository `name` means in a text of `own`: `owner`'s, when the text names the owner;
   * else the own project's; else the only one of that name.
   */
  const named = (name: string, own: string, owner?: string): NamedRepository | undefined => {
    const known = byName.get(name) ?? [];
    const of = (project: string) => known.find((one) => one.project === project);
    if (owner) return of(owner);
    return of(own) ?? (known.length === 1 ? known[0] : undefined);
  };
  return {
    named,
    /** The project of the release requests that start with `prefix`, an archived repository's too. */
    prefixed: (prefix: string, own: string): string | undefined =>
      byShortSlug.get(prefix) ?? (named(prefix, own) ?? named(ARCHIVED + prefix, own))?.project,
  };
}

/** The active agents: each one's workspace, and every named agent by name. */
function agentIndex(answer: ReferableAgents) {
  const workspaces = new Set<string>();
  const byName = new Map<string, string>();
  for (const { agentId, name, workspaceRowId } of answer.agents ?? []) {
    if (workspaceRowId != null) workspaces.add(`${workspaceRowId}`);
    if (name && agentId) byName.set(name, agentId);
  }
  return { workspaces, byName };
}
