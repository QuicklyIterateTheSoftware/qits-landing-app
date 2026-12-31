import type { PactEdge } from '$core/maintenance/maintenance.consumes';
import { DEPLOYMENTS, NOTHING, runningLabel, serviceStateLabel } from '$core/nodes/node-services';
import type { ServiceEntry } from '$core/nodes/nodes.consumes';
import type { ChipTone } from '$ui/components/chip/chip';
import { statusLabel } from './deployment-requests';
import type {
  DeployedApplication,
  DeploymentTileRow,
  ServiceHomeRow,
} from './deployments.consumes';

/**
 * Pure data model for the Project Deployments graph page (`/projects/:slug/deployments`, qits-6077).
 *
 * Joins registered project applications (`listApplications`), newest/active deployments per tier
 * (`listDeployments`), service homes (`listServiceHomes`), swarm services (`listServices`), and
 * strictly Pact-only dependency edges (`listPactEdges`) matched solely by `repositoryName`.
 */

/** Visual status category driving a tile's inline status icon and semantic colour. */
export type DeploymentStatusKind = 'healthy' | 'starting' | 'problem' | 'stopped';

/** One tile's relation to the currently selected tile (when a tile is selected). */
export type TileRelation = 'selected' | 'dependent' | 'dependee' | 'both' | 'unrelated';

/** Direction of a drawn directed Pact edge relative to the selected tile. */
export type EdgeDirection = 'dependent' | 'dependee';

/** A tile in the project's deployment graph. */
export interface DeploymentTile {
  /** Stable key: `<environmentName>:<applicationName>`. */
  readonly id: string;
  readonly applicationName: string;
  readonly environmentName: string;
  readonly repositoryName: string | null;
  /** Active (or newest) version string; null when no deployment row exists yet. */
  readonly version: string | null;
  /** ISO instant of the active/newest deployment; null when unknown. */
  readonly deployedAt: string | null;
  /** Raw deployment status (e.g. `ACTIVE`, `FAILED`); null when no deployment row exists. */
  readonly deploymentStatus: string | null;
  /** Visual status icon category. */
  readonly statusKind: DeploymentStatusKind;
  /** Human-readable status chip word. */
  readonly statusLabel: string;
  /** Semantic chip tone matching `statusKind`. */
  readonly statusTone: ChipTone;
  /** Running tasks string (`1 of 1`, `2 of 2`, or `–` when unknown). */
  readonly runningTasks: string;
  /** Node hostname from `listServiceHomes`; null when unknown. */
  readonly node: string | null;
  /** Swarm service name (`containerName` or `home.service`); null when unknown. */
  readonly serviceName: string | null;
  /** Service id in nodes-control for linking `/nodes/-/services/:service`; null when unknown. */
  readonly serviceId: string | null;
  /** Problem detail from nodes-control or service home; null when healthy/none. */
  readonly problem: string | null;
}

/** A directed Pact edge drawn between two tiles in the project's deployment graph. */
export interface GraphPactEdge {
  /** Stable key: `<direction>:<fromId>-><toId>`. */
  readonly id: string;
  /** Source tile id (consumer for `dependent`, selected tile for `dependee`). */
  readonly fromId: string;
  /** Target tile id (selected tile for `dependent`, provider for `dependee`). */
  readonly toId: string;
  /** `dependent` (incoming: consumer -> selected) or `dependee` (outgoing: selected -> provider). */
  readonly direction: EdgeDirection;
  /** True when the same pair has edges in both directions so the renderer curves them apart. */
  readonly bidirectional: boolean;
  /** Contract provider name declared in the consumer's `release.yml`. */
  readonly providerName: string;
}

/** A Pact participant that has no deployed tile in the open project (cross-project or non-deployed). */
export interface ExternalPactParticipant {
  readonly repository: string;
  readonly project: string | null;
  readonly providerName: string;
}

/** Partitioned Pact neighbourhood for the selected deployment tile. */
export interface TileSelection {
  readonly selected: DeploymentTile;
  /** Tiles in this project whose repository consumes the selected tile's repository. */
  readonly inProjectDependents: readonly DeploymentTile[];
  /** Tiles in this project whose repository the selected tile's repository consumes. */
  readonly inProjectDependees: readonly DeploymentTile[];
  /** Cross-project or non-deployed consumers of the selected tile's repository. */
  readonly externalDependents: readonly ExternalPactParticipant[];
  /** Cross-project or non-deployed providers consumed by the selected tile's repository. */
  readonly externalDependees: readonly ExternalPactParticipant[];
  /** Directed edges to draw on the SVG overlay between in-project tiles. */
  readonly edges: readonly GraphPactEdge[];
  /** Map from tile id to its relation with the selected tile. */
  readonly relations: ReadonlyMap<string, TileRelation>;
  readonly totalDependents: number;
  readonly totalDependees: number;
}

