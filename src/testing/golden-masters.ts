import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  goldenMasters,
  routeLedger,
  useRouteLookup,
  type GoldenMasters,
  type GoldenOperation,
} from '@qits/angular/testing';

/**
 * Every golden interaction names the routes its call happens on (`qits-trigger.route`, ticket
 * qits-1946), from the route ledger the browser specs write (`npm run test:browser`). Every pact
 * spec imports this module, so the lookup is set before any interaction is added.
 */
useRouteLookup(routeLedger('src/testing/browser/routes.json'));

/**
 * `masters` with a query the index writes into `path` (`…/changes/diff?path=README.md`) moved to
 * `query`, so a pact's path is the route alone and its query is the query.
 */
function queryOutOfPath(masters: GoldenMasters): GoldenMasters {
  return {
    operation(state, operationId) {
      const op = masters.operation(state, operationId);
      const at = op.path.indexOf('?');
      if (at < 0) return op;
      const query = Object.fromEntries(new URLSearchParams(op.path.slice(at + 1)));
      return { ...op, path: op.path.slice(0, at), query: { ...query, ...op.query } };
    },
    body: (state, operationId) => masters.body(state, operationId),
    text: (state, operationId) => masters.text(state, operationId),
  };
}

/**
 * What the retired Java qits-projects-service recorded for the operations qits-projects-goservice
 * does not serve: release requests (now qits-release) and repositories (now qits-githost). Copied
 * from its last golden masters (2026.1216.140923) into `src/testing/retired-projects-recordings/`
 * (qits-3398), so the specs that answer with those states keep their answers. No provider verifies
 * these bodies: the app's calls of these operations are pacted with qits-release-service and
 * qits-githost-goservice. A spec moved to those providers' own recordings needs none of this.
 */
const RETIRED = resolve(process.cwd(), 'src/testing/retired-projects-recordings');

interface RecordedOperation {
  readonly operationId: string;
  readonly method: string;
  readonly path: string;
  readonly query?: Record<string, string> | null;
  readonly body?: unknown;
  readonly headers?: Record<string, string> | null;
  readonly status: number;
  readonly file: string | null;
  readonly responseHeaders?: Record<string, string> | null;
  readonly frozen?: {
    readonly ids?: readonly string[];
    readonly instants?: readonly string[];
    readonly listFilteredTo?: string | null;
  };
}

interface RecordedIndex {
  readonly states: readonly {
    readonly name: string;
    readonly params?: Record<string, string>;
    readonly operations: readonly RecordedOperation[];
  }[];
}

/** Recordings committed in `dir` (an `index.json` and its files), read the way `goldenMasters` reads a package. */
function committedMasters(dir: string, owner: string) {
  let loaded: RecordedIndex | undefined;
  const index = (): RecordedIndex =>
    (loaded ??= JSON.parse(readFileSync(resolve(dir, 'index.json'), 'utf8')));
  const file = (state: string, operationId: string) => {
    const { file } = masters.operation(state, operationId);
    if (file === null) throw new Error(`'${state}' / ${operationId} has no recorded body file`);
    return readFileSync(resolve(dir, file), 'utf8');
  };
  const masters: GoldenMasters = {
    operation(state, operationId): GoldenOperation {
      const node = index().states.find((s) => s.name === state);
      const op = node?.operations.find((o) => o.operationId === operationId);
      if (!node || !op) throw new Error(`${owner} hold no '${operationId}' in '${state}'`);
      return {
        state,
        params: { ...(node.params ?? {}) },
        operationId,
        method: op.method,
        path: op.path,
        query: { ...(op.query ?? {}) },
        body: op.body as GoldenOperation['body'],
        headers: { ...(op.headers ?? {}) },
        status: op.status,
        file: op.file,
        responseHeaders: { ...(op.responseHeaders ?? {}) },
        ids: new Set(op.frozen?.ids ?? []),
        instants: new Set(op.frozen?.instants ?? []),
        listFilteredTo: op.frozen?.listFilteredTo ?? null,
      };
    },
    body: (state, operationId) => JSON.parse(file(state, operationId)),
    text: file,
  };
  return { index, masters };
}

const { index: retired, masters: retiredMasters } = committedMasters(
  RETIRED,
  "qits-projects' retired recordings",
);

/**
 * `masters`, with every operation only the retired recordings hold read from them instead. An
 * operation qits-projects-goservice serves is always its own recording, never the retired one.
 */
