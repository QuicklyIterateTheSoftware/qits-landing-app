import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { EVENT_SOURCE, REOPEN_DEBOUNCE_MS } from '$core/events/domain-events';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import { formatInstant } from '$core/release-requests/release-request-model';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { movableClock } from '../../../../testing/browser/clock';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';

const RELEASE = 'qits-release';
const KEY = 'a generated android signing key';
const NO_KEY = 'no signing key';

const KEY_URL = '/release/api/signing-keys/android';
const EXPORT_URL = '/release/api/signing-keys/android/export';
const PATH = '/system/signing-keys';

/** The event stream the app opens, fed by hand. */
interface FakeStream {
  onmessage: ((message: { data: string }) => void) | null;
  onerror: (() => void) | null;
  readyState: number;
  close(): void;
}

/**
 * Screenshots of the System section's Signing keys page (qits-4182) inside the shell
 * (`openRoute`), with no project open, its one read (`getSigningKey`) answered with qits-release's
 * recordings: "a generated android signing key" (`key`: its fingerprint `02:FE:EF:64:…`, Generated,
 * by `a-person`) and "no signing key" (a 404, a status only: `none`). A read still open (`loading`)
 * and a 503 (`unavailable`) are statuses only, as is a 403.
 *
 * Both states and both writes are shown: Generate's dialog (`generate-asked`), taken back
 * (`generate-withdrawn`), confirmed with the recorded 201 of "no signing key" and the key read again
 * from "a generated android signing key" (`generated`), and refused with a 503
 * `sealing-key-missing` (`sealing-key-missing`; no recording holds one, so the answer is a status
 * with the door's documented body, which an error answer may carry). Export's dialog
 * (`export-asked`), its confirmation typed (`export-confirmed`), closed (`export-closed`), the
 * recorded export saving both files (`exported`, the anchors' clicks caught so nothing is
 * downloaded), and a refused export said in the dialog (`export-refused`).
 *
 * Its outcomes (epic qits-2000) are each reached: `ask-generate-signing-key` asked and withdrawn,
 * `generate-signing-key` generated and refused, `ask-export-signing-key` opened and closed,
 * `export-signing-key` saved and refused. The shell's are shot once (`shootShellMenus`). The live
 * stream (`EVENT_SOURCE`) is fed a `SigningKeyCreated` by hand, after which the page reads the key
 * again.
 */
