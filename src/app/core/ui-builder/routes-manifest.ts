import { readDataMarks, type DataMark } from './data-marks';

/**
 * A frontend's frozen routes (qits-1947, published as the docs site `@routes/<app>` by qits-1948):
 * the `manifest.json` of the bundle, read as file content, and the pure functions the UI builder
 * (qits-1951) draws from it. The manifest is a file the release publishes, not an API answer, so
 * its type lives here and {@link asManifest} checks its shape at run time.
 *
 * The file may store repeated lists once (qits-5383): a top-level `shared` holds `records`,
 * `triggers` and `dataMarks`, each a list of lists, and a freeze's field of the same name may be
 * an index into it. {@link asManifest} expands the indexes; the types here are the expanded shape.
 */

/** One route of the app's route tree, as `describeRoutes` wrote it. */
export interface ManifestRoute {
  /** The route's own path (`projects/:slug/work`, `''`, `**`). */
  readonly path: string;
  /** Its full path: its parents' paths joined, `''` skipped. */
  readonly fullPath: string;
  readonly redirectTo?: string;
  readonly children?: readonly ManifestRoute[];
  /**
   * Whether the route is an entry point (qits-2049): entered from outside the app (an idp's
   * redirect, an address another frontend links, a bookmark), declared with the route's
   * `data: { qitsEntry: true }`, so it needs no outcome leading to it. Absent in a bundle older
   * than entry points, and on every other route.
   */
  readonly entry?: boolean;
  /**
   * Whether the route renders nothing of its own (qits-2076): no component, `loadComponent`,
   * `loadChildren` or redirect, and every child renders nothing too (a layout's `{ path: '',
   * children: [] }` and `{ path: ':tab', children: [] }`). The tree gives it no row: its address
   * folds into its parent's. Absent in a bundle older than the field, and on every other route.
   */
  readonly rendersNothing?: true;
  /**
   * Whether the route only forwards (qits-2076): it has a component, every outcome declared on its
   * full path is an untriggered exit (`{ triggered: false }`), and its descendants all render
   * nothing, so what it shows is only what you see while it forwards. Absent in a bundle older than
   * the field, and on every other route.
   */
  readonly forward?: true;
}

/** One call a freeze's test answered with a recording: which provider, operation and state. */
export interface FreezeRecord {
  readonly provider: string;
  readonly state: string;
  readonly operationId: string;
  /**
   * The paths of the GET requests it answered, without query (qits-4747). Absent in an older bundle.
   */
  readonly paths?: readonly string[];
}

/**
 * The state a shot says it shows (qits-2046; `FreezeKind` in `@qits/angular/screenshots`, written
 * out here because that entry is the build plugin's and pulls in vite's types).
 */
export type FreezeKind = 'DATA' | 'NO_DATA' | 'PENDING' | 'ERROR';

/** A preset width a shot was taken at (qits-2046; `FreezeViewport` in `@qits/angular/screenshots`). */
export type FreezeViewport = 'PHONE' | 'TABLET' | 'DESKTOP';

/**
 * A colour scheme a shot was taken in (qits-2086; `FreezeColorScheme` in `@qits/angular/screenshots`,
 * `freezeScreenshots({ colorSchemes })`, ticket qits-2083).
 */
export type FreezeColorScheme = 'LIGHT' | 'DARK';

/** The schemes in the order the library shoots them: LIGHT, then DARK. */
export const FREEZE_COLOR_SCHEMES: readonly FreezeColorScheme[] = ['LIGHT', 'DARK'];

/** The kinds in the order the builder shows a route's states (qits-2047): data first. */
export const FREEZE_KINDS: readonly FreezeKind[] = ['DATA', 'NO_DATA', 'PENDING', 'ERROR'];

/** The preset widths, narrowest first, as the library shoots them. */
export const FREEZE_VIEWPORTS: readonly FreezeViewport[] = ['PHONE', 'TABLET', 'DESKTOP'];

/** The window each preset width was shot in, in CSS px (`viewportSpecs` of `@qits/angular`). */
export const VIEWPORT_SIZES: Readonly<
  Record<FreezeViewport, { readonly width: number; readonly height: number }>
> = {
  PHONE: { width: 390, height: 844 },
  TABLET: { width: 1024, height: 768 },
  DESKTOP: { width: 1440, height: 900 },
};

/**
 * Whether a shot was taken online or offline (qits-2153; `@qits/angular`'s
 * `freezeScreenshots({ offline: true })`). A freeze without `connectivity` counts as ONLINE.
 */
export type FreezeNetwork = 'ONLINE' | 'OFFLINE';

/** The networks in the order the builder's switch shows them: ONLINE, then OFFLINE. */
export const FREEZE_NETWORKS: readonly FreezeNetwork[] = ['ONLINE', 'OFFLINE'];

/** Where a queued mutation stands in the outbox (qits-2153). */
export type OutboxState = 'PENDING' | 'SENDING' | 'CONFLICT' | 'FAILED';

/** The outbox states this app knows. */
export const OUTBOX_STATES: readonly OutboxState[] = ['PENDING', 'SENDING', 'CONFLICT', 'FAILED'];

/** One mutation in the outbox when the shot was taken (qits-2153). */
export interface OutboxEntry {
  /** The mutation, `<provider>#<operationId>`: the spelling of a data mark's `source`. */
  readonly operation: string;
  readonly state: OutboxState;
  /** The record it changes; null when it names none (and in a manifest older than the field). */
  readonly recordId: string | null;
  /** The server's version of the record, on a CONFLICT only; null when the server gave none. */
  readonly currentVersion?: string | null;
}

/** A read answered from the offline cache (qits-2153), and when it was cached. */
export interface CachedRead {
  /** The read, `<provider>#<operationId>`: the spelling of a data mark's `source`. */
  readonly operation: string;
  /** An ISO instant. */
  readonly cachedAt: string;
}

/**
 * What a shot of an offline-ready app says about its connectivity (qits-2153): the network it was
 * taken on, the outbox oldest first, the reads it caches and those it answered from the cache, and
 * the mutations it queues.
 */
export interface FreezeConnectivity {
  readonly network: FreezeNetwork;
  readonly outbox: readonly OutboxEntry[];
  readonly cacheResources: readonly string[];
  /** Absent in an older manifest: read as `[]`. */
  readonly cached: readonly CachedRead[];
  readonly queueMutations: readonly string[];
}

