/**
 * The events after which the Nodes pages read again everything they show (qits-5015).
 *
 * - `NodesChanged`, nodes-control's: which nodes changed and how, at most once in 5 seconds and at
 *   most once in 60 while only agents report. It has no values and one node's change can show at
 *   another, so its payload is not read.
 * - `NodeDirectConnectionSuggested`, `TargetRenamed` and `TargetDeleted`, which announce a part of the
 *   same: nodes-control before its first release with `NodesChanged` sends that event not at all.
 */
export const NODES_EVENTS = [
  'NodesChanged',
  'NodeDirectConnectionSuggested',
  'TargetRenamed',
  'TargetDeleted',
] as const;
