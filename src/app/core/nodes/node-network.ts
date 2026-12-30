import { isPlatformBrowser } from '@angular/common';
import {
  computed,
  effect,
  inject,
  Injectable,
  Injector,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import { qitsResource } from '@qits/angular';
import { followChanged, readSettled } from '$core/events/live-changes';
import { loadState } from '$core/resources/load-state';
import { ResourceFamily } from '$core/resources/resource-family';
import { nodeLinks } from './node-links';
import type { DirectEntry, NodeEntry, NodePathEntry, SuggestionEntry } from './nodes.consumes';
import { followNodes, nodesRefresh } from './nodes-live';
import { DIRECT_LIST, NODE_LIST, NODE_PATHS, SUGGESTION_LIST } from './nodes.operations';

/**
 * The private network as a page of the Nodes UI shows it (qits-5015): the nodes, their direct
 * connections, the suggestions and the reported paths. A page provides its own, so nothing is read
 * while no such page is open.
 *
 * `follow` says whose paths are read: one node's, or every joined node's. nodes-control answers paths
 * for one node at a time, so the overview makes one read for each.
 *
 * Staleness (qits-1270): nodes-control's live stream (`followNodes`), and `NODES_EVENTS` without it →
 * all of it, read again: the nodes, the direct connections, the suggestions and every node's paths.
 * One node's change can show at others, as a removed one is missing in their paths, so nothing is
 * narrowed by the nodes that are named. The page's Refresh and a change made here read the same
 * (`reload`).
 */
@Injectable()
export class NodeNetwork {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly live = followNodes();
  private readonly refreshOn = nodesRefresh(this.live);

  readonly nodes = qitsResource(
    readSettled(NODE_LIST, this.live),
    () => (this.browser ? {} : undefined),
    {
      refreshOn: this.refreshOn,
    },
  );
  readonly directs = qitsResource(
    readSettled(DIRECT_LIST, this.live),
    () => (this.browser ? {} : undefined),
    {
      refreshOn: this.refreshOn,
    },
  );
  readonly suggestions = qitsResource(
    readSettled(SUGGESTION_LIST, this.live),
    () => (this.browser ? {} : undefined),
    {
      refreshOn: this.refreshOn,
    },
  );
  private readonly paths = new ResourceFamily(
    readSettled(NODE_PATHS, this.live),
    inject(Injector),
    this.refreshOn,
  );

  readonly state = computed(() => loadState(this.nodes));

  readonly all = computed((): readonly NodeEntry[] =>
    this.nodes.hasValue() ? (this.nodes.value() ?? []) : [],
  );
  /** The nodes in the network, the gateways first. */
  readonly joined = computed(() =>
    this.all()
      .filter((node) => node.kind !== 'public-endpoint' && node.joinedAt)
      .sort((a, b) => Number(b.publicAddresses.length > 0) - Number(a.publicAddresses.length > 0)),
  );
  /** The ordinary targets that are no node yet. */
  readonly waiting = computed(() =>
    this.all().filter((node) => node.kind !== 'public-endpoint' && !node.joinedAt),
  );
  /** Standalone public-ingress hosts without WireGuard, Docker or node agent (qits-5995). */
  readonly publicEndpoints = computed(() =>
    this.all().filter((node) => node.kind === 'public-endpoint'),
  );

  /** The nodes whose paths the page shows; one that was removed is none of them any more. */
  private readonly followed = signal<readonly string[]>([]);

  private readonly reads = computed(() =>
    this.followed().flatMap((node) => {
      const read = this.paths.get(node);
      return read ? [[node, read] as const] : [];
    }),
  );

  private readonly reported = computed(() => {
    const reported = new Map<string, readonly NodePathEntry[]>();
    for (const [node, read] of this.reads()) {
      if (read.hasValue()) reported.set(node, read.value() ?? []);
    }
    return reported;
  });

  /** Every pair, with the way it is connected. */
  readonly links = computed(() =>
    nodeLinks(
      this.reported(),
      (this.directs.hasValue() ? this.directs.value() : undefined) ?? NO_DIRECTS,
      (this.suggestions.hasValue() ? this.suggestions.value() : undefined) ?? NO_SUGGESTIONS,
    ),
  );

  /** What the lines are made of, for a spinner: the direct connections and the suggestions. */
  readonly linksState = computed(() => {
    const states = [loadState(this.directs), loadState(this.suggestions)];
    if (states.includes('error')) return 'error';
    return states.includes('loading') ? 'loading' : 'loaded';
  });

  /** The nodes whose paths could not be read, by name. */
  readonly unread = computed(() =>
    this.reads().flatMap(([node, read]) => (read.status() === 'error' ? [node] : [])),
  );

  constructor() {
    followChanged(this.live, this.nodes);
    followChanged(this.live, this.directs);
    followChanged(this.live, this.suggestions);
    // As one: while one of them is read, all are read once more after it.
    followChanged(this.live, {
      isLoading: () => this.reads().some(([, read]) => read.isLoading()),
      reload: () => this.reads().filter(([, read]) => !read.reload()).length === 0,
    });
  }

  /** Reads the paths of the node `named` gives, or of every joined node for null. */
  follow(named: () => string | null): void {
    effect(() => {
      const node = named();
      const names = node === null ? this.joined().map(({ target }) => target) : [node];
      if (!this.browser) return;
      untracked(() => {
        const shown = names.filter(Boolean);
        for (const name of shown) this.paths.read(name, { path: { node: name } });
        this.followed.set(shown);
      });
    });
  }

  /** Reads everything again: after a change made here, and on Refresh. */
  reload(): void {
    this.nodes.reload();
    this.directs.reload();
    this.suggestions.reload();
    for (const [, read] of untracked(this.reads)) read.reload();
  }
}

const NO_DIRECTS: readonly DirectEntry[] = [];
const NO_SUGGESTIONS: readonly SuggestionEntry[] = [];