/** One frozen screenshot: its HTML file in the bundle, its name, its route and its calls. */
export interface Freeze {
  /** The path of its HTML in the bundle. */
  readonly file: string;
  readonly name: string;
  /** The route pattern it was shot on; null for a shot outside a page spec. */
  readonly route: string | null;
  readonly records: readonly FreezeRecord[];
  /**
   * The outcomes whose trigger the shot shows (`<interaction>:<outcome>`, qits-2006): the
   * `data-qits-outcome` marks that were visible when it was shot, not every mark its HTML holds (a
   * closed menu's are serialized too). Absent in a bundle older than outcomes; read it as `[]`.
   */
  readonly triggers?: readonly string[];
  /**
   * The state the shot says it shows (qits-2046), null when it gave none or one this app does not
   * know. Absent in a bundle older than the field.
   */
  readonly kind?: FreezeKind | null;
  /**
   * The preset width it was shot at (qits-2046), null at the test's own viewport or for a width this
   * app does not know. Absent in a bundle older than the field. A route spec's shot is three
   * freezes of one `name`, one per width.
   */
  readonly viewport?: FreezeViewport | null;
  /**
   * The colour scheme it was shot in (qits-2086): `LIGHT` or `DARK` in a bundle frozen with
   * `freezeScreenshots({ colorSchemes })`, where a shot is two freezes of one `name` and width, its
   * file suffixed `-light` / `-dark`; null for a shot taken without one or in a scheme this app does
   * not know. Absent in a bundle frozen without the option, and in one older than the field.
   */
  readonly colorScheme?: FreezeColorScheme | null;
  /**
   * The data marks the shot shows (qits-2141; `data-marks.ts`): which read, item and attribute
   * each marked part of the page shows. Absent in a freeze that shows no mark and in a bundle older
   * than marks; read it as `[]`. {@link asManifest} drops a malformed entry (qits-2144).
   */
  readonly dataMarks?: readonly DataMark[];
  /**
   * Its connectivity (qits-2153), in a bundle frozen with `freezeScreenshots({ offline: true })`.
   * Absent on a freeze without one, in any other bundle, and when the manifest's is malformed
   * ({@link asManifest}); such a freeze counts as ONLINE.
   */
  readonly connectivity?: FreezeConnectivity;
}

/**
 * What an outcome does (qits-2006): `exit` leaves for another route (`to`), `stay` keeps the page
 * and shows its result (a refusal, a saved form). From qits-2044 on also `returnTo`, which goes back
 * to the page the interaction started from (a URL known only at run time, so no `to`), and
 * `external`, which leaves the app for the site `to` names (`idp`). Neither has a route target.
 */
export type OutcomeKind = 'exit' | 'stay' | 'returnTo' | 'external';

/** The package whose own declarations an app's manifest carries (qits-2044): `file` starts with it. */
const LIBRARY_PREFIX = '@qits/angular/';

/**
 * One outcome the app declares (qits-2006, from `@qits/angular`'s `screenshots/outcomes.mjs`). Its
 * scope: `global: false` is a page, for exactly `route`; `global: true` with a `route` is a layout,
 * for that route and its subtree; `route: null` (always global) is app-wide. The root is `''`.
 */
export interface DeclaredOutcome {
  readonly route: string | null;
  readonly interaction: string;
  readonly outcome: string;
  readonly kind: OutcomeKind;
  /**
   * The route pattern given to `exit(...)`, as written, no leading slash; the site an `external(...)`
   * leaves for (`idp`); null for a stay or a return.
   */
  readonly to: string | null;
  readonly global: boolean;
  /**
   * Whether an element on the page triggers it (qits-2044): `false` for one declared with
   * `{ triggered: false }` (a guard, a callback's result), which no screenshot is asked to show.
   * Absent in a bundle older than the option; read it as `true`.
   */
  readonly triggered?: boolean;
  /**
   * The source file that declares it: the app's own (`src/app/…`), or the library's, under
   * `@qits/angular/` (qits-2044), which the app imports and does not hold.
   */
  readonly file: string;
}

/** One outcome a test fired (qits-2006): in which spec and test, on which route, and its shot. */
export interface FiredOutcome {
  readonly spec: string;
  readonly test: string;
  /** The route pattern at fire time; null for the root route or a spec outside the route specs. */
  readonly route: string | null;
  readonly interaction: string;
  readonly outcome: string;
  readonly kind: OutcomeKind;
  /** The first freeze shot after the fire in the same test (a `freezes[].file`), or null. */
  readonly freeze: string | null;
}

/** The manifest's `outcomes` (qits-2006): what the app declares and what its tests fired. */
export interface ManifestOutcomes {
  readonly declared: readonly DeclaredOutcome[];
  readonly fired: readonly FiredOutcome[];
}

