// @ts-check
import tseslint from 'typescript-eslint';
import qits from '@qits/angular/eslint';
import emptyTextWaits from './scripts/eslint/empty-text-waits.mjs';
import failedReadSaysSo from './scripts/eslint/failed-read-says-so.mjs';

/**
 * The answers of `src/testing/browser/release-requests.ts` (qits-5158), beside the golden-master
 * readers the rule knows by name: qits-release's recordings, some with typed fields changed for a
 * case it does not record. Only these: a case moves to `goldenMaster(…)` once qits-release records it.
 */
const RELEASE_REQUEST_ANSWERS = [
  'failedAutomationAnswer',
  'movedSourceAnswer',
  'noFoldCommitsAnswer',
  'projectReleaseRequests',
  'releaseArtifactsAnswer',
  'releaseRequestAnswer',
  'repositoryReleaseRequests',
  'threadOnEarlierFoldAnswer',
  'threadsByAgentsAnswer',
];

/** The answers of `src/testing/browser/changed-screenshots.ts` (qits-5227), as those above. */
const CHANGED_SCREENSHOT_ANSWERS = [
  'changedScreenshotsAnswer',
  'pageSidesAnswer',
  'screenshotSidesAnswer',
];

/** The answers of `src/testing/browser/release-reports.ts` (qits-5227), as those above. */
const RELEASE_REPORT_ANSWERS = [
  'databaseChangesAnswer',
  'databaseDescriptionAnswer',
  'databaseTreeAnswer',
  'generatedCoverageAnswer',
  'manyContractChangesAnswer',
];

/**
 * The answers of `src/testing/browser/database-files.ts` (qits-5221): the database diagrams services
 * really publish, which no recording of qits-artifacts holds yet.
 */
const DATABASE_FILE_ANSWERS = [
  'databaseDiagramAnswer',
  'databaseEntityMapAnswer',
  'databaseIndexAnswer',
];

/**
 * The answer of `src/testing/browser/public-edge.ts` (qits-5261): typed by the contract, until
 * qits-deployments records `getPublicEdge`.
 */
const PUBLIC_EDGE_ANSWERS = ['publicEdgeAnswer'];

/**
 * The answers of `src/testing/browser/test-report.ts` (qits-5226): qits-githost's recorded tree and
 * file with a failed test's source put in, and qits-release's recorded report with no failure, which no
 * recording holds.
 */
const TEST_REPORT_ANSWERS = [
  'failedTestFileAnswer',
  'failedTestTreeAnswer',
  'passedReportAnswer',
  'passedTestsAnswer',
];

/**
 * The answer of `src/testing/browser/usage.ts` (qits-5539): qits-release's recorded use of a request
 * with ten points that differ, because a recording's instants are all the same.
 */
const USAGE_ANSWERS = ['usageAnswer'];

/**
 * The answers of `src/testing/browser/two-projects.ts` (qits-5892): one project's recorded rows, and
 * the same once more as another project's, until the pins hold the recordings of two projects.
 */
const TWO_PROJECTS_ANSWERS = [
  'mergedIdeasAnswer',
  'mergedRequestsAnswer',
  'mergedStepsAnswer',
  'mergedWorkAnswer',
];

/**
 * The answers of `src/testing/browser/service-moves.ts` (qits-5941): recorded ones of qits-deployments
 * and nodes-control that name one service, as no two recordings do.
 */
const SERVICE_MOVE_ANSWERS = ['deployedAsAnswer', 'movesOfAnswer', 'newCopyAnswer'];

/**
 * The answer of `src/testing/browser/recorded-work.ts` (qits-6079): qits-projects' recorded
 * `listWork` with holders set on epics or archived items, because the recorded golden masters have
 * `assignee: null` on epics and unassigned epics wait on Schedule rather than In Progress.
 */
const ASSIGNED_WORK_ANSWERS = ['assignedWorkAnswer'];

/**
 * The answers of `src/testing/browser/deployment-graph.ts` (qits-6077): recorded answers of
 * qits-deployments, nodes-control and qits-maintenance aligned onto the recorded project's slug and
 * repository names so the Project Deployments graph joins tiles, runtime data and Pact edges.
 */
const DEPLOYMENT_GRAPH_ANSWERS = [
  'deploymentGraphAppsAnswer',
  'deploymentGraphEmptyAppsAnswer',
  'deploymentGraphHomesAnswer',
  'deploymentGraphPactEdgesAnswer',
  'deploymentGraphServicesAnswer',
  'deploymentGraphTierAnswer',
];

/**
 * The answer of `src/testing/browser/search-results.ts` (qits-6187): the 4 confirmed logical-ID
 * entity kinds (`AGENT` worker, `WORKSPACE`, `NODE`, `TOGGLE`) not yet in `qits-search-goservice`'s
 * initial golden-master recording, so every `open-global-search` exit is shown and reached.
 */
const SEARCH_RESULTS_ANSWERS = ['searchRemainingKindsAnswer'];