const PROBLEM_DEPLOYMENT_STATUSES = new Set([
  'FAILED',
  'ROLLED_BACK',
  'GONE',
  'DECLARATION_REFUSED',
  'IMAGE_MISSING',
]);

const STARTING_DEPLOYMENT_STATUSES = new Set(['QUEUED', 'STARTING', 'SPEC_UNREADABLE']);

const STOPPED_DEPLOYMENT_STATUSES = new Set(['SCALED_TO_ZERO', 'DECOMMISSIONED', 'SUPERSEDED']);

const PROBLEM_SERVICE_STATES = new Set(['degraded', 'gone', 'rolling-back', 'swarm-away']);

const STARTING_SERVICE_STATES = new Set(['waiting', 'pulling', 'updating', 'ending']);

const appKey = (environment: string, application: string): string =>
  `${environment}:${application}`;

const capitalize = (text: string): string =>
  text ? text.charAt(0).toUpperCase() + text.slice(1) : text;

/** Picks the best matching nodes-control service for an application's service name / nodesId. */
function matchService(
  serviceName: string | null,
  nodesId: string | null,
  servicesById: ReadonlyMap<string, ServiceEntry>,
  servicesByName: ReadonlyMap<string, ServiceEntry>,
): ServiceEntry | undefined {
  if (nodesId) {
    const byId = servicesById.get(nodesId);
    if (byId) return byId;
  }
  return serviceName ? servicesByName.get(serviceName) : undefined;
}

/** Classifies a tile's visual status icon, label and tone from deployment, swarm service and home. */
function classifyStatus(
  deployment: DeploymentTileRow | undefined,
  service: ServiceEntry | undefined,
  home: ServiceHomeRow | undefined,
): { readonly kind: DeploymentStatusKind; readonly label: string; readonly tone: ChipTone } {
  const status = deployment?.status ?? null;
  const serviceState = service?.state ?? null;
  const outcome = service?.result?.outcome ?? null;
  const hasProblem =
    Boolean(home?.problem) ||
    Boolean(service?.problem) ||
    (serviceState !== null && PROBLEM_SERVICE_STATES.has(serviceState)) ||
    outcome === 'failed' ||
    outcome === 'rolled-back' ||
    (status !== null && PROBLEM_DEPLOYMENT_STATUSES.has(status));

  if (hasProblem) {
    if (service && service.state === 'degraded' && service.running === 0) {
      return { kind: 'problem', label: 'Down', tone: 'failed' };
    }
    if (service && outcome === 'rolled-back') {
      return { kind: 'problem', label: 'Rolled back', tone: 'failed' };
    }
    if (service && serviceState && PROBLEM_SERVICE_STATES.has(serviceState)) {
      return { kind: 'problem', label: capitalize(serviceStateLabel(service)), tone: 'failed' };
    }
    if (status && PROBLEM_DEPLOYMENT_STATUSES.has(status)) {
      return { kind: 'problem', label: statusLabel(status), tone: 'failed' };
    }
    return { kind: 'problem', label: 'Problem', tone: 'failed' };
  }

  const isStarting =
    (serviceState !== null && STARTING_SERVICE_STATES.has(serviceState)) ||
    outcome === 'pending' ||
    (status !== null && STARTING_DEPLOYMENT_STATUSES.has(status));

  if (isStarting) {
    if (service && serviceState && STARTING_SERVICE_STATES.has(serviceState)) {
      return { kind: 'starting', label: capitalize(serviceStateLabel(service)), tone: 'waiting' };
    }
    if (status && STARTING_DEPLOYMENT_STATUSES.has(status)) {
      return { kind: 'starting', label: statusLabel(status), tone: 'waiting' };
    }
    return { kind: 'starting', label: 'Updating', tone: 'waiting' };
  }

  const isStopped =
    serviceState === 'stopped' ||
    (status !== null && STOPPED_DEPLOYMENT_STATUSES.has(status)) ||
    (!deployment && !service);

  if (isStopped) {
    if (serviceState === 'stopped') {
      return { kind: 'stopped', label: 'Stopped', tone: 'neutral' };
    }
    if (status) {
      return { kind: 'stopped', label: statusLabel(status), tone: 'neutral' };
    }
    return { kind: 'stopped', label: 'Not deployed', tone: 'neutral' };
  }

  if (status === 'ACTIVE') {
    return { kind: 'healthy', label: 'Active', tone: 'ok' };
  }
  if (serviceState === 'running') {
    return { kind: 'healthy', label: 'Running', tone: 'ok' };
  }
  return {
    kind: 'stopped',
    label: status ? statusLabel(status) : 'Not deployed',
    tone: 'neutral',
  };
}