/** The bundle's `manifest.json`: the route tree, every freeze, and the freezes of each route. */
export interface RoutesManifest {
  readonly routes: readonly ManifestRoute[];
  readonly freezes: readonly Freeze[];
  /** Each route's full path, mapped to the files of its freezes. */
  readonly byRoute: Readonly<Record<string, readonly string[]>>;
  /**
   * The schemes the app froze every shot in (qits-2086, the manifest's `colorSchemes`), the known
   * ones in {@link FREEZE_COLOR_SCHEMES}' order. Absent in a bundle frozen without
   * `freezeScreenshots({ colorSchemes })` or older than the option: one freeze per shot, unschemed.
   */
  readonly colorSchemes?: readonly FreezeColorScheme[];
  /**
   * The app's outcomes (qits-2006). Absent in a bundle frozen before outcomes were recorded;
   * `invalid` when the section (or a freeze's `triggers`) does not have its shape, which leaves the
   * routes readable.
   */
  readonly outcomes?: ManifestOutcomes | 'invalid';
  /**
   * Whether the app opted in to offline shots (qits-2153, the manifest's `offline: true`): its
   * freezes carry `connectivity`, and the builder shows the Online / Offline switch. Absent otherwise.
   */
  readonly offline?: true;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const isString = (value: unknown): value is string => typeof value === 'string';

function isRoute(value: unknown): value is ManifestRoute {
  return (
    isObject(value) &&
    isString(value['path']) &&
    isString(value['fullPath']) &&
    (value['redirectTo'] === undefined || isString(value['redirectTo'])) &&
    (value['entry'] === undefined || typeof value['entry'] === 'boolean') &&
    (value['rendersNothing'] === undefined || value['rendersNothing'] === true) &&
    (value['forward'] === undefined || value['forward'] === true) &&
    (value['children'] === undefined ||
      (Array.isArray(value['children']) && value['children'].every(isRoute)))
  );
}

const isRecord = (value: unknown): value is FreezeRecord =>
  isObject(value) &&
  isString(value['provider']) &&
  isString(value['state']) &&
  isString(value['operationId']) &&
  (value['paths'] === undefined || isStrings(value['paths']));

const isFreeze = (value: unknown): value is Freeze =>
  isObject(value) &&
  isString(value['file']) &&
  isString(value['name']) &&
  (value['route'] === null || isString(value['route'])) &&
  Array.isArray(value['records']) &&
  value['records'].every(isRecord);

const isStringOrNull = (value: unknown): value is string | null =>
  value === null || isString(value);

const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(isString);

const KINDS: readonly unknown[] = ['exit', 'stay', 'returnTo', 'external'] satisfies OutcomeKind[];

const isKind = (value: unknown): value is OutcomeKind => KINDS.includes(value);

const isDeclared = (value: unknown): value is DeclaredOutcome =>
  isObject(value) &&
  isStringOrNull(value['route']) &&
  isString(value['interaction']) &&
  isString(value['outcome']) &&
  isKind(value['kind']) &&
  isStringOrNull(value['to']) &&
  typeof value['global'] === 'boolean' &&
  (value['triggered'] === undefined || typeof value['triggered'] === 'boolean') &&
  isString(value['file']);

const isFired = (value: unknown): value is FiredOutcome =>
  isObject(value) &&
  isString(value['spec']) &&
  isString(value['test']) &&
  isStringOrNull(value['route']) &&
  isString(value['interaction']) &&
  isString(value['outcome']) &&
  isKind(value['kind']) &&
  isStringOrNull(value['freeze']);

/** The freeze fields the file may give as an index into `shared` (qits-5383). */
const SHARED_FIELDS = ['records', 'triggers', 'dataMarks'] as const;

/**
 * A freeze as listed, with each index into `shared` replaced by the list it names, by reference. An
 * index `shared` does not hold stays a number, which the checks then read as any malformed value.
 */
function withSharedLists(freeze: unknown, shared: unknown): unknown {
  if (!isObject(freeze)) return freeze;
  let expanded = freeze;
  for (const field of SHARED_FIELDS) {
    const index = freeze[field];
    if (typeof index !== 'number') continue;
    const lists = isObject(shared) ? shared[field] : undefined;
    if (Array.isArray(lists) && Number.isInteger(index) && index >= 0 && index < lists.length) {
      expanded = { ...expanded, [field]: lists[index] };
    }
  }
  return expanded;
}

/** `value` when it is one of `values`, else null: an unknown kind or width never fails the bundle. */
const known = <T>(values: readonly T[], value: unknown): T | null =>
  values.includes(value as T) ? (value as T) : null;

/** A freeze's optional enum fields, as read from JSON. */
type RawShape = { kind?: unknown; viewport?: unknown; colorScheme?: unknown };

/**
 * Whether a freeze's `kind` and `viewport` (qits-2046) and `colorScheme` (qits-2086) are absent,
 * null or known: what {@link asManifest} keeps as it is.
 */
function hasKnownShape(freeze: Freeze): boolean {
  const { kind, viewport, colorScheme } = freeze as RawShape;
  return (
    (kind === undefined || known(FREEZE_KINDS, kind) === kind) &&
    (viewport === undefined || known(FREEZE_VIEWPORTS, viewport) === viewport) &&
    (colorScheme === undefined || known(FREEZE_COLOR_SCHEMES, colorScheme) === colorScheme)
  );
}

/** `freeze` with an unknown `kind`, `viewport` or `colorScheme` read as null; an absent one stays absent. */
function withKnownShape(freeze: Freeze): Freeze {
  if (hasKnownShape(freeze)) return freeze;
  const { kind, viewport, colorScheme } = freeze as RawShape;
  return {
    ...freeze,
    ...(kind === undefined ? {} : { kind: known(FREEZE_KINDS, kind) }),
    ...(viewport === undefined ? {} : { viewport: known(FREEZE_VIEWPORTS, viewport) }),
    ...(colorScheme === undefined ? {} : { colorScheme: known(FREEZE_COLOR_SCHEMES, colorScheme) }),
  };
}

/**
 * The manifest's `colorSchemes` (qits-2086): the known schemes it lists, in
 * {@link FREEZE_COLOR_SCHEMES}' order; undefined when it lists none (absent, not a list, empty or
 * only unknown ones), so a bundle without the option reads as it always did.
 */
function readColorSchemes(value: unknown): readonly FreezeColorScheme[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const schemes = FREEZE_COLOR_SCHEMES.filter((scheme) => value.includes(scheme));
  return schemes.length ? schemes : undefined;
}

const isOutboxEntry = (value: unknown): value is Record<string, unknown> & { operation: string } =>
  isObject(value) &&
  isString(value['operation']) &&
  OUTBOX_STATES.includes(value['state'] as OutboxState) &&
  (value['recordId'] === undefined || isStringOrNull(value['recordId'])) &&
  (value['currentVersion'] === undefined || isStringOrNull(value['currentVersion']));

const isCachedRead = (value: unknown): value is CachedRead =>
  isObject(value) && isString(value['operation']) && isString(value['cachedAt']);

/**
 * A freeze's `connectivity` as read (qits-2153): undefined when it is absent, null or malformed (not
 * an object, an unknown `network`, an `outbox` that is no list, a `cacheResources` or
 * `queueMutations` that is no list of strings), so the freeze counts as ONLINE. A malformed outbox or
 * cached entry is dropped; `cached` that is absent or no list reads as `[]`. An entry keeps its own
 * fields only: `recordId` (null when absent) and, on a CONFLICT, `currentVersion` (null when absent).
 */
function readConnectivity(value: unknown): FreezeConnectivity | undefined {
  if (!isObject(value)) return undefined;
  const { network, outbox, cacheResources, cached, queueMutations } = value;
  if (!FREEZE_NETWORKS.includes(network as FreezeNetwork)) return undefined;
  if (!Array.isArray(outbox) || !isStrings(cacheResources) || !isStrings(queueMutations)) {
    return undefined;
  }
  return {
    network: network as FreezeNetwork,
    outbox: outbox.filter(isOutboxEntry).map((entry): OutboxEntry => {
      const state = entry['state'] as OutboxState;
      const recordId = (entry['recordId'] as string | null | undefined) ?? null;
      const currentVersion = (entry['currentVersion'] as string | null | undefined) ?? null;
      return state === 'CONFLICT'
        ? { operation: entry.operation, state, recordId, currentVersion }
        : { operation: entry.operation, state, recordId };
    }),
    cacheResources: [...cacheResources],
    cached: Array.isArray(cached)
      ? cached.filter(isCachedRead).map(({ operation, cachedAt }) => ({ operation, cachedAt }))
      : [],
    queueMutations: [...queueMutations],
  };
}

/** The `outcomes` section as read (qits-2006): absent, `invalid`, or with its shape. */
function readOutcomes(value: unknown): ManifestOutcomes | 'invalid' | undefined {
  if (value === undefined) return undefined;
  if (!isObject(value)) return 'invalid';
  const { declared, fired } = value;
  if (!Array.isArray(declared) || !declared.every(isDeclared)) return 'invalid';
  if (!Array.isArray(fired) || !fired.every(isFired)) return 'invalid';
  return { declared, fired };
}

/**
 * `value` as a manifest when it has the manifest's shape (the fields above; others are ignored),
 * else null. The bundle is read as JSON, not through a schema, so this is the only check it gets.
 *
 * A freeze's indexes into `shared` (qits-5383) are expanded first, so the rules below see the lists.
 * The result has no `shared`, and `value` is not changed.
 *
 * The outcomes (qits-2006) never fail the manifest: a freeze without `triggers` is an older bundle's
 * and valid, and a malformed `outcomes` section or `triggers` list reads as `outcomes: 'invalid'`
 * (the malformed `triggers` dropped), so the routes still show.
 *
 * Neither do a freeze's `kind` and `viewport` (qits-2046), nor its `colorScheme` and the
 * manifest's `colorSchemes` (qits-2086): absent is an older bundle's (or one frozen without
 * schemes), a value this app does not know reads as null, and unknown schemes are dropped from
 * `colorSchemes` (which is left out when none is known).
 *
 * Nor do a freeze's `dataMarks` (qits-2144): a malformed entry is dropped, and anything but a list
 * reads as none (`[]`); absent stays absent.
 *
 * Nor does a freeze's `connectivity` (qits-2153, `readConnectivity`): a malformed one reads as
 * absent, a malformed outbox or cached entry is dropped. The manifest's `offline` is kept only as
 * `true`.
 */
export function asManifest(value: unknown): RoutesManifest | null {
  if (!isObject(value)) return null;
  const { routes, byRoute, shared } = value;
  if (!Array.isArray(routes) || !routes.every(isRoute)) return null;
  const listed = Array.isArray(value['freezes'])
    ? value['freezes'].map((freeze) => withSharedLists(freeze, shared))
    : value['freezes'];
  if (!Array.isArray(listed) || !listed.every(isFreeze)) return null;
  let freezes: readonly Freeze[] = listed.every(hasKnownShape)
    ? listed
    : listed.map(withKnownShape);
  if (
    !isObject(byRoute) ||
    !Object.values(byRoute).every((files) => Array.isArray(files) && files.every(isString))
  ) {
    return null;
  }
  let outcomes = readOutcomes(value['outcomes']);
  if (!freezes.every((freeze) => freeze.triggers === undefined || isStrings(freeze.triggers))) {
    outcomes = 'invalid';
    freezes = freezes.map(({ triggers: _dropped, ...freeze }) => freeze);
  }
  if (freezes.some((freeze) => freeze.dataMarks !== undefined)) {
    // Freezes may share one list (qits-5383): read each list once.
    const read = new Map<unknown, readonly DataMark[]>();
    freezes = freezes.map((freeze) => {
      if (freeze.dataMarks === undefined) return freeze;
      const dataMarks = read.get(freeze.dataMarks) ?? readDataMarks(freeze.dataMarks);
      read.set(freeze.dataMarks, dataMarks);
      return { ...freeze, dataMarks };
    });
  }
  if (freezes.some((freeze) => 'connectivity' in freeze)) {
    freezes = freezes.map((freeze) => {
      if (!('connectivity' in freeze)) return freeze;
      const { connectivity: raw, ...rest } = freeze;
      const connectivity = readConnectivity(raw);
      return connectivity ? { ...rest, connectivity } : rest;
    });
  }
  const colorSchemes = readColorSchemes(value['colorSchemes']);
  return {
    routes,
    freezes,
    byRoute: byRoute as RoutesManifest['byRoute'],
    ...(colorSchemes === undefined ? {} : { colorSchemes }),
    ...(outcomes === undefined ? {} : { outcomes }),
    ...(value['offline'] === true ? { offline: true as const } : {}),
  };
}

/**
 * What a tree row is: a route that can be shown, a redirect, the wildcard (`**`), or a path
 * segment no route sits at (an intermediate directory).
 */
export type TreeRowKind = 'route' | 'redirect' | 'wildcard' | 'segment';

/** One row of the route tree, in tree order. */
export interface TreeRow {
  /** Its last path segment; `/` for the root. */
  readonly segment: string;
  /** The full path it stands for (`''` for the root). */
  readonly fullPath: string;
  /** 0 for the root. */
  readonly depth: number;
  readonly kind: TreeRowKind;
  /** Where a redirect goes. */
  readonly redirectTo?: string;
  /**
   * How many states the route has: its freezes by name ({@link routeStates}), so a shot at three
   * widths counts once; 0 when `byRoute` has none.
   */
  readonly states: number;
  /**
   * The full paths of the routes that render nothing (qits-2076) folded into this row, other than
   * its own, in the manifest's order: addresses this row's route also answers. Absent when none.
   */
  readonly alsoAnswers?: readonly string[];
  /** Whether the row's route only forwards (qits-2076, the manifest's `forward`). Absent when not. */
  readonly forward?: true;
}

interface Node {
  readonly segment: string;
  readonly fullPath: string;
  /** Every route at this full path, with whether it is a layout (has children). */
  readonly routes: { readonly route: ManifestRoute; readonly layout: boolean }[];
  readonly children: Node[];
  /** The full paths of the routes that render nothing folded into this node (qits-2076). */
  readonly folded: string[];
}

/**
 * The manifest's routes as a tree of path segments, flattened in tree order (the manifest's order,
 * depth first). Routes that share a full path (a layout and its `''` child) are one row, and the
 * child decides what it is: the layout `projects/:slug/work` with a `''` child redirecting to
 * `in-progress` is a redirect. A segment no route sits at (`projects/:slug`'s `work/detail`) is a
 * row of kind `segment`. `**` is a `wildcard` row.
 *
 * A route that renders nothing (qits-2076, `rendersNothing`) has no row and decides nothing: it and
 * its children fold into the row of the nearest route above it that renders something, whose
 * `alsoAnswers` names every folded full path but its own. So the agent layout with a `''` and a
 * `:tab` child that render nothing is one `route` row, answering `…/agent/:tab` as well; the
 * folded `''` child never makes it a segment. That row's states count the freezes of the folded
 * addresses too ({@link routeStates}). A manifest without the field lays out as before.
 */
export function routeTree(manifest: RoutesManifest): readonly TreeRow[] {
  const root: Node = { segment: '/', fullPath: '', routes: [], children: [], folded: [] };
  const place = (route: ManifestRoute, owner: Node) => {
    if (route.rendersNothing) {
      if (route.fullPath !== owner.fullPath && !owner.folded.includes(route.fullPath)) {
        owner.folded.push(route.fullPath);
      }
      for (const child of route.children ?? []) place(child, owner);
      return;
    }
    let node = root;
    const segments = route.fullPath ? route.fullPath.split('/') : [];
    segments.forEach((segment, i) => {
      let child = node.children.find((c) => c.segment === segment);
      if (!child) {
        child = {
          segment,
          fullPath: segments.slice(0, i + 1).join('/'),
          routes: [],
          children: [],
          folded: [],
        };
        node.children.push(child);
      }
      node = child;
    });
    node.routes.push({ route, layout: !!route.children?.length });
    for (const child of route.children ?? []) place(child, node);
  };
  for (const route of manifest.routes) place(route, root);

  const byFile = freezesByFile(manifest);
  const rows: TreeRow[] = [];
  const walk = (node: Node, depth: number) => {
    const states = new Set(
      [node.fullPath, ...node.folded]
        .flatMap((path) => freezesOf(manifest, byFile, path))
        .map((freeze) => freeze.name),
    ).size;
    const folded = node.folded.length ? { alsoAnswers: [...node.folded] } : {};
    const shown = node.routes.find((r) => !r.layout)?.route ?? node.routes[0]?.route;
    if (!shown)
      rows.push({
        segment: node.segment,
        fullPath: node.fullPath,
        depth,
        kind: 'segment',
        states,
        ...folded,
      });
    else if (node.segment === '**') {
      rows.push({
        segment: node.segment,
        fullPath: node.fullPath,
        depth,
        kind: 'wildcard',
        states,
        ...folded,
      });
    } else if (shown.redirectTo !== undefined) {
      rows.push({
        segment: node.segment,
        fullPath: node.fullPath,
        depth,
        kind: 'redirect',
        redirectTo: shown.redirectTo,
        states,
        ...folded,
      });
    } else {
      rows.push({
        segment: node.segment,
        fullPath: node.fullPath,
        depth,
        kind: 'route',
        states,
        ...folded,
        ...(node.routes.some(({ route }) => route.forward) ? { forward: true as const } : {}),
      });
    }
    for (const child of node.children) walk(child, depth + 1);
  };
  walk(root, 0);
  return rows;
}

/** The route the builder opens on: the first route in tree order with states, else the first route. */
export function initialRoute(rows: readonly TreeRow[]): string | null {
  const routes = rows.filter((row) => row.kind === 'route');
  return (routes.find((row) => row.states > 0) ?? routes[0])?.fullPath ?? null;
}

/**
 * The `route` row that answers `fullPath` (qits-2076): the one at that full path, else the one a
 * route rendering nothing at that path folds into (`alsoAnswers`); undefined when no route row
 * does. `?route=…/agent/:tab` selects the agent route this way.
 */
export function answeringRow(rows: readonly TreeRow[], fullPath: string): TreeRow | undefined {
  const routes = rows.filter((row) => row.kind === 'route');
  return (
    routes.find((row) => row.fullPath === fullPath) ??
    routes.find((row) => row.alsoAnswers?.includes(fullPath))
  );
}

const freezesByFile = (manifest: RoutesManifest): ReadonlyMap<string, Freeze> =>
  new Map(manifest.freezes.map((freeze) => [freeze.file, freeze]));

/** The freezes `byRoute` names for `fullPath`, in its order; see {@link routeFreezes}. */
function freezesOf(
  manifest: RoutesManifest,
  byFile: ReadonlyMap<string, Freeze>,
  fullPath: string,
): Freeze[] {
  return (manifest.byRoute[fullPath] ?? []).map(
    (file): Freeze =>
      byFile.get(file) ?? {
        file,
        name: (file.split('/').pop() ?? file).replace(/\.html$/, ''),
        route: fullPath,
        records: [],
      },
  );
}

/**
 * The freezes of the route at `fullPath`, sorted by name, and those of the addresses its row also
 * answers (`also`, a row's `alsoAnswers`, qits-2076), each file once. A file `byRoute` names that
 * the freeze list does not is shown by its file name, with no calls.
 */
export function routeFreezes(
  manifest: RoutesManifest,
  fullPath: string,
  also: readonly string[] = [],
): readonly Freeze[] {
  const byFile = freezesByFile(manifest);
  const byName = (a: Freeze, b: Freeze) => a.name.localeCompare(b.name);
  if (!also.length) return freezesOf(manifest, byFile, fullPath).sort(byName);
  const freezes = new Map<string, Freeze>();
  for (const path of [fullPath, ...also]) {
    for (const freeze of freezesOf(manifest, byFile, path)) {
      if (!freezes.has(freeze.file)) freezes.set(freeze.file, freeze);
    }
  }
  return [...freezes.values()].sort(byName);
}

/**
 * One state of a route (qits-2047): its freezes sharing one `name`, one per width a route spec
 * shot it at (qits-2046), or the one freeze of a shot at the test's own viewport.
 */
export interface FreezeState {
  readonly name: string;
  /** The first kind its freezes give; null when none gives one. */
  readonly kind: FreezeKind | null;
  /** Its freezes, in the route's order (`byRoute`'s). */
  readonly freezes: readonly Freeze[];
}

/** Where a kind sorts: {@link FREEZE_KINDS}' order, a state without one last. */
const kindRank = (kind: FreezeKind | null) =>
  kind === null ? FREEZE_KINDS.length : FREEZE_KINDS.indexOf(kind);

/**
 * The states of the route at `fullPath` (qits-2047): its freezes ({@link routeFreezes}) grouped by
 * name, sorted by kind (DATA, NO_DATA, PENDING, ERROR, then the states without one) and by name
 * within a kind. A bundle without kinds keeps the order by name. `also` adds the freezes of the
 * addresses the route's row also answers (qits-2076).
 */
export function routeStates(
  manifest: RoutesManifest,
  fullPath: string,
  also: readonly string[] = [],
): readonly FreezeState[] {
  const byName = new Map<string, Freeze[]>();
  for (const freeze of routeFreezes(manifest, fullPath, also)) {
    const group = byName.get(freeze.name) ?? [];
    group.push(freeze);
    byName.set(freeze.name, group);
  }
  return [...byName.entries()]
    .map(([name, freezes]): FreezeState => ({
      name,
      kind: freezes.find((freeze) => freeze.kind)?.kind ?? null,
      freezes,
    }))
    .sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || a.name.localeCompare(b.name));
}

