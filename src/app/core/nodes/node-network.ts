import { isPlatformBrowser } from '@angular/common';
import {
  computed,
  effect,
  inject,
  Injectable,
  Injector,
  PLATFORM_ID,
  untracked,
} from '@angular/core';
import { qitsResource } from '@qits/angular';
import { loadState } from '$core/resources/load-state';
import { ResourceFamily } from '$core/resources/resource-family';
import { nodeLinks } from './node-links';
import type { DirectEntry, NodeEntry, NodePathEntry, SuggestionEntry } from './nodes.consumes';
import { DIRECT_LIST, NODE_LIST, NODE_PATHS, SUGGESTION_LIST } from './nodes.operations';

/**
 * The private network as a page of the Nodes UI shows it (qits-5015): the nodes, their direct
 * connections, the suggestions and the reported paths. A page provides its own, so nothing is read
 * while no such page is open.
 *
 * `follow` says whose paths are read: one node's, or every joined node's. nodes-control answers paths
 * for one node at a time, so the overview makes one read for each.
 *
 * Staleness (qits-1270): the suggestions follow `NodeDirectConnectionSuggested`, the only event
 * nodes-control sends, and the nodes follow their targets' `TargetRenamed` and `TargetDeleted`. A
 * join, a path that changes and somebody else's edit send none, so those show on Refresh, and after
 * a change made here (`reload`).
 */
@Injectable()
export class NodeNetwork {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly nodes = qitsResource(NODE_LIST, () => (this.browser ? {} : undefined), {
    refreshOn: { names: ['TargetRenamed', 'TargetDeleted'] },
  });
  readonly directs = qitsResource(DIRECT_LIST, () => (this.browser ? {} : undefined));
  readonly suggestions = qitsResource(SUGGESTION_LIST, () => (this.browser ? {} : undefined), {
    refreshOn: { names: ['NodeDirectConnectionSuggested'] },
  });
  private readonly paths = new ResourceFamily(NODE_PATHS, inject(Injector));

  readonly state = computed(() => loadState(this.nodes));

  readonly all = computed((): readonly NodeEntry[] =>
    this.nodes.hasValue() ? (this.nodes.value() ?? []) : [],
  );
  /** The nodes in the network, the gateways first. */
  readonly joined = computed(() =>
    this.all()
      .filter((node) => node.joinedAt)
      .sort((a, b) => Number(b.publicAddresses.length > 0) - Number(a.publicAddresses.length > 0)),
  );
  /** The targets that are no node yet. */
  readonly waiting = computed(() => this.all().filter((node) => !node.joinedAt));

  private readonly reported = computed(() => {
    const reported = new Map<string, readonly NodePathEntry[]>();
    for (const [node, read] of this.paths.all()) {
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
    [...this.paths.all()].flatMap(([node, read]) => (read.status() === 'error' ? [node] : [])),
  );

  /** Reads the paths of the node `named` gives, or of every joined node for null. */
  follow(named: () => string | null): void {
    effect(() => {
      const node = named();
      const names = node === null ? this.joined().map(({ target }) => target) : [node];
      if (!this.browser) return;
      untracked(() => {
        for (const name of names) if (name) this.paths.read(name, { path: { node: name } });
      });
    });
  }

  /** Reads everything again: after a change made here, and on Refresh. */
  reload(): void {
    this.nodes.reload();
    this.directs.reload();
    this.suggestions.reload();
    for (const read of this.paths.all().values()) read.reload();
  }
}

const NO_DIRECTS: readonly DirectEntry[] = [];
const NO_SUGGESTIONS: readonly SuggestionEntry[] = [];