/**
 * Builds the sorted list of deployment tiles for `slug`.
 *
 * Only applications registered to `slug` are included (historical deployments of retired or
 * other-project applications are ignored). Each application joins its newest/active deployment in
 * its environment, its service home (node hostname, nodesId, problem), and its swarm service
 * (running tasks, live state, service id).
 */
export function buildDeploymentTiles(
  slug: string,
  applications: readonly DeployedApplication[],
  deployments: readonly DeploymentTileRow[],
  homes: readonly ServiceHomeRow[],
  services: readonly ServiceEntry[],
): readonly DeploymentTile[] {
  if (!slug) return [];

  // Index deployments newest-first per (environmentName, applicationName).
  const newestByApp = new Map<string, DeploymentTileRow>();
  const activeByApp = new Map<string, DeploymentTileRow>();
  for (const row of deployments) {
    const app = row.applicationName;
    if (!app) continue;
    const key = appKey(row.environmentName ?? '', app);
    if (!newestByApp.has(key)) newestByApp.set(key, row);
    if (row.status === 'ACTIVE' && !activeByApp.has(key)) activeByApp.set(key, row);
  }

  // Index service homes by (environmentName, applicationName) and by service name.
  const homeByApp = new Map<string, ServiceHomeRow>();
  const homeByService = new Map<string, ServiceHomeRow>();
  for (const home of homes) {
    if (home.applicationName) {
      const key = appKey(home.environmentName ?? '', home.applicationName);
      if (!homeByApp.has(key)) homeByApp.set(key, home);
    }
    if (home.service && !homeByService.has(home.service)) {
      homeByService.set(home.service, home);
    }
  }

  // Index nodes-control deployment services by id and by name (preferring running copies during moves).
  const servicesById = new Map<string, ServiceEntry>();
  const servicesByName = new Map<string, ServiceEntry>();
  for (const service of services) {
    if (service.consumer !== DEPLOYMENTS) continue;
    servicesById.set(service.id, service);
    if (service.name) {
      const existing = servicesByName.get(service.name);
      if (!existing || (existing.state !== 'running' && service.state === 'running')) {
        servicesByName.set(service.name, service);
      }
    }
  }

  const seen = new Set<string>();
  const tiles: DeploymentTile[] = [];
  for (const app of applications) {
    if (app.projectSlug !== slug || !app.name) continue;
    const environmentName = app.environmentName ?? '';
    const id = appKey(environmentName, app.name);
    if (seen.has(id)) continue;
    seen.add(id);

    const newest = newestByApp.get(id);
    const active = activeByApp.get(id);
    const containerName = newest?.containerName ?? active?.containerName ?? null;
    const home =
      homeByApp.get(id) ?? (containerName ? homeByService.get(containerName) : undefined);
    const serviceName = home?.service ?? containerName ?? null;
    const service = matchService(serviceName, home?.nodesId ?? null, servicesById, servicesByName);
    const classified = classifyStatus(newest ?? active, service, home);
    const chosenForVersion = active ?? newest;

    tiles.push({
      id,
      applicationName: app.name,
      environmentName,
      repositoryName: app.repositoryName ?? null,
      version: chosenForVersion?.version ?? null,
      deployedAt: chosenForVersion?.finishedAt ?? chosenForVersion?.createdAt ?? null,
      deploymentStatus: newest?.status ?? active?.status ?? null,
      statusKind: classified.kind,
      statusLabel: classified.label,
      statusTone: classified.tone,
      runningTasks: service ? runningLabel(service) : NOTHING,
      node: home?.node ?? null,
      serviceName,
      serviceId: service?.id ?? home?.nodesId ?? null,
      problem: service?.problem ?? home?.problem ?? null,
    });
  }

  return tiles.sort(
    (a, b) =>
      a.applicationName.localeCompare(b.applicationName) ||
      a.environmentName.localeCompare(b.environmentName),
  );
}

/** Whether tiles span more than one environment (so tiles show their environment name). */
export function hasMultipleEnvironments(tiles: readonly DeploymentTile[]): boolean {
  const envs = new Set(tiles.map((tile) => tile.environmentName).filter(Boolean));
  return envs.size > 1;
}

/**
 * Computes the Pact dependency neighbourhood for `selectedId`.
 *
 * Strictly matches `pactEdges` by `repositoryName` (no non-Pact heuristics), excludes self-edges,
 * partitions neighbours into in-project tiles vs external/non-deployed Pact participants, and
 * marks bidirectional tile pairs so the SVG overlay curves their arrows cleanly apart.
 */