/**
 * The freeze `state` draws at `viewport` (qits-2047): the one shot at that width, else the one shot
 * at the test's own viewport, else the DESKTOP one, else its first. Among the freezes of the width
 * it lands on, the one in `scheme` (qits-2086) when there is one, else the first: a bundle without
 * schemes, or a shot that opted out of `scheme`, draws what it has.
 */
export function stateFreeze(
  state: FreezeState,
  viewport: FreezeViewport,
  scheme: FreezeColorScheme | null = null,
): Freeze {
  const at = (width: FreezeViewport | null) => {
    const freezes = state.freezes.filter((freeze) => (freeze.viewport ?? null) === width);
    return freezes.find((freeze) => (freeze.colorScheme ?? null) === scheme) ?? freezes[0];
  };
  return at(viewport) ?? at(null) ?? at('DESKTOP') ?? state.freezes[0];
}

/** Whether any freeze of the bundle was shot at a preset width (qits-2047). */
export const hasViewports = (manifest: RoutesManifest): boolean =>
  manifest.freezes.some((freeze) => !!freeze.viewport);

/**
 * The schemes the bundle's freezes can be drawn in (qits-2086), in {@link FREEZE_COLOR_SCHEMES}'
 * order: the manifest's `colorSchemes`, and any scheme a freeze names. Empty for a bundle frozen
 * without schemes, which then shows no Light / Dark switch.
 */
