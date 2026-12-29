import { statfsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { playwright, PlaywrightBrowserProvider } from '@vitest/browser-playwright';
import type { Browser } from 'playwright';
import type { Plugin } from 'vite';
import type { BrowserCommand } from 'vitest/node';
import { defineConfig } from 'vitest/config';
import { screenshotReferences } from '@qits/angular/screenshots';
import {
  goldenMasterRoutes,
  pactedGoldenMasters,
  type RouteLedgerCommand,
} from '@qits/angular/testing';
import {
  artifactsGoldenMasters,
  deploymentsGoldenMasters,
  egressGoldenMasters,
  eventsGoldenMasters,
  githostGoldenMasters,
  idpGoldenMasters,
  maintenanceGoldenMasters,
  networkAccessGoldenMasters,
  observabilityGoldenMasters,
  nodesGoldenMasters,
  orchestratorGoldenMasters,
  projectsGoldenMasters,
  releaseGoldenMasters,
  systemGoldenMasters,
  togglesGoldenMasters,
  workspaceDaemonGoldenMasters,
  workspacesGoldenMasters,
} from './src/testing/golden-masters';
import { mergedDoors } from './src/testing/merged-doors';
import { readAhead, readByTheCommands } from './src/testing/read-ahead';

/** The pact this app holds with `repository`, the provider whose golden masters a reader reads. */
const pactWith = (repository: string) => `pacts/qits-landing-app_${repository}.json`;

/**
 * Each provider's golden masters, as the browser screenshot tests may read them: only a (state,
 * operation) an interaction in the committed pact uses, so the provider verifies every body a
 * screenshot shows (`pactedGoldenMasters`).
 */
const READERS = {
  'qits-projects': pactedGoldenMasters(
    mergedDoors(projectsGoldenMasters),
    pactWith('qits-projects-goservice'),
  ),
  'qits-githost': pactedGoldenMasters(githostGoldenMasters, pactWith('qits-githost-goservice')),
  'qits-events': pactedGoldenMasters(eventsGoldenMasters, pactWith('qits-events-service')),
  'qits-maintenance': pactedGoldenMasters(
    maintenanceGoldenMasters,
    pactWith('qits-maintenance-service'),
  ),
  'qits-workspaces': pactedGoldenMasters(
    workspacesGoldenMasters,
    pactWith('qits-workspaces-goservice'),
  ),
  'qits-workspace-daemon': pactedGoldenMasters(
    workspaceDaemonGoldenMasters,
    pactWith('qits-workspace-daemon'),
  ),
  'qits-system': pactedGoldenMasters(systemGoldenMasters, pactWith('qits-system-goservice')),
  'qits-artifacts': pactedGoldenMasters(
    artifactsGoldenMasters,
    pactWith('qits-artifacts-goservice'),
  ),
  'qits-network-access': pactedGoldenMasters(
    networkAccessGoldenMasters,
    pactWith('qits-network-access-service'),
  ),
  'qits-observability': pactedGoldenMasters(
    observabilityGoldenMasters,
    pactWith('qits-observability-goservice'),
  ),
  'qits-deployments': pactedGoldenMasters(
    deploymentsGoldenMasters,
    pactWith('qits-deployments-goservice'),
  ),
  'qits-egress': pactedGoldenMasters(egressGoldenMasters, pactWith('qits-egress-service')),
  'qits-orchestrator': pactedGoldenMasters(
    orchestratorGoldenMasters,
    pactWith('qits-orchestrator-goservice'),
  ),
  'qits-toggles': pactedGoldenMasters(togglesGoldenMasters, pactWith('qits-toggles-service')),
  'qits-release': pactedGoldenMasters(
    mergedDoors(releaseGoldenMasters),
    pactWith('qits-release-service'),
  ),
  'nodes-control': pactedGoldenMasters(nodesGoldenMasters, pactWith('nodes-control-goservice')),
  // The one reader no pact of this app gates (qits-2044): the sign-in's code swap (`issueToken`)
  // is `@qits/angular`'s `QitsTokens` calling the idp through `QITS_SIGN_IN_FETCH`, not a store of
  // this app, and qits-idp records no authorization code issued to this app's client (`qits-spa`,
  // redirecting to `<origin>/auth/callback`), so a pact interaction could not match the request.
  // The callback page's browser spec answers the swap with the CLI's recorded token answer, whose
  // shape is the same for every public client. The Toggles rule editor's people (`listUserSubjects`,
  // qits-2725) are read through it too; that operation's states are the ones
  // `core/idp/user-subjects.operations.pact.spec.ts` pacts, once the pin records them.
  'qits-idp': idpGoldenMasters,
};

/**
 * The golden masters live in `node_modules` and are read with `node:fs`, which the browser cannot
 * use. So the reader runs here, on the Node side, and the browser asks for a body through the
 * `goldenMaster` command. Specs never call the command themselves: they use
 * `src/testing/browser/golden-master.ts`, which registers every body as a recording. The provider
 * is `qits-projects` unless named.
 */
const goldenMaster: BrowserCommand<
  [state: string, operationId: string, provider?: keyof typeof READERS]
> = (_context, state, operationId, provider = 'qits-projects') =>
  READERS[provider].body(state, operationId);

/**
 * `goldenMasterText`: as `goldenMaster`, the recorded body as text (`text`, qits-2058), for an
 * answer recorded as a file rather than JSON (a freeze's HTML). Specs use `goldenMasterText` of
 * `src/testing/browser/golden-master.ts`, which registers it as a recording.
 */
const goldenMasterText: BrowserCommand<
  [state: string, operationId: string, provider?: keyof typeof READERS]
> = (_context, state, operationId, provider = 'qits-projects') =>
  READERS[provider].text(state, operationId);

/**
 * `goldenMasterRoutes`: keeps the route ledger, `src/testing/browser/routes.json` (ticket qits-1946).
 * After each spec file, `setup.ts` sends what the golden-master guard noted, which recorded answer
 * the spec showed on which route. The command only stages it: at the end of the run, the ledger's
 * reporter (added by `ledger.plugin`, below) rewrites the section of each spec file that ran
 * completely, so a failed, skipped or filtered file keeps its section (ticket qits-1966). The pact
 * specs read the ledger (`src/testing/golden-masters.ts`), so every interaction names the routes it
 * happens on (`qits-trigger.route`). The root is this file's directory, so the sections are keyed by the spec's
 * path in this repository (`src/app/routes/…`) whatever directory the run starts in.
 *
 * Only a page spec's routes are kept: it opens the app's own routes at its page's URL
 * (`openRoute`, qits-1997). A layout spec's pages are page specs' already, and a pattern spec
 * mounts a stand-in route of its own (`projects/:slug/:view/:qualifiedId`) that no user ever opens,
 * so their sections stay empty.
 */
const ledger = goldenMasterRoutes(
  'src/testing/browser/routes.json',
  fileURLToPath(new URL('.', import.meta.url)),
);
const PAGE_SPEC = /\.page\.browser\.spec\.ts$/;
const routes: RouteLedgerCommand = (context, records) =>
  ledger(context, PAGE_SPEC.test(context.testPath ?? '') ? records : []);

/**
 * `parkPointer`: moves the mouse off the page, just past its top-left corner, so no element is
 * hovered. The pointer otherwise stays where the previous test clicked, and over a card it draws a
 * hover ring into the next screenshot.
 *
 * Off the page, not onto its corner (ticket qits-2065): the test page's (0, 0) is the top-left of
 * every fixture, so a pointer parked there sits on the component under test. Chromium applies the
 * hover of content that appears under a still pointer on a later frame, so the hover ring was in
 * the screenshot on a quiet machine and missing on a busy one. With nothing under the pointer,
 * there is no hover to come late.
 */
const parkPointer: BrowserCommand<[]> = async (context) => {
  if (context.provider.name !== 'playwright') return;
  // The Playwright provider gives the command the test's page.
  await (
    context as unknown as { page: { mouse: { move(x: number, y: number): Promise<void> } } }
  ).page.mouse.move(-1, -1);
};

/** The Playwright side of a command's context, as far as the pointer commands use it. */
type PlaywrightContext = {
  page: {
    mouse: {
      move(x: number, y: number, options?: { steps?: number }): Promise<void>;
      down(): Promise<void>;
      up(): Promise<void>;
    };
    context(): { newCDPSession(page: unknown): Promise<CdpSession> };
  };
  frame(): Promise<{
    frameElement(): Promise<{
      boundingBox(): Promise<{ x: number; y: number; width: number } | null>;
    }>;
    evaluate<T>(fn: () => T): Promise<T>;
  }>;
};

type CdpSession = { send(method: string, params?: object): Promise<unknown> };

/**
 * The point (`x`, `y`) of the test page's own viewport (CSS px) on Playwright's page. The test page
 * is an iframe of Vitest's own page, so the point is shifted (and scaled) by where that iframe sits.
 */
async function onPage(playwright: PlaywrightContext, x: number, y: number) {
  const frame = await playwright.frame();
  const box = await (await frame.frameElement()).boundingBox();
  const width = await frame.evaluate(() => window.innerWidth);
  const scale = box && width ? box.width / width : 1;
  return { x: (box?.x ?? 0) + x * scale, y: (box?.y ?? 0) + y * scale };
}

/**
 * `mouse`: one real, trusted mouse step from Playwright at (`x`, `y`) in the test page's own
 * viewport (CSS px): `move` there (in `steps` intermediate moves, 1 unless given), or move there
 * and press (`down`) or release (`up`) the left button. Synthetic `PointerEvent`s cannot set a
 * pointer capture, so a drag spec needs these.
 */
const mouse: BrowserCommand<
  [action: 'move' | 'down' | 'up', x: number, y: number, steps?: number]
> = async (context, action, x, y, steps = 1) => {
  if (context.provider.name !== 'playwright') return;
  const playwright = context as unknown as PlaywrightContext;
  const at = await onPage(playwright, x, y);
  const pointer = playwright.page.mouse;
  await pointer.move(at.x, at.y, { steps });
  if (action === 'down') await pointer.down();
  if (action === 'up') await pointer.up();
};

/** Each page's DevTools session, and where its one finger is (page px), while it is down. */
const touchSessions = new WeakMap<object, { cdp: CdpSession; at?: { x: number; y: number } }>();

/**
 * `touch`: one real, trusted touch step with one finger at (`x`, `y`) in the test page's own
 * viewport (CSS px), through Chromium's DevTools protocol (`Input.dispatchTouchEvent`), which
 * Playwright's own touchscreen cannot do short of a tap: `down` puts the finger there, `move`
 * slides it there in `steps` moves (1 unless given), `up` lifts it there, and `cancel` has the
 * browser abandon the touch (a `pointercancel`). The page sees `pointerType` `touch` events it
 * can capture, as from a phone.
 */
const touch: BrowserCommand<
  [action: 'down' | 'move' | 'up' | 'cancel', x: number, y: number, steps?: number]
> = async (context, action, x, y, steps = 1) => {
  if (context.provider.name !== 'playwright') return;
  const playwright = context as unknown as PlaywrightContext;
  let session = touchSessions.get(playwright.page);
  if (!session) {
    session = { cdp: await playwright.page.context().newCDPSession(playwright.page) };
    touchSessions.set(playwright.page, session);
  }
  const at = await onPage(playwright, x, y);
  const send = (type: string, points: { x: number; y: number }[]) =>
    session.cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((point) => ({ ...point, id: 1, radiusX: 1, radiusY: 1, force: 1 })),
    });
  if (action === 'down') {
    await send('touchStart', [at]);
    session.at = at;
    return;
  }
  const from = session.at;
  if (!from) return;
  if (action === 'cancel') {
    await send('touchCancel', []);
    session.at = undefined;
    return;
  }
  for (let i = 1; i <= steps; i++) {
    const point = {
      x: from.x + ((at.x - from.x) * i) / steps,
      y: from.y + ((at.y - from.y) * i) / steps,
    };
    if (point.x !== session.at?.x || point.y !== session.at?.y) await send('touchMove', [point]);
    session.at = point;
  }
  if (action === 'up') {
    await send('touchEnd', []);
    session.at = undefined;
  }
};