export function selectDeploymentTile(
  tiles: readonly DeploymentTile[],
  pactEdges: readonly PactEdge[],
  selectedId: string | null,
): TileSelection | null {
  if (!selectedId) return null;
  const selected = tiles.find((tile) => tile.id === selectedId);
  if (!selected) return null;

  const tilesByRepo = new Map<string, DeploymentTile[]>();
  for (const tile of tiles) {
    if (!tile.repositoryName) continue;
    const list = tilesByRepo.get(tile.repositoryName) ?? [];
    list.push(tile);
    tilesByRepo.set(tile.repositoryName, list);
  }

  const dependentTileMap = new Map<string, { tile: DeploymentTile; providerName: string }>();
  const dependeeTileMap = new Map<string, { tile: DeploymentTile; providerName: string }>();
  const externalDependentMap = new Map<string, ExternalPactParticipant>();
  const externalDependeeMap = new Map<string, ExternalPactParticipant>();

  const repo = selected.repositoryName;
  if (repo) {
    for (const edge of pactEdges) {
      const consumer = edge.consumerRepository;
      const provider = edge.providerRepository;
      if (!consumer || !provider || consumer === provider) continue;

      if (provider === repo) {
        const consumerTiles = (tilesByRepo.get(consumer) ?? []).filter(
          (tile) => tile.id !== selected.id,
        );
        if (consumerTiles.length > 0) {
          for (const tile of consumerTiles) {
            if (!dependentTileMap.has(tile.id)) {
              dependentTileMap.set(tile.id, { tile, providerName: edge.providerName });
            }
          }
        } else if (!externalDependentMap.has(consumer)) {
          externalDependentMap.set(consumer, {
            repository: consumer,
            project: edge.consumerProject ?? null,
            providerName: edge.providerName,
          });
        }
      }

      if (consumer === repo) {
        const providerTiles = (tilesByRepo.get(provider) ?? []).filter(
          (tile) => tile.id !== selected.id,
        );
        if (providerTiles.length > 0) {
          for (const tile of providerTiles) {
            if (!dependeeTileMap.has(tile.id)) {
              dependeeTileMap.set(tile.id, { tile, providerName: edge.providerName });
            }
          }
        } else if (!externalDependeeMap.has(provider)) {
          externalDependeeMap.set(provider, {
            repository: provider,
            project: edge.providerProject ?? null,
            providerName: edge.providerName,
          });
        }
      }
    }
  }

  const inProjectDependents = [...dependentTileMap.values()]
    .map(({ tile }) => tile)
    .sort((a, b) => a.id.localeCompare(b.id));
  const inProjectDependees = [...dependeeTileMap.values()]
    .map(({ tile }) => tile)
    .sort((a, b) => a.id.localeCompare(b.id));
  const externalDependents = [...externalDependentMap.values()].sort((a, b) =>
    a.repository.localeCompare(b.repository),
  );
  const externalDependees = [...externalDependeeMap.values()].sort((a, b) =>
    a.repository.localeCompare(b.repository),
  );

  const relations = new Map<string, TileRelation>();
  for (const tile of tiles) {
    if (tile.id === selected.id) {
      relations.set(tile.id, 'selected');
    } else {
      const isDep = dependentTileMap.has(tile.id);
      const isProv = dependeeTileMap.has(tile.id);
      if (isDep && isProv) relations.set(tile.id, 'both');
      else if (isDep) relations.set(tile.id, 'dependent');
      else if (isProv) relations.set(tile.id, 'dependee');
      else relations.set(tile.id, 'unrelated');
    }
  }

  const edges: GraphPactEdge[] = [];
  for (const { tile, providerName } of dependentTileMap.values()) {
    edges.push({
      id: `dependent:${tile.id}->${selected.id}`,
      fromId: tile.id,
      toId: selected.id,
      direction: 'dependent',
      bidirectional: dependeeTileMap.has(tile.id),
      providerName,
    });
  }
  for (const { tile, providerName } of dependeeTileMap.values()) {
    edges.push({
      id: `dependee:${selected.id}->${tile.id}`,
      fromId: selected.id,
      toId: tile.id,
      direction: 'dependee',
      bidirectional: dependentTileMap.has(tile.id),
      providerName,
    });
  }
  edges.sort((a, b) => a.id.localeCompare(b.id));

  return {
    selected,
    inProjectDependents,
    inProjectDependees,
    externalDependents,
    externalDependees,
    edges,
    relations,
    totalDependents: inProjectDependents.length + externalDependents.length,
    totalDependees: inProjectDependees.length + externalDependees.length,
  };
}