describe('SystemSigningKeysPage (screenshots)', () => {
  let http: HttpTestingController;
  let streams: FakeStream[];
  let saved: string[];

  beforeEach(() => {
    streams = [];
    saved = [];
    TestBed.configureTestingModule({
      providers: [
        provideAppRoute(),
        {
          provide: EVENT_SOURCE,
          useValue: () => {
            const stream: FakeStream = {
              onmessage: null,
              onerror: null,
              readyState: 1,
              close: () => {},
            };
            streams.push(stream);
            return stream;
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    // A saved file is an anchor's click on an object URL; caught here, so nothing is downloaded.
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    http.verify();
    await page.viewport(800, 600);
  });

  /** Opens the page, its read still open. */
  async function open(): Promise<OpenedRoute> {
    await page.viewport(1140, 900);
    return openRoute(PATH);
  }

  /** The open read of the key. */
  const read = (): TestRequest =>
    http.expectOne((request) => request.method === 'GET' && request.url === KEY_URL);

  /** Answers the read from `state`: the recorded key, or the recorded 404 as a status. */
  async function answer(opened: OpenedRoute, state: string) {
    if (state === NO_KEY) read().flush(null, { status: 404, statusText: 'Not Found' });
    else read().flush(await goldenMaster(state, 'getSigningKey', RELEASE));
    await opened.settled();
  }

  /** The page, answered from `state`. */
  async function render(state: string) {
    const opened = await open();
    await answer(opened, state);
    return { opened, view: page.elementLocator(opened.page) };
  }

  /** The shell's host, as a screenshot shows it. */
  const frame = (opened: OpenedRoute) => page.elementLocator(opened.frame);

  /** The outcomes the test reached, as their marks name them. */
  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  /** The open dialog. */
  const dialog = (opened: OpenedRoute) => {
    const element = opened.page.querySelector<HTMLDialogElement>('dialog');
    if (!element) throw new Error('no dialog is open');
    return page.elementLocator(element);
  };

  /** Opens Export's dialog and types `typed` into its confirmation. */
  async function askExport(opened: OpenedRoute, typed: string) {
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Export…' }).click();
    await opened.settled();
    await userEvent.fill(dialog(opened).getByRole('textbox'), typed);
    await opened.settled();
  }

  it.each(['key', 'shell menus'])(
    'show-signing-key: shows the stored key, its fingerprint, source, created at and by (%s)',
    async (picture) => {
      const { opened, view } = await render(KEY);
      const key = await goldenMaster<{ certificateSha256: string; createdAt: string }>(
        KEY,
        'getSigningKey',
        RELEASE,
      );
      await expect
        .element(view.getByRole('heading', { name: 'Signing keys', exact: true }))
        .toBeVisible();
      const facts = view.getByRole('definition').elements();
      expect(facts.map((fact) => fact.textContent?.trim())).toEqual([
        key.certificateSha256,
        'Generated',
        formatInstant(key.createdAt),
        'a-person',
      ]);
      await expect.element(view).toMatchTextContent('Every export is recorded');
      // With a key: Export, never Generate.
      await expect.element(view.getByRole('button', { name: 'Export…' })).toBeVisible();
      expect(view.getByRole('button', { name: 'Generate…' }).elements()).toHaveLength(0);
      // The root sidebar's System stays current below the section, Signing keys below it the page.
      const navigation = frame(opened).getByRole('navigation', { name: 'qits' });
      await expect
        .element(navigation.getByRole('link', { name: 'System', exact: true }))
        .toHaveAttribute('aria-current', 'true');
      await expect
        .element(navigation.getByRole('link', { name: 'Signing keys', exact: true }))
        .toHaveAttribute('aria-current', 'page');
      if (picture === 'key') {
        await expect.element(frame(opened)).toMatchScreenshot('key', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'signing-keys');
      }
    },
  );

  it('show-signing-key: says there is no signing key yet, and offers Generate only then', async () => {
    const { opened, view } = await render(NO_KEY);
    await expect.element(view.getByRole('status')).toMatchTextContent('No signing key yet.');
    await expect.element(view.getByRole('button', { name: 'Generate…' })).toBeVisible();
    expect(view.getByRole('button', { name: 'Export…' }).elements()).toHaveLength(0);
    await expect.element(frame(opened)).toMatchScreenshot('none', { kind: 'NO_DATA' });
  });

  it.each(['loading', 'unavailable'])(
    'marks the page as loading, then says the key could not be read, with Retry (%s)',
    async (picture) => {
      const opened = await open();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' })).toBeVisible();
      if (picture === 'loading') {
        await expect.element(frame(opened)).toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      read().flush(null, { status: 503, statusText: 'Service Unavailable' });
      await opened.settled();
      await expect.element(view).toMatchTextContent('The signing key could not be read.');
      if (picture === 'unavailable') {
        await expect.element(frame(opened)).toMatchScreenshot('unavailable', { kind: 'ERROR' });
      }
      await view.getByRole('button', { name: 'Retry' }).click();
      await opened.idle();
      await answer(opened, NO_KEY);
      await expect.element(view.getByRole('status')).toMatchTextContent('No signing key yet.');
    },
  );

  it('says reading the key needs a read role on a 403', async () => {
    const opened = await open();
    read().flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect
      .element(view.getByRole('alert'))
      .toMatchTextContent('Reading the signing key needs an admin role');
    expect(view.getByRole('button', { name: 'Generate…' }).elements()).toHaveLength(0);
  });

  it.each(['generate-asked', 'generate-withdrawn'])(
    'ask-generate-signing-key asked, withdrawn: Generate asks first, Cancel takes it back (%s)',
    async (picture) => {
      const { opened, view } = await render(NO_KEY);
      await view.getByRole('button', { name: 'Generate…' }).click();
      await opened.settled();
      await expect
        .element(dialog(opened).getByRole('heading', { name: 'Generate the Android signing key?' }))
        .toBeVisible();
      await expect.element(dialog(opened)).toMatchTextContent('never replaced');
      if (picture === 'generate-asked') {
        await expect
          .element(frame(opened))
          .toMatchScreenshot('generate-asked', { kind: 'NO_DATA' });
      }
      await dialog(opened).getByRole('button', { name: 'Cancel' }).click();
      await opened.settled();
      expect(reached()).toEqual([
        'ask-generate-signing-key:asked',
        'ask-generate-signing-key:withdrawn',
      ]);
      expect(opened.page.querySelector('dialog')).toBeNull();
      http.expectNone((request) => request.method === 'POST');
      if (picture === 'generate-withdrawn') {
        await expect
          .element(frame(opened))
          .toMatchScreenshot('generate-withdrawn', { kind: 'NO_DATA' });
      }
    },
  );

  it('ask-generate-signing-key withdrawn: Escape takes the question back too', async () => {
    const { opened, view } = await render(NO_KEY);
    await view.getByRole('button', { name: 'Generate…' }).click();
    await opened.settled();
    await userEvent.keyboard('{Escape}');
    await opened.settled();
    expect(reached()).toEqual([
      'ask-generate-signing-key:asked',
      'ask-generate-signing-key:withdrawn',
    ]);
    expect(opened.page.querySelector('dialog')).toBeNull();
    http.expectNone((request) => request.method === 'POST');
  });

  it('generate-signing-key generated: the confirmed Generate makes the key and shows it', async () => {
    const { opened, view } = await render(NO_KEY);
    await view.getByRole('button', { name: 'Generate…' }).click();
    await opened.settled();
    await dialog(opened).getByRole('button', { name: 'Generate', exact: true }).click();
    await opened.settled();
    http
      .expectOne((request) => request.method === 'POST' && request.url === KEY_URL)
      .flush(await goldenMaster(NO_KEY, 'createSigningKey', RELEASE), {
        status: 201,
        statusText: 'Created',
      });
    await opened.settled();
    // The key read again: after a generate the platform is "a generated android signing key".
    await answer(opened, KEY);
    expect(reached()).toEqual(['ask-generate-signing-key:asked', 'generate-signing-key:generated']);
    expect(opened.page.querySelector('dialog')).toBeNull();
    const created = await goldenMaster<{ certificateSha256: string }>(
      NO_KEY,
      'createSigningKey',
      RELEASE,
    );
    await expect.element(view).toMatchTextContent(created.certificateSha256);
    expect(view.getByRole('button', { name: 'Generate…' }).elements()).toHaveLength(0);
    await expect.element(frame(opened)).toMatchScreenshot('generated', { kind: 'DATA' });
  });

  it('generate-signing-key refused: a missing sealing key is said, and no key is made', async () => {
    const { opened, view } = await render(NO_KEY);
    await view.getByRole('button', { name: 'Generate…' }).click();
    await opened.settled();
    await dialog(opened).getByRole('button', { name: 'Generate', exact: true }).click();
    await opened.settled();
    http
      .expectOne((request) => request.method === 'POST' && request.url === KEY_URL)
      .flush(
        { code: 'sealing-key-missing', message: 'QITS_RELEASE_SEALING_KEY is not set' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    await opened.settled();
    expect(reached()).toEqual(['ask-generate-signing-key:asked', 'generate-signing-key:refused']);
    await expect
      .element(view.getByRole('alert'))
      .toMatchTextContent('qits-release has no sealing key (QITS_RELEASE_SEALING_KEY)');
    await expect.element(view.getByRole('status')).toMatchTextContent('No signing key yet.');
    await expect.element(frame(opened)).toMatchScreenshot('sealing-key-missing', { kind: 'ERROR' });
  });

  it.each(['export-asked', 'export-confirmed', 'export-closed'])(
    'ask-export-signing-key opened, closed: Export asks for the fingerprint’s first 8 characters (%s)',
    async (picture) => {
      const { opened, view } = await render(KEY);
      await view.getByRole('button', { name: 'Export…' }).click();
      await opened.settled();
      await expect
        .element(dialog(opened).getByRole('heading', { name: 'Export the Android signing key' }))
        .toBeVisible();
      await expect
        .element(dialog(opened))
        .toMatchTextContent(
          'Every export is recorded: qits-release publishes a SigningKeyExported',
        );
      await expect
        .element(dialog(opened).getByRole('button', { name: 'Export', exact: true }))
        .toBeDisabled();
      if (picture === 'export-asked') {
        await expect.element(frame(opened)).toMatchScreenshot('export-asked', { kind: 'DATA' });
      }
      // A wrong prefix keeps Export disabled; the right one, in any case and with colons, enables it.
      await userEvent.fill(dialog(opened).getByRole('textbox'), '02FEEF65');
      await opened.settled();
      await expect
        .element(dialog(opened).getByRole('button', { name: 'Export', exact: true }))
        .toBeDisabled();
      await userEvent.fill(dialog(opened).getByRole('textbox'), '02:fe:ef:64');
      await opened.settled();
      await expect
        .element(dialog(opened).getByRole('button', { name: 'Export', exact: true }))
        .toBeEnabled();
      if (picture === 'export-confirmed') {
        await expect.element(frame(opened)).toMatchScreenshot('export-confirmed', { kind: 'DATA' });
      }
      await dialog(opened).getByRole('button', { name: 'Cancel' }).click();
      await opened.settled();
      expect(reached()).toEqual(['ask-export-signing-key:opened', 'ask-export-signing-key:closed']);
      expect(opened.page.querySelector('dialog')).toBeNull();
      http.expectNone((request) => request.method === 'POST');
      if (picture === 'export-closed') {
        await expect.element(frame(opened)).toMatchScreenshot('export-closed', { kind: 'DATA' });
      }
    },
  );

  it('export-signing-key saved: the confirmed Export saves the keystore and its password', async () => {
    const { opened, view } = await render(KEY);
    await askExport(opened, '02FEEF64');
    await dialog(opened).getByRole('button', { name: 'Export', exact: true }).click();
    await opened.settled();
    const sent = http.expectOne(
      (request) => request.method === 'POST' && request.url === EXPORT_URL,
    );
    const key = await goldenMaster<{ certificateSha256: string }>(KEY, 'getSigningKey', RELEASE);
    // The whole stored fingerprint is the confirmation, never what was typed.
    expect(sent.request.body).toEqual({ confirm: key.certificateSha256 });
    sent.flush(await goldenMaster(KEY, 'exportSigningKey', RELEASE));
    await opened.settled();
    expect(reached()).toEqual(['ask-export-signing-key:opened', 'export-signing-key:saved']);
    expect(saved).toEqual(['qits-android-signing.p12', 'qits-android-signing.password']);
    expect(opened.page.querySelector('dialog')).toBeNull();
    await expect
      .element(view.getByRole('status'))
      .toMatchTextContent('Saved qits-android-signing.p12 and qits-android-signing.password.');
    await expect.element(frame(opened)).toMatchScreenshot('exported', { kind: 'DATA' });
  });

  it('export-signing-key refused: a refusal is said in the dialog, and nothing is saved', async () => {
    const { opened } = await render(KEY);
    await askExport(opened, '02FEEF64');
    await dialog(opened).getByRole('button', { name: 'Export', exact: true }).click();
    await opened.settled();
    http
      .expectOne((request) => request.method === 'POST' && request.url === EXPORT_URL)
      .flush(
        { code: 'sealing-key-missing', message: 'QITS_RELEASE_SEALING_KEY is not set' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    await opened.settled();
    expect(reached()).toEqual(['ask-export-signing-key:opened', 'export-signing-key:refused']);
    expect(saved).toEqual([]);
    await expect
      .element(dialog(opened).getByRole('alert'))
      .toMatchTextContent('qits-release has no sealing key');
    await expect.element(frame(opened)).toMatchScreenshot('export-refused', { kind: 'ERROR' });
  });

  it('reads the key again on Refresh and after a SigningKeyCreated', async () => {
    const pass = movableClock();
    const { opened, view } = await render(NO_KEY);
    await view.getByRole('button', { name: 'Refresh' }).click();
    await opened.idle();
    await answer(opened, NO_KEY);
    // The stream opens after `DomainEvents`' reopen debounce.
    await pass(REOPEN_DEBOUNCE_MS + 50);
    expect(streams.length).toBeGreaterThan(0);
    streams.at(-1)!.onmessage?.({
      data: JSON.stringify({
        name: 'SigningKeyCreated',
        payload: JSON.stringify({ kind: 'android', source: 'imported' }),
      }),
    });
    await pass(REFRESH_DEBOUNCE_MS + 100);
    await opened.idle();
    await answer(opened, KEY);
    await expect.element(view.getByRole('button', { name: 'Export…' })).toBeVisible();
  });
});
