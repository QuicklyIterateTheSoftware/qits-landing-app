import { DEPLOYMENT_EVENTS } from '$core/updates/app-updates';

/**
 * The events after which the Nodes pages read again everything they show (qits-5015), while
 * nodes-control's live stream does not tell the same (`followNodes`, nodes-104).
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

/**
 * The events after which the Network access page reads its devices again (qits-5348): a removal in
 * the new network (`DeviceRemoved`) or the old one (`PeerRevoked`, qits-network-access'), and
 * `NodesChanged` for the entrance and for a device just seen.
 */
export const DEVICE_EVENTS = ['NodesChanged', 'DeviceRemoved', 'PeerRevoked'] as const;

/**
 * The events after which the pages of the swarm services read again (qits-5769). None tells of a
 * service itself, so these pages poll too (`pollServices`): a deployment that ended has just changed
 * one (`DeploymentActive`, `DeploymentFailed`), and a node may have joined or left a swarm.
 */
export const SERVICE_EVENTS = [...DEPLOYMENT_EVENTS, ...NODES_EVENTS] as const;