/**
 * `stubFigure`: answers every request matching `pattern` (a Playwright URL glob) with a plain grey
 * 480x160 SVG, from Playwright, without touching the network. An image a page loads from a backend
 * (an epic's dossier figure, whose bytes no golden master records) then shows the same pixels on
 * every run. Asking again for the same pattern replaces the earlier stub.
 */
const FIGURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="160"><rect width="480" height="160" fill="#d1d5db"/></svg>';
const stubFigure: BrowserCommand<[pattern: string]> = async (context, pattern) => {
  if (context.provider.name !== 'playwright') return;
  type Route = { fulfill(response: { contentType: string; body: string }): Promise<void> };
  const playwrightPage = (
    context as unknown as {
      page: {
        unroute(url: string): Promise<void>;
        route(url: string, handler: (route: Route) => Promise<void>): Promise<void>;
      };
    }
  ).page;
  await playwrightPage.unroute(pattern);
  await playwrightPage.route(pattern, (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: FIGURE }),
  );
};

/**
 * Chromium's flags for the screenshot tests.
 *
 * - `--disable-partial-raster`: by default Chromium re-rasters only the invalidated part of a tile,
 *   and the antialiased edge of a rounded corner drawn that way can come out one colour step off the
 *   whole-tile result (seen on the cards: 2 to 5 pixels, one step in one channel). What gets
 *   invalidated first changes from run to run, so the same page gave different pixels. Rastering
 *   whole tiles every time makes it the same pixels.
 * - `--js-flags=--max-old-space-size=384`: a page runs many spec files, and its heap grew to 600 MB
 *   and more before Chromium collected it (qits-5204). With the limit it is collected sooner, which
 *   leaves room for more pages in the memory the release step gets.
 */
