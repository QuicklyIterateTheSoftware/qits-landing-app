import { exit, outcomes } from '@qits/angular';
import type { UiEntry } from '$ui/components/breadcrumbs/breadcrumbs';

/** A UI's key in {@link platformUis}. */
export type UiKey = 'qits' | 'nodes' | 'public';

/**
 * The UIs the heading's menu offers (qits-5015), in its order: the one list of them. An entry is a
 * route of this app, or (`kind: 'external'`, none yet) an application of its own at another address,
 * opened through an `external(...)` outcome of `switch-ui`. The first is home, and the UI of every
 * page no other entry's `path` holds.
 *
 * Runs in an injection context (a field initializer), as `outcomes()` needs.
 */
export function platformUis(): readonly (UiEntry & { readonly key: UiKey })[] {
  const open = outcomes('switch-ui', {
    qits: exit(''),
    nodes: exit('nodes'),
    public: exit('public'),
  });
  return [
    { kind: 'route', key: 'qits', label: 'Qits', exit: open.qits },
    { kind: 'route', key: 'nodes', label: 'Nodes', exit: open.nodes },
    { kind: 'route', key: 'public', label: 'Public', exit: open.public },
  ];
}

/**
 * Which UI the page at `url` is one of: the pages of Nodes are `/nodes` and below, those of Public
 * `/public` and below (qits-5261).
 */
export function uiAt(url: string): UiKey {
  const [, ui] = /^\/(nodes|public)(?:[/?#]|$)/.exec(url) ?? [];
  return (ui as 'nodes' | 'public' | undefined) ?? 'qits';
}