export const colorSchemesOf = (manifest: RoutesManifest): readonly FreezeColorScheme[] =>
  FREEZE_COLOR_SCHEMES.filter(
    (scheme) =>
      !!manifest.colorSchemes?.includes(scheme) ||
      manifest.freezes.some((freeze) => freeze.colorScheme === scheme),
  );

/** The network a freeze was shot on (qits-2153): its `connectivity`'s, ONLINE without one. */
export const freezeNetwork = (freeze: Freeze): FreezeNetwork =>
  freeze.connectivity?.network ?? 'ONLINE';

/**
 * The network a state was shot on (qits-2153): its first freeze with `connectivity`, ONLINE when
 * none has one (the library shoots every freeze of one name on one network).
 */
export const stateNetwork = (state: FreezeState): FreezeNetwork =>
  state.freezes.find((freeze) => freeze.connectivity)?.connectivity?.network ?? 'ONLINE';

/**
 * The shot a freeze is one scheme of (qits-2086): its file without the `-light` / `-dark` suffix the
 * library gives a schemed freeze, so the LIGHT and DARK freezes of one shot share it. A freeze
 * without a scheme is its own shot.
 */
export function freezeShot(freeze: Freeze): string {
  const suffix = freeze.colorScheme ? `-${freeze.colorScheme.toLowerCase()}.html` : null;
  return suffix && freeze.file.endsWith(suffix)
    ? `${freeze.file.slice(0, -suffix.length)}.html`
    : freeze.file;
}

/**
 * The calls one freeze answered (qits-2080): its `records`, once each, sorted by provider,
 * operationId and state. What the builder's Calls and states lists for the selected screenshot.
 */