function withRetired(masters: GoldenMasters): GoldenMasters {
  let ops: Set<string> | undefined;
  const isRetired = (operationId: string) =>
    (ops ??= new Set(retired().states.flatMap((s) => s.operations.map((o) => o.operationId)))).has(
      operationId,
    );
  const pick = (operationId: string) => (isRetired(operationId) ? retiredMasters : masters);
  return {
    operation: (state, operationId) => pick(operationId).operation(state, operationId),
    body: (state, operationId) => pick(operationId).body(state, operationId),
    text: (state, operationId) => pick(operationId).text(state, operationId),
  };
}

/**
 * qits-projects' golden masters (epic qits-546), from qits-projects-goservice's npm package, with
 * the retired service's recordings of the operations it no longer serves (above).
 */
export const projectsGoldenMasters = queryOutOfPath(
  withRetired(goldenMasters('@qits/projects-goservice-golden-masters', 'qits-projects')),
);

/**
 * qits-githost's golden masters (epic qits-112), published by the Go githost under the application
 * name qits-githost since the Java githost retired (qits-3299): its lines-of-code states are keyed
 * to qits-projects' repository ids (qits-2146).
 */
export const githostGoldenMasters = goldenMasters('@qits/githost-golden-masters', 'qits-githost');

/** qits-maintenance's golden masters (epic qits-112), from its npm package. */
export const maintenanceGoldenMasters = goldenMasters(
  '@qits/maintenance-golden-masters',
  'qits-maintenance',
);

/** qits-events' golden masters (epic qits-112), from its npm package. */
export const eventsGoldenMasters = goldenMasters('@qits/events-golden-masters', 'qits-events');

/** qits-workspaces' golden masters (epic qits-112), from its npm package. */
export const workspacesGoldenMasters = goldenMasters(
  '@qits/workspaces-golden-masters',
  'qits-workspaces',
);

/**
 * qits-workspace-daemon's golden masters (epic qits-1230), from its npm package.
 */
export const workspaceDaemonGoldenMasters = goldenMasters(
  '@qits/workspace-daemon-golden-masters',
  'qits-workspace-daemon',
);

/**
 * qits-system's golden masters (epic qits-112), from its npm package (`@qits/system-golden-masters`),
 * published by qits-system-goservice.
 */
export const systemGoldenMasters = goldenMasters('@qits/system-golden-masters', 'qits-system');

/** qits-artifacts' golden masters (qits-1951: the docs store), from its npm package. */
export const artifactsGoldenMasters = goldenMasters(
  '@qits/artifacts-goservice-golden-masters',
  'qits-artifacts',
);

/**
 * `masters` with a changelog's site spelled as the generated client sends it (ticket qits-2511).
 * qits-artifacts records a changelog under the template
 * `/artifacts/docs/docs/@changelog/{repository}`, but the client fills the `{site}` of `docs.operations.ts` with `@changelog/<repository>` and
 * encodes it whole: `%40changelog%2F<repository>`. The pact pins the path to its example, so the
 * template's literal text is spelled encoded too. The provider replays the same request as before:
 * pact-jvm decodes the generated path before it re-encodes it per segment.
 */
export function changelogSiteAsSent(masters: GoldenMasters): GoldenMasters {
  return {
    operation(state, operationId) {
      const op = masters.operation(state, operationId);
      return { ...op, path: op.path.replace('/@changelog/{', '/%40changelog%2F{') };
    },
    body: (state, operationId) => masters.body(state, operationId),
    text: (state, operationId) => masters.text(state, operationId),
  };
}

/** qits-network-access' golden masters (epic qits-1977, qits-3060), from its npm package. */
export const networkAccessGoldenMasters = goldenMasters(
  '@qits/network-access-golden-masters',
  'qits-network-access',
);

/** qits-observability's golden masters (qits-2313: the telemetry buffer), from its npm package. */
export const observabilityGoldenMasters = goldenMasters(
  '@qits/observability-golden-masters',
  'qits-observability',
);

/** qits-deployments' golden masters (qits-2315: a project's deployment requests), from npm. */
export const deploymentsGoldenMasters = goldenMasters(
  '@qits/deployments-goservice-golden-masters',
  'qits-deployments',
);

/** qits-orchestrator's golden masters (qits-2329: one repository's cleanup plan), from npm. */
export const orchestratorGoldenMasters = goldenMasters(
  '@qits/orchestrator-golden-masters',
  'qits-orchestrator',
);