const CHROMIUM_FLAGS = ['--disable-partial-raster', '--js-flags=--max-old-space-size=384'];

/**
 * Whether Chromium may keep the memory its processes share in RAM (`/dev/shm`), qits-5317.
 *
 * Playwright has it use files in `/tmp` (`--disable-dev-shm-usage`), since a container has 64 MB of
 * `/dev/shm` unless told otherwise, and three pages need more. Every tile and picture then waits for
 * the machine's disk: beside other builds the pages stood still for seconds and tests reached their
 * limits. The release containers have 1 GB; with less than half of that the files stay in `/tmp`.
 */
const sharedMemoryInRam = (): boolean => {
  try {
    const { blocks, bsize } = statfsSync('/dev/shm');
    return blocks * bsize >= 512 * 1024 * 1024;
  } catch {
    return false; // No /dev/shm: not Linux.
  }
};

/**
 * Vitest's Playwright provider, with a browser of its own for every page (ticket qits-5204). Vitest
 * opens all pages in one browser, which draws them and takes their pictures one after the other: a
 * picture took twice as long with four pages as with one. With a browser each it takes as long as
 * alone.
 */
class BrowserPerPage extends PlaywrightBrowserProvider {
  private readonly others: Browser[] = [];
  private opened: Promise<void> = Promise.resolve();