export default tseslint.config(
  { ignores: ['dist/', '.angular/', 'src/app/api/', '.baselines/'] },
  { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } },
  ...qits.configs.recommended,
  {
    files: ['**/*.ts'],
    // EVENT_SOURCE and WEB_SOCKET are transport seams (a fake stream or socket that never
    // connects); EVENT_SOURCE's payloads still go through assertRecorded, and a socket's frames are
    // raw terminal text, which no golden master records. WIREGUARD_KEYS is the browser's key maker
    // (qits-2262), no backend's data: a spec fixes the keypair so its QR code is the same each run.
    rules: {
      // qits-2005: every navigation goes through a declared outcome; the library ships it as a
      // warning.
      'qits/navigation-through-outcomes': 'error',
      'qits/screenshot-kind': 'error',
      // qits-4751: the screenshot check finds a toggle by its state attribute.
      'qits/toggle-has-state': 'error',
      // qits-2086: colours come from @qits/ui-components' semantic tokens, never a palette step or a
      // literal.
      'qits/theme-colors': 'error',
      // qits-2075: a route's screenshot is a state of that route, so it shows the whole page; the
      // library ships it as a warning.
      'qits/page-screenshot-whole-page': 'error',
      // ANDROID_APP_FETCH (qits-4179): the public host's anonymous `latest.json`, a plain fetch that
      // no generated client or pact covers.
      'qits/browser-spec-data-from-golden-masters': [
        'error',
        {
          allowTokens: ['ANDROID_APP_FETCH', 'EVENT_SOURCE', 'WEB_SOCKET', 'WIREGUARD_KEYS'],
          goldenMaster: `[gG]olden_?[mM]aster|^(${[...RELEASE_REQUEST_ANSWERS, ...CHANGED_SCREENSHOT_ANSWERS, ...DATABASE_FILE_ANSWERS, ...PUBLIC_EDGE_ANSWERS, ...RELEASE_REPORT_ANSWERS, ...TEST_REPORT_ANSWERS, ...USAGE_ANSWERS, ...TWO_PROJECTS_ANSWERS, ...SERVICE_MOVE_ANSWERS, ...ASSIGNED_WORK_ANSWERS, ...DEPLOYMENT_GRAPH_ANSWERS, ...SEARCH_RESULTS_ANSWERS].join('|')})$`,
        },
      ],
      // The screenshot specs' app route helper sets every client up, as `app.config.ts` does
      // (qits-1997); it calls none of them.
      'qits/client-only-in-stores': [
        'error',
        {
          allow: ['src/app/app.config*.ts', 'src/main*.ts', 'src/testing/browser/app-route.ts'],
        },
      ],
    },
  },
  ...climbBans(),
  ...stalenessBans(),
  ...dataMarks(),
  {
    // qits-5076: a list's empty text never shows while it is loading or after a failed load.
    // qits-5567: a read that fails is said.
    files: ['src/app/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    plugins: {
      app: {
        rules: { 'empty-text-waits': emptyTextWaits, 'failed-read-says-so': failedReadSaysSo },
      },
    },
    rules: { 'app/empty-text-waits': 'error', 'app/failed-read-says-so': 'error' },
  },
);

/**
 * qits-2146: both rules now hold for the whole app. `qits/reads-through-resources` (a file reads
 * no store that calls a client) and `qits/data-through-fields` (every API value a component
 * renders sits under a `qitsField` inside a `qitsEntity` / `qitsEntityList`, which needs typed
 * linting to find the `input()`s holding API data) piloted on the Agents page (qits-2143); qits-2146
 * then moved every route over to them, group by group, until both applied app-wide. `app.config*.ts`
 * sets the generated clients up, as `client-only-in-stores` already allows, so
 * `qits/reads-through-resources` leaves it out (specs, `src/app/api/` and `*.operations.ts` are
 * exempt by the rule itself). What a component shows of data a root service holds for several
 * routes together is shared, not traced to one entity, so it stays a plain `data-qits-*` attribute
 * rather than a `qitsField`: the shell's `sourceMark` / `itemMark` and a crumb's `CrumbMarks`, a
 * docs file's `data-qits-source` (it binds no field), and the work board's
 * `core/work/work-marks.ts` marks over `SelectedWork`'s graph.
 */
function dataMarks() {
  return [
    {
      files: ['src/app/**/*.ts'],
      ignores: ['src/app/app.config*.ts'],
      rules: { 'qits/reads-through-resources': 'error' },
    },
    {
      files: ['src/app/**/*.ts'],
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      },
      rules: { 'qits/data-through-fields': 'error' },
    },
  ];
}

/**
 * qits-1270: platform state goes stale only through the one qits-events subscription
 * (`DomainEvents`, read through `refreshOn` in `src/app/core/events/`), never through a stream of
 * its own, a poll or a refresh timer. Outside `core/events/`, refuse each kind; a file named below
 * is allowed exactly the kinds it needs, each with its reason.
 */