/** qits-toggles' golden masters (qits-2704: the declared toggles and their rules), from npm. */
export const togglesGoldenMasters = goldenMasters('@qits/toggles-golden-masters', 'qits-toggles');

/**
 * qits-release's golden masters (epic qits-3367, qits-3669), from its npm package.
 */
export const releaseGoldenMasters = goldenMasters('@qits/release-golden-masters', 'qits-release');

/**
 * `masters` with each `{param}` in a recorded JSON request body replaced by the state's value of
 * that param. `addGoldenInteraction` sends a recorded body as it is, so a body naming a param
 * (qits-onboarding's TARGET mint: `"targetId": "{targetId}"`) would otherwise pact the placeholder
 * itself, which the provider refuses. The params are frozen in the provider's index, so the value
 * the pact holds is the one the provider's state sets up.
 */
function paramsInBody(masters: GoldenMasters): GoldenMasters {
  const fill = (value: unknown, params: Record<string, string>): unknown => {
    if (typeof value === 'string') {
      const whole = /^\{(\w+)}$/.exec(value);
      return whole && whole[1] in params ? params[whole[1]] : value;
    }
    if (Array.isArray(value)) return value.map((v) => fill(v, params));
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, params)]));
    }
    return value;
  };
  return {
    operation(state, operationId) {
      const op = masters.operation(state, operationId);
      return op.body === undefined
        ? op
        : { ...op, body: fill(op.body, op.params) as GoldenOperation['body'] };
    },
    body: (state, operationId) => masters.body(state, operationId),
    text: (state, operationId) => masters.text(state, operationId),
  };
}

/**
 * qits-onboarding's golden masters (epic qits-2749, qits-4234: the Onboarding page), from npm, a
 * request body's `{param}` filled from its state (`paramsInBody`).
 */
export const onboardingGoldenMasters = paramsInBody(
  goldenMasters('@qits/onboarding-golden-masters', 'qits-onboarding'),
);

/**
 * nodes-control's golden masters (epic qits-4986, qits-5015: the Nodes pages), a request body's
 * `{node}` and `{address}` filled from its state (`paramsInBody`). The service is another project's,
 * so they are a committed copy and no package (qits-5163; `src/testing/foreign/README.md`).
 */
export const nodesGoldenMasters = paramsInBody(
  committedMasters(
    resolve(process.cwd(), 'src/testing/foreign/nodes-control-goservice/golden-masters'),
    "nodes-control's copied recordings (src/testing/foreign/README.md)",
  ).masters,
);

/** qits-projects' frozen repository id in the recorded release states. */
export const REPO_ID = '00000000-0000-4000-8000-000000000002';
/** qits-projects' frozen project id in the recorded release states. */
export const PROJECT_ID = '00000000-0000-4000-8000-000000000001';

/**
 * qits-idp's golden masters (qits-2044), from its npm package. The browser spec of the sign-in
 * callback reads them (the token swap there is `@qits/angular`'s `QitsTokens`, not a store of this
 * app), and since qits-2725 the Toggles rule editor's `listUserSubjects` pact
 * (`core/idp/user-subjects.operations.pact.spec.ts`), which skips itself until the pin records it.
 */
export const idpGoldenMasters = goldenMasters('@qits/idp-golden-masters', 'qits-idp');

/**
 * Whether the installed golden masters of `masters` (`@qits/projects-goservice-golden-masters` unless given)
 * record `operationId` in `state`. A spec of a case the provider records from a later release than
 * the pinned one skips itself until qits-maintenance bumps the pin (`it.skipIf(!isRecorded(…))`),
 * as the pact specs' interactions do.
 */
export function isRecorded(
  state: string,
  operationId: string,
  masters: GoldenMasters = projectsGoldenMasters,
): boolean {
  try {
    masters.operation(state, operationId);
    return true;
  } catch {
    return false;
  }
}

/**
 * The state that records an entity map (qits-1950): `@contracts/qits-projects`, whose newest
 * version names `qits-projects-service`, with an `entities.json` beside the routes bundle, from
 * `@qits/artifacts-golden-masters` from 2026.1109.145731 on.
 */
export const ENTITY_MAP_STATE = 'a published contracts bundle with an entity map';

/**
 * The state that records needs (epic qits-1899): a READY_FOR_DEV ticket needing another ticket at
 * VERIFIED (not met: it is REFINED), and a task needing a task of another feature at IMPLEMENTED
 * (met). Recorded by qits-projects from 2026.1106.140436 on.
 */