export function freezeCalls(freeze: Freeze): readonly FreezeRecord[] {
  const calls = new Map<string, FreezeRecord>();
  for (const { provider, operationId, state } of freeze.records) {
    calls.set(JSON.stringify([provider, operationId, state]), { provider, operationId, state });
  }
  return [...calls.values()].sort(
    (a, b) =>
      a.provider.localeCompare(b.provider) ||
      a.operationId.localeCompare(b.operationId) ||
      a.state.localeCompare(b.state),
  );
}

/** A call's key among the {@link appWideCalls} (qits-2080): its provider and operationId. */
export const callKey = ({
  provider,
  operationId,
}: Pick<FreezeRecord, 'provider' | 'operationId'>) => JSON.stringify([provider, operationId]);

/** The fewest routes with freezes a bundle needs before any call counts as app-wide (qits-2080). */
export const APP_WIDE_MIN_ROUTES = 3;

/**
 * The calls the whole app makes (qits-2080), by {@link callKey}: a (provider, operationId) the
 * freezes of more than half of the routes with freezes record, in any state. A freeze without a
 * route (`route: null`, a shot outside a page spec) neither counts as a route nor records for one.
 * Exactly half is not app-wide. Empty below {@link APP_WIDE_MIN_ROUTES} routes with freezes, where
 * "most routes" would take a page's own calls for the shell's.
 */
export function appWideCalls(manifest: RoutesManifest): ReadonlySet<string> {
  const routesOf = new Map<string, Set<string>>();
  const routes = new Set<string>();
  for (const freeze of manifest.freezes) {
    if (freeze.route === null) continue;
    routes.add(freeze.route);
    for (const record of freeze.records) {
      const key = callKey(record);
      const of = routesOf.get(key) ?? new Set<string>();
      of.add(freeze.route);
      routesOf.set(key, of);
    }
  }
  if (routes.size < APP_WIDE_MIN_ROUTES) return new Set();
  return new Set([...routesOf].filter(([, of]) => of.size * 2 > routes.size).map(([key]) => key));
}

/**
 * The outcomes whose result `freeze` shows (qits-2080): the `<interaction>:<outcome>` of each fired
 * record whose `freeze` is its file, once each, in the manifest's order. None without readable
 * outcomes. A record links one scheme's freeze of a shot (the library links the first scheme it
 * took, qits-2083), so the other scheme's freeze of that shot shows its result too (qits-2086).
 */
export function freezeResults(manifest: RoutesManifest, freeze: Freeze): readonly string[] {
  const fired = outcomesOf(manifest)?.fired ?? [];
  const byFile = new Map(manifest.freezes.map((each) => [each.file, each]));
  const shot = freezeShot(freeze);
  const shows = (file: string | null) => {
    if (file === freeze.file) return true;
    const linked = file === null ? undefined : byFile.get(file);
    return !!linked && !!freeze.colorScheme && freezeShot(linked) === shot;
  };
  return [
    ...new Set(
      fired
        .filter((record) => shows(record.freeze))
        .map((record) => `${record.interaction}:${record.outcome}`),
    ),
  ];
}

/**
 * Where a link in a freeze leads (qits-1949): a route of the tree (`fullPath` as {@link routeTree}
 * has it, a redirect already followed), outside the app (another origin or scheme), nowhere in the
 * app (`path` matches no route, or only `**`), or the page it is on (a fragment or a query alone).
 */
export type LinkTarget =
  | { readonly kind: 'route'; readonly fullPath: string }
  | { readonly kind: 'outside' }
  | { readonly kind: 'unmatched'; readonly path: string }
  | { readonly kind: 'fragment' };

/** How many redirects {@link matchRoute} follows before it gives up on a loop. */
const MAX_REDIRECTS = 5;

/** A route a path ends on, the values its `:params` took, and the full path of its parent. */
interface Match {
  readonly route: ManifestRoute;
  readonly params: Readonly<Record<string, string>>;
  readonly parent: string;
}

const segmentsOf = (fullPath: string) => fullPath.split('/').filter((segment) => segment !== '');

/**
 * Binds `pattern`'s segments to the start of `path`'s: a literal matches itself, `:name` any one
 * segment, `**` the rest. The params and how many segments were consumed, or null.
 */
function bind(
  pattern: readonly string[],
  path: readonly string[],
): { params: Record<string, string>; consumed: number } | null {
  const params: Record<string, string> = {};
  for (let i = 0; i < pattern.length; i++) {
    const segment = pattern[i];
    if (segment === '**') return { params, consumed: path.length };
    if (i >= path.length) return null;
    if (segment.startsWith(':')) params[segment.slice(1)] = path[i];
    else if (segment !== path[i]) return null;
  }
  return { params, consumed: pattern.length };
}

/**
 * The first route `path` ends on, in Angular's order: config order, depth first. A layout takes
 * the path when its full path is a prefix and one of its children takes the whole of it; any other
 * route must take the whole path.
 */
function firstMatch(
  routes: readonly ManifestRoute[],
  path: readonly string[],
  parent: string,
): Match | null {
  for (const route of routes) {
    const bound = bind(segmentsOf(route.fullPath), path);
    if (!bound) continue;
    if (route.children?.length) {
      const inner = firstMatch(route.children, path, route.fullPath);
      if (inner) return { ...inner, params: { ...bound.params, ...inner.params } };
    } else if (bound.consumed === path.length) {
      return { route, params: bound.params, parent };
    }
  }
  return null;
}

/** `segment` decoded, or as it is when it is not valid percent-encoding. */
function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Where the link `href` leads in the app `manifest` describes. `href` is the attribute as written
 * (`getAttribute('href')`), never the resolved `anchor.href`: a `srcdoc` frame resolves against the
 * builder's own URL. A scheme or `//` is `outside`; a fragment or a query alone (or nothing) stays
 * on the page, `fragment`. Otherwise the query and fragment are dropped, the path split on `/` and
 * each segment decoded, and the routes walked as Angular walks them (`firstMatch`); a path without
 * a leading `/` is read from the root, as the app writes every link absolute.
 *
 * A redirect is followed: an absolute `redirectTo` (`/…`) from the root, any other from the full
 * path of the redirecting route's parent (the `''` child of `projects/:slug/work` goes to
 * `projects/:slug/work/in-progress`), its `:params` replaced by the values the link gave them, and
 * the result matched again, up to {@link MAX_REDIRECTS} times. Matching `**`, nothing, or too many
 * redirects is `unmatched`.
 */
export function matchRoute(manifest: RoutesManifest, href: string): LinkTarget {
  const raw = href.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) return { kind: 'outside' };
  const pathPart = raw.replace(/[?#].*$/s, '');
  if (pathPart === '') return { kind: 'fragment' };
  let path = segmentsOf(pathPart).map(decoded);
  const shown = `/${path.join('/')}`;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const match = firstMatch(manifest.routes, path, '');
    if (!match || segmentsOf(match.route.fullPath).includes('**')) {
      return { kind: 'unmatched', path: shown };
    }
    const redirectTo = match.route.redirectTo;
    if (redirectTo === undefined) return { kind: 'route', fullPath: match.route.fullPath };
    const target = redirectTo.startsWith('/') ? redirectTo : `${match.parent}/${redirectTo}`;
    path = segmentsOf(target).map((segment) =>
      segment.startsWith(':') ? (match.params[segment.slice(1)] ?? segment) : segment,
    );
  }
  return { kind: 'unmatched', path: shown };
}