  /** One page after the other: the provider launches a browser whenever it holds none. */
  override openPage(...page: Parameters<PlaywrightBrowserProvider['openPage']>): Promise<void> {
    this.opened = this.opened.then(() => {
      if (this.browser) this.others.push(this.browser);
      this.browser = null;
      return super.openPage(...page);
    });
    return this.opened;
  }

  override async close(): Promise<void> {
    await super.close();
    await Promise.all(this.others.map((browser) => browser.close()));
  }
}

/**
 * Puts {@link CHROMIUM_FLAGS} and {@link BrowserPerPage} in place. From a plugin because the Angular
 * builder makes the provider itself: a `browser.provider` in this file is merged into the config,
 * but the browser is launched by the builder's provider, with the builder's options.
 * `configureVitest` runs before any browser starts, so swapping the provider there is what reaches
 * the launch.
 */
const chromium: Plugin = {
  name: 'qits:chromium',
  configureVitest({ project }) {
    const browser = project.config.browser;
    if (browser.provider?.name !== 'playwright') return;
    const options = {
      ...(browser.provider.options as Parameters<typeof playwright>[0]),
      launchOptions: {
        args: CHROMIUM_FLAGS,
        ...(sharedMemoryInRam() ? { ignoreDefaultArgs: ['--disable-dev-shm-usage'] } : {}),
      },
    };
    browser.provider = {
      ...playwright(options),
      providerFactory: (of) => new BrowserPerPage(of, options),
    };
  },
};