export const NEEDS_STATE = 'a ticket that needs another';

/** The body qits-projects recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const goldenMaster = <T = any>(state: string, operationId: string): T =>
  projectsGoldenMasters.body<T>(state, operationId);

/** The body qits-githost recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const githostGoldenMaster = <T = any>(state: string, operationId: string): T =>
  githostGoldenMasters.body<T>(state, operationId);

/** The body qits-events recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const eventsGoldenMaster = <T = any>(state: string, operationId: string): T =>
  eventsGoldenMasters.body<T>(state, operationId);

/** The body qits-maintenance recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const maintenanceGoldenMaster = <T = any>(state: string, operationId: string): T =>
  maintenanceGoldenMasters.body<T>(state, operationId);

/** The body qits-workspaces recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const workspacesGoldenMaster = <T = any>(state: string, operationId: string): T =>
  workspacesGoldenMasters.body<T>(state, operationId);

/** The body qits-workspace-daemon recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const workspaceDaemonGoldenMaster = <T = any>(state: string, operationId: string): T =>
  workspaceDaemonGoldenMasters.body<T>(state, operationId);

/** The body qits-system recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const systemGoldenMaster = <T = any>(state: string, operationId: string): T =>
  systemGoldenMasters.body<T>(state, operationId);

/** The body qits-artifacts recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const artifactsGoldenMaster = <T = any>(state: string, operationId: string): T =>
  artifactsGoldenMasters.body<T>(state, operationId);

/** The body qits-network-access recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const networkAccessGoldenMaster = <T = any>(state: string, operationId: string): T =>
  networkAccessGoldenMasters.body<T>(state, operationId);

/** The body qits-deployments recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const deploymentsGoldenMaster = <T = any>(state: string, operationId: string): T =>
  deploymentsGoldenMasters.body<T>(state, operationId);

/** The body qits-orchestrator recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const orchestratorGoldenMaster = <T = any>(state: string, operationId: string): T =>
  orchestratorGoldenMasters.body<T>(state, operationId);

/** The body qits-toggles recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const togglesGoldenMaster = <T = any>(state: string, operationId: string): T =>
  togglesGoldenMasters.body<T>(state, operationId);

/** The body qits-onboarding recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const onboardingGoldenMaster = <T = any>(state: string, operationId: string): T =>
  onboardingGoldenMasters.body<T>(state, operationId);

/** The body nodes-control recorded for `operationId` in `state`, for a spec to `flush(...)`. */
export const nodesGoldenMaster = <T = any>(state: string, operationId: string): T =>
  nodesGoldenMasters.body<T>(state, operationId);

/**
 * The paths of `consumes` that the recording of `operationId` in `state` holds. A field under a
 * recorded `null` (no `conflict`, no automation `failure`) cannot be bound in that state: the pact
 * binds it in a state whose recording has it. A path the recording holds stays, `null` included.
 */
export function heldBy(
  masters: GoldenMasters,
  state: string,
  operationId: string,
  consumes: readonly string[],
): readonly string[] {
  const body = masters.body(state, operationId);
  const holds = (value: unknown, steps: readonly string[]): boolean => {
    if (steps.length === 0) return true;
    const [step, ...rest] = steps;
    if (step === '[]') {
      return Array.isArray(value) && (value.length === 0 || value.some((v) => holds(v, rest)));
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    return step in value && holds((value as Record<string, unknown>)[step], rest);
  };
  const steps = (path: string) =>
    path.split('.').flatMap((part) => {
      const name = part.replace(/(\[\])+$/, '');
      const arrays = (part.length - name.length) / 2;
      return [...(name ? [name] : []), ...Array<string>(arrays).fill('[]')];
    });
  return consumes.filter((path) => holds(body, steps(path)));
}

/**
 * qits-projects' own `golden-masters/index.json`, as its npm package carries it: the file a
 * release publishes into `@contracts/qits-projects` beside `entities.json` (qits-1945), so the
 * contracts pages' plain specs (qits-1994) answer an index read with it. No recording of
 * qits-artifacts holds an index, so the browser specs cannot.
 */
export function projectsGoldenIndex<T = any>(): T {
  const file = resolve(
    process.cwd(),
    'node_modules/@qits/projects-goservice-golden-masters/golden-masters/index.json',
  );
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}