function stalenessBans() {
  const where =
    'Platform state refreshes from DomainEvents (refreshOn, src/app/core/events/), never from a stream, poll or timer of its own (qits-1270).';
  /** Names a refresh calls: refresh*, reload*, load*, fetch*, poll*, tick*. */
  const refreshName = '/^(?:[Rr]efresh|[Rr]eload|[Ll]oad|[Ff]etch|[Pp]oll|[Tt]ick)/';
  const setTimeout =
    ":matches(CallExpression[callee.name='setTimeout'], CallExpression[callee.property.name='setTimeout'])";
  const kinds = {
    eventSource: [
      { selector: "Identifier[name='EventSource']", message: `No EventSource. ${where}` },
      {
        selector: "ImportSpecifier[imported.name='EVENT_SOURCE']",
        message: `No EVENT_SOURCE outside core/events. ${where}`,
      },
    ],
    interval: [
      {
        selector:
          ":matches(CallExpression[callee.name='setInterval'], CallExpression[callee.property.name='setInterval'])",
        message: `No setInterval. ${where}`,
      },
    ],
    rxjsTimers: [
      {
        selector:
          'ImportDeclaration[source.value=/^rxjs/] > ImportSpecifier[imported.name=/^(?:interval|timer)$/]',
        message: `No rxjs interval or timer. ${where}`,
      },
    ],
    refreshTimer: [
      {
        // A callback that calls a refresh: setTimeout(() => void this.refresh(), …).
        selector: `${setTimeout} > :matches(ArrowFunctionExpression, FunctionExpression):first-child :matches(CallExpression[callee.name=${refreshName}], CallExpression[callee.property.name=${refreshName}])`,
        message: `No refresh timer. ${where}`,
      },
      {
        // A refresh handed as the callback: setTimeout(this.refresh, …), setTimeout(load, …).
        selector: `${setTimeout} > :matches(Identifier[name=${refreshName}], MemberExpression[property.name=${refreshName}]):first-child`,
        message: `No refresh timer. ${where}`,
      },
    ],
  };
  const except = (files, ...allowed) => ({
    files,
    rules: {
      'no-restricted-syntax': [
        'error',
        ...Object.entries(kinds).flatMap(([kind, bans]) => (allowed.includes(kind) ? [] : bans)),
      ],
    },
  });
  return [
    except(['src/**/*.ts']),
    // The one stream, its transport and the refresh debounce live here.
    { files: ['src/app/core/events/**/*.ts'], rules: { 'no-restricted-syntax': 'off' } },
    // Specs and their fixtures fake the streams and drive the timers.
    { files: ['**/*.spec.ts', 'src/testing/**/*.ts'], rules: { 'no-restricted-syntax': 'off' } },
    // A container start's log: one process's own byte stream, not a domain event.
    except(['src/app/core/workspaces/process-log.ts'], 'eventSource'),
    // TEMPORARY (qits-1270): qits-workspaces' per-slot hint channel (`commands`, `prompt-draft`,
    // `files`), which no qits-events event replaces yet.
    except(['src/app/core/workspaces/workspace-hints.ts'], 'eventSource'),
    // TEMPORARY (qits-1270): the 3 s transcript poll (TRANSCRIPT_POLL_MS); the workspace daemon
    // offers no transcript stream.
    except(['src/app/routes/agents/[[]agentId]/chat/agent-chat.page.ts'], 'interval'),
  ];
}

/**
 * Reach core/, ui/, patterns/ and layout/ through their aliases ($core/…, $ui/…, $patterns/…,
 * $layout/…, see tsconfig.json), never by a relative climb. Everywhere: no relative path that names
 * one of the four. Inside them, also no climb that stays in the tree (`../platform/…` from core/auth/).
 */
function climbBans() {
  const message =
    'Import core/, ui/, patterns/ and layout/ through $core/, $ui/, $patterns/ or $layout/.';
  const named = {
    regex: '^\\.{1,2}/(?:\\.\\./)*(?:.*/)?(?:core|ui|patterns|layout)(?:/|$)',
    message,
  };
  const ban = (files, ...regexes) => ({
    files,
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [named, ...regexes.map((regex) => ({ regex, message }))] },
      ],
    },
  });
  return [
    ban(['src/**/*.ts']),
    // core/<domain>/x.ts: one `../` leaves the domain but stays in core.
    ban(['src/app/core/*/**/*.ts'], '^\\.\\./(?!\\.\\./)'),
    // patterns/<domain>/<component>/x.ts and ui/components/<component>/x.ts: one or two `../` stay.
    ban(
      ['src/app/patterns/*/*/**/*.ts', 'src/app/ui/*/*/**/*.ts'],
      '^\\.\\./(?:\\.\\./)?(?!\\.\\./)',
    ),
    // layout/<component>/x.ts: one `../` stays in layout.
    ban(['src/app/layout/*/**/*.ts'], '^\\.\\./(?!\\.\\./)'),
  ];
}