/**
 * Whether the route pattern `route` (a fired record's or a freeze's; null for the root or outside the
 * route specs) is in the scope of the declared `entry` (qits-2006). Mirrors `inScope` in
 * `@qits/angular`'s `screenshots/outcomes.mjs` exactly: app-wide takes every route; a page its own
 * route, and the root page also null; a layout its route and the routes below it, and the root
 * layout every route and null.
 */
export function inOutcomeScope(
  entry: Pick<DeclaredOutcome, 'route' | 'global'>,
  route: string | null,
): boolean {
  if (entry.route === null) return true;
  if (!entry.global) return route === entry.route || (entry.route === '' && route === null);
  if (route === null) return entry.route === '';
  return entry.route === '' || route === entry.route || route.startsWith(`${entry.route}/`);
}

/** A test that fired an outcome (qits-2006). */
export interface OutcomeTest {
  readonly spec: string;
  readonly test: string;
}

/** A declared outcome joined with what the tests and the freezes show of it (qits-2006). */
export interface JoinedOutcome {
  /** Unique among the manifest's declarations: its scope, kind and `interaction:outcome`. */
  readonly key: string;
  /** `<interaction>:<outcome>`, the word its trigger's `data-qits-outcome` mark holds. */
  readonly mark: string;
  readonly declared: DeclaredOutcome;
  /** The tests that fired it in its scope, once each, in the manifest's order. */
  readonly reachedBy: readonly OutcomeTest[];
  /** For a stay, the freeze shot after the first fire that has one; else null. */
  readonly result: Freeze | null;
  /** The freezes in its scope whose `triggers` name it: the selected route's first, then by name. */
  readonly triggerFreezes: readonly Freeze[];
  /**
   * For an exit, where `to` leads (`matchRoute`, a redirect followed); null for a stay, a return and
   * an external, which lead to no route of the tree (their line is {@link outcomeLeads}).
   */
  readonly target: LinkTarget | null;
  /**
   * Whether a screenshot is asked to show its trigger: false for a `triggered: false` declaration
   * (qits-2044), which then has no "no screenshot shows its trigger" gap.
   */
  readonly triggered: boolean;
  /** Whether `@qits/angular` declares it (qits-2044): its `file` is the library's, not the app's. */
  readonly library: boolean;
}

/**
 * Where an outcome that has no route target leads, as a line (qits-2044): a return "returns to the
 * page it started from", an external "leaves the app for <to>". Null for an exit (its target says
 * it) and a stay (it stays).
 */
export function outcomeLeads(declared: Pick<DeclaredOutcome, 'kind' | 'to'>): string | null {
  if (declared.kind === 'returnTo') return 'returns to the page it started from';
  if (declared.kind === 'external') return `leaves the app for ${declared.to ?? 'another site'}`;
  return null;
}

/** `entry` joined with the manifest's fired records and freezes; `selected` sorts its freezes first. */
function joinOutcome(
  manifest: RoutesManifest,
  outcomes: ManifestOutcomes,
  entry: DeclaredOutcome,
  selected: string | null,
): JoinedOutcome {
  const mark = `${entry.interaction}:${entry.outcome}`;
  const fired = outcomes.fired.filter(
    (record) =>
      record.interaction === entry.interaction &&
      record.outcome === entry.outcome &&
      inOutcomeScope(entry, record.route),
  );
  const reachedBy = new Map<string, OutcomeTest>();
  for (const { spec, test } of fired) reachedBy.set(JSON.stringify([spec, test]), { spec, test });
  const byFile = new Map(manifest.freezes.map((freeze) => [freeze.file, freeze]));
  const shot = entry.kind === 'stay' ? fired.find((record) => record.freeze !== null) : undefined;
  const triggerFreezes = manifest.freezes
    .filter(
      (freeze) => inOutcomeScope(entry, freeze.route) && (freeze.triggers ?? []).includes(mark),
    )
    .sort(
      (a, b) =>
        Number(b.route === selected) - Number(a.route === selected) || a.name.localeCompare(b.name),
    );
  return {
    key: JSON.stringify([entry.route, entry.global, entry.kind, mark]),
    mark,
    declared: entry,
    reachedBy: [...reachedBy.values()],
    result: (shot?.freeze && byFile.get(shot.freeze)) || null,
    triggerFreezes,
    target:
      entry.kind !== 'exit'
        ? null
        : entry.to === null
          ? { kind: 'unmatched', path: '/' }
          : matchRoute(manifest, `/${entry.to.replace(/^\/+/, '')}`),
    triggered: entry.triggered !== false,
    library: entry.file.startsWith(LIBRARY_PREFIX),
  };
}

const byInteraction = (a: DeclaredOutcome, b: DeclaredOutcome) =>
  a.interaction.localeCompare(b.interaction) || a.outcome.localeCompare(b.outcome);

/** The manifest's outcomes when it has a readable section (qits-2006), else null. */
const outcomesOf = (manifest: RoutesManifest): ManifestOutcomes | null =>
  manifest.outcomes === undefined || manifest.outcomes === 'invalid' ? null : manifest.outcomes;

/**
 * The page outcomes (`global: false`) of the route at `fullPath`, sorted by interaction then
 * outcome, each joined with the tests that reach it, its result, the freezes that show its trigger
 * and its exit's target (qits-2006). None when the manifest has no readable outcomes.
 */
export function routeOutcomes(
  manifest: RoutesManifest,
  fullPath: string,
): readonly JoinedOutcome[] {
  const outcomes = outcomesOf(manifest);
  if (!outcomes) return [];
  return outcomes.declared
    .filter((entry) => !entry.global && entry.route === fullPath)
    .sort(byInteraction)
    .map((entry) => joinOutcome(manifest, outcomes, entry, fullPath));
}

/**
 * Where a forward (qits-2076, a route with `forward`) at `fullPath` goes: every exit declared on
 * that full path, a page's (`global: false`) and a layout's (`global: true` with `route` the full
 * path) alike, joined as {@link routeOutcomes} joins them, so each has its `target` (`matchRoute`,
 * a redirect followed). Sorted by interaction then outcome; none without readable outcomes.
 */
export function forwardExits(manifest: RoutesManifest, fullPath: string): readonly JoinedOutcome[] {
  const outcomes = outcomesOf(manifest);
  if (!outcomes) return [];
  return outcomes.declared
    .filter((entry) => entry.kind === 'exit' && entry.route === fullPath)
    .sort(byInteraction)
    .map((entry) => joinOutcome(manifest, outcomes, entry, fullPath));
}

/** A route's mark in the tree (qits-2045): its page outcomes, and how many of them are gaps. */
export interface OutcomeMark {
  readonly outcomes: number;
  /**
   * The outcomes no test reaches, or no freeze shows the trigger of; a `triggered: false` one
   * (qits-2044) is never a trigger gap.
   */
  readonly gaps: number;
}

/**
 * Each route's {@link OutcomeMark}, keyed by full path (qits-2045): its page outcomes as
 * `routeOutcomes` joins them, a gap being one no test reaches or no freeze shows. Shared outcomes are
 * not counted. Empty when the manifest has no readable outcomes.
 */