/**
 * Reads what the browser commands read during the tests once, before the first browser starts (ticket
 * qits-5541). One Node process answers all three pages, and the commands read synchronously: a picture's
 * and a freeze's reference (twelve files a test, each read once and so never in memory yet), a golden
 * master, a pact. While one read waited for a busy disk, all three pages stood still. In step 517692
 * the tests took 5.7 times as long in the ten seconds in which the container waited for the disk 59%
 * of the time, with one core of four in use, and three pictures reached their 4 s.
 */
const inMemory: Plugin = {
  name: 'qits:read-ahead',
  async configureVitest() {
    await readAhead(readByTheCommands(fileURLToPath(new URL('.', import.meta.url))));
  },
};

export default defineConfig({
  // inMemory: reads the references, pacts and golden masters before the tests (see above).
  // screenshotReferences: records the reference screenshots each spec asks for, so
  // `qits-angular screenshots --check` (after the run, in `test:browser`) finds the ones no test uses.
  // `freezes`: writes every passing screenshot as HTML to src/testing/browser/freezes/ (qits-1947; gitignored, committed as references under .baselines/, qits-3013),
  // naming the route only for the page specs (`*.page.browser.spec.ts`), as the route ledger does.
  // `refs`: a screenshot whose file was never downloaded is matched by the hash in its `.baselines/` reference (qits-3418), so CI renders without pulling.
  // ledger.plugin: writes the route ledger at the end of the run (see `goldenMasterRoutes` above).
  plugins: [
    chromium,
    inMemory,
    screenshotReferences({ freezes: true, refs: '.baselines' }),
    ledger.plugin,
  ],
  test: {
    // Vitest 5 moved the default to .vitest/attachments; keep the ignored path the docs name.
    attachmentsDir: '.vitest-attachments',
    // Browser pages run spec files side by side (qits-5204), each one file at a time
    // (`isolate: false` shares it between files) and with a browser of its own (`BrowserPerPage`).
    // More pages finish sooner and slow each test down, and a test has 5 s. On twelve-core CI
    // nodes (`ws-proof`, `qits-laptop`), three concurrent browsers starved each other under host
    // load and missed the 4 s `expect.poll` window (qits-5855), so cap to two workers on hosts with
    // at most 12 cores while keeping three on 24-core workstations. The workspace image sets
    // VITEST_MAX_WORKERS, which wins over this.
    maxWorkers: availableParallelism() <= 12 ? 2 : 3,
    // Vitest gives `expect.poll` and `expect.element` one second, which a busy node exceeds now and
    // then: one late image failed a whole release run (qits-4748). A pass takes no longer.
    // A test takes at most about 2 s (qits-5204). One that needs this limit is broken, or waits for
    // a real clock: move the clock instead (`movableClock()`, `src/testing/browser/clock.ts`).
    testTimeout: 5_000,
    expect: { poll: { timeout: 4_000 } },
    browser: {
      commands: {
        goldenMaster,
        goldenMasterText,
        goldenMasterRoutes: routes,
        parkPointer,
        mouse,
        touch,
        stubFigure,
      },
      // Vitest 5 made text locators exact by default. The specs locate by substring, as in vitest 4.
      locators: { exact: false },
      // No screenshot of every failed test: __screenshots__/ holds only the reference screenshots (gitignored, pulled from the blob store, qits-3013). A
      // reference that does not match writes its actual and diff images to .vitest-attachments/.
      screenshotFailures: false,
      expect: {
        toMatchScreenshot: {
          // Any changed pixel is a failure. The renderer is pinned (CI image), so there is no noise to
          // forgive; a tolerance would let small colour changes pass unnoticed.
          comparatorName: 'pixelmatch',
          comparatorOptions: { threshold: 0, allowedMismatchedPixelRatio: 0 },
        },
      },
    },
  },
});