export function routeOutcomeMarks(manifest: RoutesManifest): ReadonlyMap<string, OutcomeMark> {
  const outcomes = outcomesOf(manifest);
  const marks = new Map<string, OutcomeMark>();
  if (!outcomes) return marks;
  for (const entry of outcomes.declared) {
    if (entry.global || entry.route === null || marks.has(entry.route)) continue;
    const joined = routeOutcomes(manifest, entry.route);
    marks.set(entry.route, {
      outcomes: joined.length,
      gaps: joined.filter(
        (o) => o.reachedBy.length === 0 || (o.triggered && o.triggerFreezes.length === 0),
      ).length,
    });
  }
  return marks;
}

/**
 * How far the app is in declaring outcomes (qits-2045): of the tree's `route` rows (`pages`), how
 * many have a page outcome (`declaring`).
 */
export function outcomeProgress(
  manifest: RoutesManifest,
  rows: readonly TreeRow[],
): { readonly declaring: number; readonly pages: number } {
  const marks = routeOutcomeMarks(manifest);
  const pages = rows.filter((row) => row.kind === 'route');
  return {
    declaring: pages.filter((row) => (marks.get(row.fullPath)?.outcomes ?? 0) > 0).length,
    pages: pages.length,
  };
}

/** The shared outcomes of one scope (qits-2006): app-wide (`route: null`) or a layout's route. */
export interface SharedOutcomeGroup {
  readonly route: string | null;
  readonly outcomes: readonly JoinedOutcome[];
}

/**
 * The shared outcomes (`global: true`: a layout's and app-wide), joined as `routeOutcomes` joins a
 * page's, grouped by scope: app-wide first, then each layout route by path, each sorted by
 * interaction then outcome (qits-2006). `selected` (the selected route) sorts its own freezes first
 * among each outcome's `triggerFreezes`. None when the manifest has no readable outcomes.
 */
export function sharedOutcomes(
  manifest: RoutesManifest,
  selected: string | null = null,
): readonly SharedOutcomeGroup[] {
  const outcomes = outcomesOf(manifest);
  if (!outcomes) return [];
  const groups = new Map<string | null, DeclaredOutcome[]>();
  for (const entry of outcomes.declared) {
    if (!entry.global) continue;
    const group = groups.get(entry.route) ?? [];
    group.push(entry);
    groups.set(entry.route, group);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === null ? -1 : b === null ? 1 : a.localeCompare(b)))
    .map(([route, entries]) => ({
      route,
      outcomes: entries
        .sort(byInteraction)
        .map((entry) => joinOutcome(manifest, outcomes, entry, selected)),
    }));
}

/**
 * A declared outcome as {@link routeOutcomes} joins it (qits-2049): with the tests that reach it and
 * the freezes that show its trigger, `selected` sorting its own freezes first. What the Outcomes
 * tab's sources hand the highlight. A manifest without readable outcomes joins it with nothing.
 */
export function joinedOutcome(
  manifest: RoutesManifest,
  entry: DeclaredOutcome,
  selected: string | null = null,
): JoinedOutcome {
  return joinOutcome(
    manifest,
    outcomesOf(manifest) ?? { declared: [], fired: [] },
    entry,
    selected,
  );
}

/** One route the reachability check looks at (qits-2049), with the exits that lead to it. */
export interface InboundRoute {
  readonly fullPath: string;
  /** Whether it is an entry point (`data: { qitsEntry: true }`), which needs no inbound exit. */
  readonly entry: boolean;
  /** The declared exits whose `to` is its full path, from any scope, in the manifest's order. */
  readonly inbound: readonly DeclaredOutcome[];
}

/** Whether a route row is unreachable (qits-2049): no exit leads to it and it is no entry point. */
export const unreachable = (row: InboundRoute): boolean => !row.inbound.length && !row.entry;

/**
 * Every route the reachability check of `@qits/angular`'s `outcomeGaps` looks at, with the exits
 * that lead to it (qits-2049). The routes checked are the manifest's (its `children` walked) that
 * have no children, no redirect and a path other than `**`: a parent's `''` child stands for the
 * parent. An inbound exit is a declared outcome of kind `exit` whose `to` is the route's full path
 * exactly, declared on a page, a layout or app-wide (the library's too); a stay, a return and an
 * external add none. Routes sharing a full path are one row, an entry when any of them is. The
 * unreachable ones ({@link unreachable}) come first, then the rest, each in the manifest's order.
 * With no readable outcomes every row has no inbound exit.
 */
export function inboundExits(manifest: RoutesManifest): readonly InboundRoute[] {
  const declared = outcomesOf(manifest)?.declared ?? [];
  const entries = new Map<string, boolean>();
  const walk = (routes: readonly ManifestRoute[]) => {
    for (const route of routes) {
      if (route.children?.length) walk(route.children);
      else if (route.redirectTo === undefined && route.path !== '**') {
        entries.set(route.fullPath, (entries.get(route.fullPath) ?? false) || route.entry === true);
      }
    }
  };
  walk(manifest.routes);
  const rows = [...entries].map(([fullPath, entry]): InboundRoute => ({
    fullPath,
    entry,
    inbound: declared.filter((d) => d.kind === 'exit' && d.to === fullPath),
  }));
  return [...rows.filter(unreachable), ...rows.filter((row) => !unreachable(row))];
}

/**
 * The outcomes that leave without a fixed target (qits-2049): the declared `returnTo` and
 * `external` ones, which lead to no route of the tree, so no route counts them as inbound. In the
 * manifest's order; none without readable outcomes.
 */
export function unfixedOutcomes(manifest: RoutesManifest): readonly DeclaredOutcome[] {
  return (outcomesOf(manifest)?.declared ?? []).filter(
    (d) => d.kind === 'returnTo' || d.kind === 'external',
  );
}

/** A CSS `url(...)` with its quote and reference. */
const CSS_URL = /url\(\s*(['"]?)([^'")]*)\1\s*\)/g;

/** An `src="…"` attribute (an image a freeze kept as one of its assets). */
const SRC_ATTRIBUTE = /\bsrc=(["'])([^"']*)\1/g;

/** The bundle path (`assets/<file>`) a relative reference points at, or undefined. */
export function assetOf(reference: string): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:/i.test(reference) || reference.startsWith('/')) return undefined;
  const match = /(?:^|\/)(assets\/.+)$/.exec(reference);
  return match?.[1];
}

/**
 * `html` (a freeze) with every relative reference to the bundle's `assets/<file>` replaced by that
 * asset's `data:` URL from `assets` (keyed by `assets/<file>`). A freeze names its fonts relative
 * to itself (`url("../../…/assets/inter-latin-400-normal.woff2")`); in a `srcdoc` frame that
 * resolves against this app, and the store wants a bearer the frame never sends, so the bytes go
 * in by value. A reference to an asset not in `assets` is left as it is.
 */
export function inlineAssets(html: string, assets: Readonly<Record<string, string>>): string {
  return html
    .replace(CSS_URL, (whole, _quote: string, reference: string) => {
      const data = assets[assetOf(reference) ?? ''];
      return data ? `url("${data}")` : whole;
    })
    .replace(SRC_ATTRIBUTE, (whole, quote: string, reference: string) => {
      const data = assets[assetOf(reference) ?? ''];
      return data ? `src=${quote}${data}${quote}` : whole;
    });
}
