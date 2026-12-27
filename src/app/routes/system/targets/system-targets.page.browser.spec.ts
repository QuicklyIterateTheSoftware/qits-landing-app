import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { EVENT_SOURCE, REOPEN_DEBOUNCE_MS } from '$core/events/domain-events';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import { SIGN_IN_POLL_MS } from '$core/system/sign-in';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { movableClock } from '../../../../testing/browser/clock';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';
import { shootWidth, WIDTHS } from '../../../../testing/browser/shoot-width';
import { BUSY_PREPARER, IDLE_PREPARER } from '../../../../testing/preparer-states';
import {
  AWAITING_CODE,
  CONNECTED,
  CONNECTED_WITH_LEASES,
  DECLARED,
  IN_MAINTENANCE,
  NO_TARGET,
  OWN_RESERVE,
  QUARANTINED,
  REGISTERED_RUNNER,
  RUNNING_RELEASE_LEASE,
  SIZED_BY_MEMORY,
  WITHOUT_ARTIFACTS_MIRROR,
  WITHOUT_IMAGE_MIRROR,
  WITHOUT_MIRROR,
  WITH_MAINTENANCE_SCHEDULE,
} from '../../../../testing/system-states';

const SYSTEM = 'qits-system';
const LIST = '/system/api/targets';
/** The recorded target's id, the same in every target state. */
const ID = '00000000-0000-4000-8000-000000000001';
const TARGET = `${LIST}/${ID}`;
const LEASES = `/system/api/leases?targetId=${ID}`;
/** Every target's release preparer, read when a card's Leases open (qits-4253). */
const PREPARERS = '/release/api/preparers';
/** The RELEASE leases queued for release memory, read once for every card (qits-3532). */
const CAPACITY = '/system/api/targets/capacity?slotType=RELEASE';
/** The recorded claude sign-in's id ("a connected target", and the one awaiting its code). */
const SIGN_IN = `${TARGET}/sign-ins/00000000-0000-4000-8000-000000000003`;
/** The target's ad hoc maintenance window, and its recurring ones (qits-3705). */
const MAINTENANCE = `${TARGET}/maintenance`;
const SCHEDULES = `${MAINTENANCE}/schedules`;
/** "a target with a maintenance schedule"'s one schedule. */
const SCHEDULE = `${SCHEDULES}/00000000-0000-4000-8000-000000000003`;

/** The event stream the app opens, fed by hand. */
interface FakeStream {
  onmessage: ((message: { data: string }) => void) | null;
  onerror: (() => void) | null;
  readyState: number;
  close(): void;
}

/**
 * Screenshots of the System section's Targets page (qits-2351) inside the shell (`openRoute`),
 * with no project open, its reads and writes answered with qits-system's recordings: "a connected
 * target with leases" (`targets`, one connected target, `lab`), "no target" (`empty`; the install line
 * after `createTarget`, `registration`; the install script), "a declared target" (a patch, a
 * delete, the health details, the two checks' 409 TARGET_UNAVAILABLE), "a registered runner" (a
 * token rotation), "a connected target" (a sign-in started, the health check's 202), "a quarantined
 * target" (Greenlight) and "a connected target with a claude sign-in awaiting its code" (followed,
 * given its code, cancelled); a target's leases (`leases`, `listLeases?targetId=`) are "a connected
 * target with leases"'s. A node memory reserve (qits-2939) is set on "a connected target" and
 * cleared on "a target with its own memory reserve", both from the pin that records them. A read
 * still open (`loading`), a failure (`unavailable`) and a refusal with a body of its own
 * (`delete-busy`'s TARGET_BUSY, `edit-refused-memory`'s SLOTS_EXCEED_MEMORY,
 * `edit-refused-reserve`'s unreadable reserve, `edit-refused-ceiling`'s RESERVATIONS_EXCEED_TOTAL,
 * `recalculate-refused`'s 403) are statuses only. The slots total (qits-2940): a ceiling set and
 * a recalculation answered from "a target sized by its memory", and the listed target's total and
 * its source, all from the pin that records them. No recording lists a target holding a setting,
 * so clearing one (`{"slots":null}`, "a target with a slots setting") is the plain and pact specs'.
 * The git mirror (qits-3019): every recorded list says it is off, and the switch turns it on with
 * "a target without a node mirror"'s patch. No recording lists a target keeping one, so the card
 * with the mirror on, and turning it off, are the plain and pact specs'. Reset cache (qits-3248) is
 * asked and kept (`confirm-mirror-reset`), resets with "a target without a node mirror"'s reset
 * (`mirror-reset`), and says an UNKNOWN_MIRROR refusal on the card (`mirror-reset-refused`).
 * The artifacts mirror (qits-3004): every recorded list says it is off, the switch turns it on
 * with "a target without an artifacts mirror"'s patch (`edit-artifacts-mirror`), and Reset
 * artifacts cache is asked and kept (`confirm-reset-artifacts`), resets with that state's reset,
 * and says a refusal on the card.
 * The image mirror (qits-3005), the same shape: every recorded list says it is off, the switch
 * turns it on with "a target without an image mirror"'s patch (`edit-image-mirror`), and Reset
 * image cache is asked and kept (`confirm-reset-images`), resets with that state's reset, and says
 * a refusal on the card.
 * Release memory (qits-3532): every recorded list says the target offers none, so each card's
 * release row reads `none`, and the queued count is "a running release lease"'s (0), read with the
 * list. The Edit's release memory is said wrong under it (`edit-release-invalid`), refused above
 * the node's memory (`edit-refused-release`, RELEASE_MEMORY_EXCEEDS_MEMORY) and refused for want
 * of a role (403), all statuses only; no recording patches it, so a Save that lands, a card
 * offering release memory and a target's RELEASE leases are the plain spec's
 * (`target-card.spec.ts`).
 *
 * Maintenance (qits-3705): a target in an ad hoc window, holding a schedule, is "a target with a
 * maintenance schedule"'s list (`maintenance`); Start maintenance is "a connected target"'s
 * (`start-maintenance`, `maintenance-started`), End maintenance "a target in maintenance"'s
 * (`maintenance-ended`), the Schedules and Remove "a target with a maintenance schedule"'s
 * (`maintenance-schedules`), Add schedule "a target in maintenance"'s (`add-maintenance-schedule`),
 * and a refusal a status only (`start-maintenance-refused`).
 *
 * The Preparer block of an open Leases (qits-4253) is qits-release's: idle (`leases`,
 * `delete-busy`), with a step running and one waiting for memory (`preparer-busy`), and a 503
 * (`preparer-unavailable`, a status only). Its recorded target has `lab`'s id. No recorded lease
 * list holds the preparer's own lease, so that no table lists it is the plain spec's.
 *
 * On a phone the leases table scrolls sideways in its card (qits-4374): `leases` shows its start,
 * `leases-end` its end. The recorded leases hold 36 character refs and a long owner, but no detail
 * and no RELEASE lease, so those long values are the plain spec's.
 *
 * The shell's outcomes are shot once (`shootShellMenus`). The live stream (`EVENT_SOURCE`, the
 * transport seam) is fed a `TargetConnectionChanged` and a `TargetLeaseChanged` by hand.
 *
 * The pictures with the edit form open and `leases` have a test per width: six captures of a page
 * this high in one poll ran out of time on a busy machine (qits-5411).
 */
describe('SystemTargetsPage (screenshots)', () => {
  let http: HttpTestingController;
  let streams: FakeStream[];

  beforeEach(() => {
    streams = [];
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
  });

  afterEach(async () => {
    // A test that never answers the list (a read still open, a 403) leaves the queued count's
    // read open too: it is not what the test is about.
    http.match((request) => request.urlWithParams === CAPACITY);
    // The shell's machines menu reads the use again every 5 s (qits-5566), so a test that moves the
    // clock that far may leave such a read open.
    http.match((request) => request.url === '/system/api/targets/usage');
    http.verify();
    await page.viewport(800, 600);
  });

  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  /** Opens the Targets page, its read still open; tall enough for a whole card and the form. */
  async function open(height = 2000): Promise<OpenedRoute> {
    await page.viewport(1140, height);
    return openRoute('/system/targets');
  }

  /** The page's open list reads. */
  const reads = (): TestRequest[] =>
    http.match((request) => request.url === LIST && request.method === 'GET');

  /**
   * Answers the list read from `state`'s recording, and the queued count's open read (qits-3532)
   * from "a running release lease"'s: 0 queued.
   */
  async function answer(opened: OpenedRoute, state: string) {
    const [read, ...more] = reads();
    expect(more).toHaveLength(0);
    read.flush(await goldenMaster(state, 'listTargets', SYSTEM));
    for (const count of http.match((request) => request.urlWithParams === CAPACITY)) {
      count.flush(await goldenMaster(RUNNING_RELEASE_LEASE, 'getTargetCapacity', SYSTEM));
    }
    await opened.settled();
  }

  /** The Targets page, answered from `state`. */
  async function render(state = CONNECTED_WITH_LEASES, height = 2000) {
    const opened = await open(height);
    await answer(opened, state);
    const view = page.elementLocator(opened.page);
    return { opened, view, card: view.getByRole('article', { name: 'lab' }) };
  }

  /** The one open request to `url` with `method`. */
  const one = (method: string, url: string) =>
    http.expectOne((request) => request.method === method && request.urlWithParams === url);

  /**
   * Answers every open read of the followed sign-in with the recording awaiting its code; says how
   * many there were.
   */
  async function answerFollows(opened: OpenedRoute): Promise<number> {
    const follows = http.match((r) => r.method === 'GET' && r.url === SIGN_IN);
    for (const read of follows) {
      read.flush(await goldenMaster(AWAITING_CODE, 'getTargetSignIn', SYSTEM));
    }
    await opened.settled();
    return follows.length;
  }

  /** Answers the open Leases' read of the preparers from `state`. */
  const answerPreparers = async (state: string) =>
    one('GET', PREPARERS).flush(await goldenMaster(state, 'getReleasePreparers', 'qits-release'));

  /**
   * Whether the pinned `@qits/system-golden-masters` records `operationId` in `state` (and the
   * pact holds it): the reader refuses a recording from a later release, and the test skips.
   */
  const recorded = (state: string, operationId: string) =>
    goldenMaster(state, operationId, SYSTEM).then(
      () => true,
      () => false,
    );

  const shot = (opened: OpenedRoute) => expect.element(page.elementLocator(opened.frame));

  it.each(['targets', 'shell menus'])(
    'lists the targets, each with its connection, slots, sign-ins and health (%s)',
    async (picture) => {
      const { opened, view, card } = await render();
      await expect
        .element(view.getByRole('heading', { name: 'Targets', exact: true }))
        .toBeVisible();
      await expect.element(view).toMatchTextContent('1 target');
      await expect.element(card.getByRole('heading', { name: 'lab' })).toBeVisible();
      await expect.element(card).toMatchTextContent('the lab box');
      await expect.element(card).toMatchTextContent('node-1');
      await expect.element(card.getByText('Connected', { exact: true })).toBeVisible();
      await expect
        .element(card)
        .toMatchTextContent('Connected since 1 Jan 2026 · runner frozen-token-1');
      await expect.element(card).toMatchTextContent('Slots · 2/6 slots in use');
      const slots = card
        .getByRole('row')
        .elements()
        .map((row) => row.textContent?.trim());
      expect(slots[1]).toMatch(/workspace\s*1\s*2\s*—/);
      expect(slots[2]).toMatch(/desk\s*1\s*1\s*—/);
      // Release memory (qits-3532) is a row of its own, as memory; the recorded target offers none.
      expect(slots[3]).toMatch(/^release\s*none$/);
      await expect.element(card.getByText('PRESENT', { exact: true })).toBeVisible();
      await expect.element(card.getByText('ABSENT', { exact: true })).toBeVisible();
      await expect
        .element(card.getByRole('button', { name: 'Sign in to Claude again' }))
        .toBeVisible();
      await expect.element(card.getByRole('button', { name: 'Sign in to Kimi' })).toBeVisible();
      await expect.element(card.getByText('Passed', { exact: true })).toBeVisible();
      // The recorded memory reports nothing yet, so no Memory or Host memory line; the node memory
      // reserve is the service's own figure, there from the start.
      expect(card.getByText(/^Memory:/).elements()).toHaveLength(0);
      expect(card.getByText(/^Host memory:/).elements()).toHaveLength(0);
      await expect.element(card).toMatchTextContent('Node memory reserve 2.00 GiB');
      await expect
        .element(card)
        .toMatchTextContent('Git mirror: off · leases clone from qits-githost');
      // Not quarantined: no Greenlight.
      expect(card.getByRole('button', { name: 'Greenlight' }).elements()).toHaveLength(0);
      await expect.element(view.getByRole('region', { name: 'Declare a target' })).toBeVisible();
      // The root sidebar's System stays current below the section, Targets below it the page.
      const navigation = page
        .elementLocator(opened.frame)
        .getByRole('navigation', { name: 'qits' });
      await expect
        .element(navigation.getByRole('link', { name: 'System', exact: true }))
        .toHaveAttribute('aria-current', 'true');
      await expect
        .element(navigation.getByRole('link', { name: 'Targets', exact: true }))
        .toHaveAttribute('aria-current', 'page');
      if (picture === 'targets') {
        await shot(opened).toMatchScreenshot('targets', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'targets');
      }
    },
  );

  it('says no targets are declared yet, and keeps the form', async (context) => {
    // qits-system records the empty list from a later release than the pinned one.
    if (!(await recorded(NO_TARGET, 'listTargets'))) context.skip();
    const { opened, view } = await render(NO_TARGET);
    await expect
      .element(view.getByRole('status'))
      .toMatchTextContent('No targets are declared yet.');
    expect(view.getByRole('article').elements()).toHaveLength(0);
    await expect.element(view.getByRole('region', { name: 'Declare a target' })).toBeVisible();
    await shot(opened).toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it.each(['loading', 'unavailable'])(
    'marks the page as loading, then says the targets cannot be read, with Retry (%s)',
    async (picture) => {
      const opened = await open();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' })).toBeVisible();
      if (picture === 'loading') {
        await shot(opened).toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      reads()[0].flush(null, { status: 503, statusText: 'Service Unavailable' });
      await opened.settled();
      await expect.element(view).toMatchTextContent('The targets could not be read.');
      if (picture === 'unavailable') {
        await shot(opened).toMatchScreenshot('unavailable', { kind: 'ERROR' });
      }
      await view.getByRole('button', { name: 'Retry' }).click();
      await opened.idle();
      await answer(opened, CONNECTED_WITH_LEASES);
      await expect.element(view.getByRole('article', { name: 'lab' })).toBeVisible();
    },
  );

  it('names the read roles on a 403', async () => {
    const opened = await open();
    reads()[0].flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('alert')).toMatchTextContent('Reading the targets needs');
    expect(view.getByRole('button', { name: 'Retry' }).elements()).toHaveLength(0);
  });

  it('declare-target sent: a declared target shows its one-time install line once', async () => {
    const { opened, view } = await render();
    const form = view.getByRole('region', { name: 'Declare a target' });
    await userEvent.fill(form.getByRole('textbox', { name: 'Name' }), 'lab');
    await userEvent.fill(form.getByRole('textbox', { name: 'Description' }), 'the lab box');
    await userEvent.fill(form.getByRole('textbox', { name: 'workspace', exact: true }), '2');
    await userEvent.fill(form.getByRole('textbox', { name: 'desk', exact: true }), '1');
    await form.getByRole('button', { name: 'Declare target' }).click();
    await opened.idle();
    const create = one('POST', LIST);
    // Every slot type's reservation always, no slots total.
    expect(create.request.body).toEqual({
      name: 'lab',
      description: 'the lab box',
      reservations: { workspace: 2, desk: 1 },
    });
    create.flush(await goldenMaster(NO_TARGET, 'createTarget', SYSTEM), {
      status: 201,
      statusText: 'Created',
    });
    await opened.idle();
    // A declared target publishes no event: the list is read again.
    await answer(opened, CONNECTED_WITH_LEASES);
    expect(reached()).toEqual(['declare-target:sent']);
    const line = view.getByRole('region', { name: 'Install line' });
    await expect.element(line).toMatchTextContent('lab is declared.');
    await expect.element(line).toMatchTextContent('QITS_SYSTEM_RUNNER_REGISTRATION_TOKEN');
    await expect.element(line.getByRole('button', { name: 'Copy install line' })).toBeVisible();
    await shot(opened).toMatchScreenshot('registration', { kind: 'DATA' });
  });

  it('declare-target sent: a taken name stays on the form, in the page’s words', async () => {
    const { opened, view } = await render();
    const form = view.getByRole('region', { name: 'Declare a target' });
    await userEvent.fill(form.getByRole('textbox', { name: 'Name' }), 'lab');
    await form.getByRole('button', { name: 'Declare target' }).click();
    await opened.idle();
    one('POST', LIST).flush(
      { code: 'TARGET_NAME_TAKEN', message: 'A target named lab exists' },
      { status: 409, statusText: 'Conflict' },
    );
    await opened.settled();
    expect(reached()).toEqual(['declare-target:sent']);
    await expect
      .element(form.getByRole('alert'))
      .toMatchTextContent('A target with this name exists.');
    expect(reads()).toHaveLength(0);
  });

  it('ask-delete-target asked, kept: the first press asks, Keep it takes it back', async () => {
    const { opened, card } = await render();
    await card.getByRole('button', { name: 'Delete…' }).click();
    await card.getByRole('button', { name: 'Keep it' }).click();
    await card.getByRole('button', { name: 'Delete…' }).click();
    await opened.settled();
    expect(reached()).toEqual([
      'ask-delete-target:asked',
      'ask-delete-target:kept',
      'ask-delete-target:asked',
    ]);
    http.expectNone((request) => request.method === 'DELETE');
    await expect.element(card.getByRole('button', { name: 'Delete lab' })).toBeVisible();
    await shot(opened).toMatchScreenshot('confirm-delete', { kind: 'DATA' });
  });

  it('delete-target refused: a busy target says so and opens its leases', async () => {
    const { opened, card } = await render();
    await card.getByRole('button', { name: 'Delete…' }).click();
    await card.getByRole('button', { name: 'Delete lab' }).click();
    await opened.idle();
    one('DELETE', TARGET).flush(
      { code: 'TARGET_BUSY', message: 'Target lab holds 2 leases that have not ended' },
      { status: 409, statusText: 'Conflict' },
    );
    await opened.idle();
    // The leases are read at once; the filtered read is recorded from a later pin on.
    if (await recorded(CONNECTED_WITH_LEASES, 'listLeases')) {
      one('GET', LEASES).flush(await goldenMaster(CONNECTED_WITH_LEASES, 'listLeases', SYSTEM));
    } else one('GET', LEASES).flush(null, { status: 503, statusText: 'Service Unavailable' });
    await answerPreparers(IDLE_PREPARER);
    await opened.settled();
    expect(reached()).toEqual(['ask-delete-target:asked', 'delete-target:refused']);
    await expect
      .element(card.getByText('This target still holds a lease that has not ended.'))
      .toBeVisible();
    await expect
      .element(card.getByRole('button', { name: 'Leases' }))
      .toHaveAttribute('aria-expanded', 'true');
    await shot(opened).toMatchScreenshot('delete-busy', { kind: 'ERROR' });
  });

  it('delete-target deleted: the second press deletes, and the list is read again', async () => {
    const { opened, card } = await render(DECLARED);
    await card.getByRole('button', { name: 'Delete…' }).click();
    await card.getByRole('button', { name: 'Delete lab' }).click();
    await opened.idle();
    // `a declared target`'s recorded 204, which has no body.
    one('DELETE', TARGET).flush(null, { status: 204, statusText: 'No Content' });
    await opened.idle();
    expect(reached()).toEqual(['ask-delete-target:asked', 'delete-target:deleted']);
    await answer(opened, DECLARED);
    await shot(opened).toMatchScreenshot('deleted', { kind: 'DATA' });
  });

  it.each([...WIDTHS, 'edited'] as const)(
    'edit-target sent: Save sends only what changed, and the list is read again (%s)',
    async (picture) => {
      const { opened, card } = await render(DECLARED);
      await card.getByRole('button', { name: 'Edit', exact: true }).click();
      const form = card.getByRole('form', { name: 'Edit lab' });
      await userEvent.fill(
        form.getByRole('textbox', { name: 'Description' }),
        'the lab box, rebuilt',
      );
      await userEvent.fill(form.getByRole('textbox', { name: 'desk', exact: true }), '0');
      await opened.settled();
      if (picture !== 'edited') {
        await shootWidth(opened.frame, 'edit', picture);
      }
      await form.getByRole('button', { name: 'Save' }).click();
      await opened.idle();
      const patch = one('PATCH', TARGET);
      // The recorded request's body: only what changed.
      expect(patch.request.body).toEqual({
        description: 'the lab box, rebuilt',
        reservations: { desk: 0 },
      });
      patch.flush(await goldenMaster(DECLARED, 'patchTarget', SYSTEM));
      await opened.idle();
      await answer(opened, DECLARED);
      expect(reached()).toEqual(['edit-target:sent']);
      await expect.element(card.getByRole('status')).toMatchTextContent('Saved.');
      if (picture === 'edited') {
        await shot(opened).toMatchScreenshot('edited', { kind: 'DATA' });
      }
    },
  );

  it.each(WIDTHS)(
    'edit-target sent: slots the memory can never hold are refused beside the field (%s)',
    async (width) => {
      const { opened, card } = await render(DECLARED);
      await card.getByRole('button', { name: 'Edit', exact: true }).click();
      const form = card.getByRole('form', { name: 'Edit lab' });
      await userEvent.fill(form.getByRole('textbox', { name: 'workspace', exact: true }), '3');
      await form.getByRole('button', { name: 'Save' }).click();
      await opened.idle();
      const message =
        'target lab can honour at most 2 WORKSPACE and 0 DESK reserved lease(s) of 6 GiB' +
        ' (20 GiB less the 8 GiB builder), not 3 WORKSPACE and 1 DESK';
      one('PATCH', TARGET).flush(
        { code: 'SLOTS_EXCEED_MEMORY', message },
        { status: 400, statusText: 'Bad Request' },
      );
      await opened.settled();
      expect(reached()).toEqual(['edit-target:sent']);
      // Said once, under "Reserved slots", in the service's words; the draft stays open.
      const slots = form.getByRole('group', { name: 'Reserved slots' });
      const alert = form.getByRole('alert');
      await expect.element(alert).toHaveTextContent(message);
      await expect.element(card.getByRole('alert')).toHaveTextContent(message);
      await expect.element(slots).toHaveAccessibleDescription(message);
      await expect
        .element(form.getByRole('textbox', { name: 'workspace', exact: true }))
        .toHaveAttribute('aria-invalid', 'true');
      await expect
        .element(form.getByRole('textbox', { name: 'workspace', exact: true }))
        .toHaveValue('3');
      expect(reads()).toHaveLength(0);
      await shootWidth(opened.frame, 'edit-refused-memory', width, 'ERROR');
    },
  );

  it.for([...WIDTHS, 'reserve-own'] as const)(
    'edit-target sent: a node memory reserve is set on a target on the global default (%s)',
    async (picture, context) => {
      // qits-system records the reserve's patch and a target holding its own from a later release
      // than the pinned one (qits-2939).
      if (!(await recorded(CONNECTED, 'patchTarget'))) context.skip();
      if (!(await recorded(OWN_RESERVE, 'listTargets'))) context.skip();
      const { opened, card } = await render();
      await expect
        .element(card)
        .toMatchTextContent('Node memory reserve 2.00 GiB (global default)');
      await card.getByRole('button', { name: 'Edit', exact: true }).click();
      const form = card.getByRole('form', { name: 'Edit lab' });
      const reserve = form.getByRole('textbox', { name: 'Node memory reserve' });
      await expect.element(reserve).toHaveValue('');
      await expect.element(reserve).toHaveAttribute('placeholder', 'global default (2.00 GiB)');
      await expect.element(form.getByRole('button', { name: 'Use global default' })).toBeDisabled();
      await userEvent.fill(reserve, '9g');
      await opened.settled();
      if (picture !== 'reserve-own') {
        await shootWidth(opened.frame, 'edit-reserve', picture);
      }
      await form.getByRole('button', { name: 'Save' }).click();
      await opened.idle();
      const patch = one('PATCH', TARGET);
      // `a connected target`'s recorded request: the reserve alone.
      expect(patch.request.body).toEqual({ nodeMemoryReserve: '9g' });
      patch.flush(await goldenMaster(CONNECTED, 'patchTarget', SYSTEM));
      await opened.idle();
      await answer(opened, OWN_RESERVE);
      expect(reached()).toEqual(['edit-target:sent']);
      await expect
        .element(card)
        .toMatchTextContent('Node memory reserve 9.00 GiB (this target’s own)');
      if (picture === 'reserve-own') {
        await shot(opened).toMatchScreenshot('reserve-own', { kind: 'DATA' });
      }
    },
  );

  it('edit-target sent: Use global default clears a target’s own reserve', async (context) => {
    if (!(await recorded(OWN_RESERVE, 'patchTarget'))) context.skip();
    const { opened, card } = await render(OWN_RESERVE);
    await card.getByRole('button', { name: 'Edit', exact: true }).click();
    const form = card.getByRole('form', { name: 'Edit lab' });
    const reserve = form.getByRole('textbox', { name: 'Node memory reserve' });
    await expect.element(reserve).toHaveValue('9g');
    await form.getByRole('button', { name: 'Use global default' }).click();
    await expect.element(reserve).toHaveValue('');
    await form.getByRole('button', { name: 'Save' }).click();
    await opened.idle();
    const patch = one('PATCH', TARGET);
    // `a target with its own memory reserve`'s recorded request: an explicit null.
    expect(patch.request.body).toEqual({ nodeMemoryReserve: null });
    patch.flush(await goldenMaster(OWN_RESERVE, 'patchTarget', SYSTEM));
    await opened.idle();
    await answer(opened, DECLARED);
    expect(reached()).toEqual(['edit-target:sent']);
    await expect.element(card).toMatchTextContent('Node memory reserve 2.00 GiB (global default)');
  });

  it.each(WIDTHS)(
    'a node memory reserve that is no docker size is said under it, and Save sends nothing (%s)',
    async (width) => {
      const { opened, card } = await render(DECLARED);
      await card.getByRole('button', { name: 'Edit', exact: true }).click();
      const form = card.getByRole('form', { name: 'Edit lab' });
      const reserve = form.getByRole('textbox', { name: 'Node memory reserve' });
      await userEvent.fill(reserve, '9 gigs');
      await opened.settled();
      const said = 'The node memory reserve is a docker size such as 9g or 512m, or plain bytes.';
      await expect.element(form).toMatchTextContent(said);
      await expect.element(reserve).toHaveAttribute('aria-invalid', 'true');
      await expect.element(reserve).toHaveAccessibleDescription(said);
      await expect.element(form.getByRole('button', { name: 'Save' })).toBeDisabled();
      await shootWidth(opened.frame, 'edit-reserve-invalid', width, 'ERROR');
      await userEvent.fill(reserve, '9g');
      await expect.element(form.getByRole('button', { name: 'Save' })).toBeEnabled();
      expect(form.getByText(said).elements()).toHaveLength(0);
      expect(http.match((request) => request.method === 'PATCH')).toHaveLength(0);
    },
  );

  it.each(WIDTHS)(
    'release memory that is no whole number of MB is said under it, and Save sends nothing (%s)',
    async (width) => {
      const { opened, card } = await render(DECLARED);
      await card.getByRole('button', { name: 'Edit', exact: true }).click();
      const form = card.getByRole('form', { name: 'Edit lab' });
      const release = form.getByRole('textbox', { name: 'Release memory (MB)' });
      // The recorded target offers none: the field is empty, and Offer none has nothing to clear.
      await expect.element(release).toHaveValue('');
      await expect.element(form.getByRole('button', { name: 'Offer none' })).toBeDisabled();
      await userEvent.fill(release, '8 GB');
      await opened.settled();
      const said = 'Release memory is a whole number of MB, 0 or more.';
      await expect.element(form).toMatchTextContent(said);
      await expect.element(release).toHaveAttribute('aria-invalid', 'true');
      await expect.element(release).toHaveAccessibleDescription(said);
      await expect.element(form.getByRole('button', { name: 'Save' })).toBeDisabled();
      await shootWidth(opened.frame, 'edit-release-invalid', width, 'ERROR');
      // Offer none empties the field again: nothing to send.
      await form.getByRole('button', { name: 'Offer none' }).click();
      await expect.element(release).toHaveValue('');
      expect(form.getByText(said).elements()).toHaveLength(0);
      await expect.element(form.getByRole('button', { name: 'Save' })).toBeDisabled();
      expect(http.match((request) => request.method === 'PATCH')).toHaveLength(0);
    },
  );

  it.each(WIDTHS)(
    'edit-target sent: release memory above the node’s memory is refused under it (%s)',
    async (width) => {
      const { opened, card } = await render(DECLARED);
      await card.getByRole('button', { name: 'Edit', exact: true }).click();
      const form = card.getByRole('form', { name: 'Edit lab' });
      const release = form.getByRole('textbox', { name: 'Release memory (MB)' });
      await userEvent.fill(release, '64000');
      await form.getByRole('button', { name: 'Save' }).click();
      await opened.idle();
      const patch = one('PATCH', TARGET);
      expect(patch.request.body).toEqual({ releaseMemory: 64000 });
      const message =
        'Target lab holds at most 7000 MB of release memory (its memory less its node memory' +
        ' reserve), not 64000';
      patch.flush(
        { code: 'RELEASE_MEMORY_EXCEEDS_MEMORY', message },
        { status: 400, statusText: 'Bad Request' },
      );
      await opened.settled();
      expect(reached()).toEqual(['edit-target:sent']);
      // Said once, under the release memory, in the service's words; the draft stays open.
      await expect.element(form.getByRole('alert')).toHaveTextContent(message);
      await expect.element(card.getByRole('alert')).toHaveTextContent(message);
      await expect.element(release).toHaveAccessibleDescription(message);
      await expect.element(release).toHaveAttribute('aria-invalid', 'true');
      await expect.element(release).toHaveValue('64000');
      expect(reads()).toHaveLength(0);
      await shootWidth(opened.frame, 'edit-refused-release', width, 'ERROR');
    },
  );

  it('edit-target sent: release memory set without the write role is refused on the card', async () => {
    const { opened, card } = await render(DECLARED);
    await card.getByRole('button', { name: 'Edit', exact: true }).click();
    const form = card.getByRole('form', { name: 'Edit lab' });
    await userEvent.fill(form.getByRole('textbox', { name: 'Release memory (MB)' }), '8000');
    await form.getByRole('button', { name: 'Save' }).click();
    await opened.idle();
    one('PATCH', TARGET).flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    expect(reached()).toEqual(['edit-target:sent']);
    await expect.element(card.getByRole('alert')).toHaveTextContent('This needs an admin role.');
    await expect.element(form).toBeVisible();
    expect(reads()).toHaveLength(0);
  });

  it.each(WIDTHS)(
    'edit-target sent: a reserve the service cannot read is refused under it (%s)',
    async (width) => {
      const { opened, card } = await render(DECLARED);
      await card.getByRole('button', { name: 'Edit', exact: true }).click();
      const form = card.getByRole('form', { name: 'Edit lab' });
      const reserve = form.getByRole('textbox', { name: 'Node memory reserve' });
      await userEvent.fill(reserve, '9g');
      await form.getByRole('button', { name: 'Save' }).click();
      await opened.idle();
      const message =
        'A node memory reserve is a docker size (plain bytes, or b/k/m/g in any case, such as 10g),' +
        ' or null for the global reserve; not "9g"';
      one('PATCH', TARGET).flush(
        { code: null, message },
        { status: 400, statusText: 'Bad Request' },
      );
      await opened.settled();
      expect(reached()).toEqual(['edit-target:sent']);
      // Said once, under the reserve, in the service's words; the draft stays open.
      await expect.element(form.getByRole('alert')).toHaveTextContent(message);
      await expect.element(card.getByRole('alert')).toHaveTextContent(message);
      await expect.element(reserve).toHaveAccessibleDescription(message);
      await expect.element(reserve).toHaveAttribute('aria-invalid', 'true');
      await expect.element(reserve).toHaveValue('9g');
      expect(reads()).toHaveLength(0);
      await shootWidth(opened.frame, 'edit-refused-reserve', width, 'ERROR');
    },
  );

  it.each(WIDTHS)(
    'a slots ceiling that is no whole number from 0 to 1024 is said under it, and Save sends nothing (%s)',
    async (width) => {
      const { opened, card } = await render(DECLARED);
      await card.getByRole('button', { name: 'Edit', exact: true }).click();
      const form = card.getByRole('form', { name: 'Edit lab' });
      const ceiling = form.getByRole('textbox', { name: 'Slots ceiling' });
      // The recorded target has no setting, and a service that sends no figures names no memory.
      await expect.element(ceiling).toHaveValue('');
      await expect.element(form.getByRole('button', { name: 'No ceiling' })).toBeDisabled();
      await userEvent.fill(ceiling, '2000');
      await opened.settled();
      const said = 'The slots ceiling is a whole number from 0 to 1024.';
      await expect.element(form).toMatchTextContent(said);
      await expect.element(ceiling).toHaveAttribute('aria-invalid', 'true');
      await expect.element(ceiling).toHaveAccessibleDescription(said);
      await expect.element(form.getByRole('button', { name: 'Save' })).toBeDisabled();
      await shootWidth(opened.frame, 'edit-ceiling-invalid', width, 'ERROR');
      // No ceiling empties the field again: nothing to send.
      await form.getByRole('button', { name: 'No ceiling' }).click();
      await expect.element(ceiling).toHaveValue('');
      expect(form.getByText(said).elements()).toHaveLength(0);
      await expect.element(form.getByRole('button', { name: 'Save' })).toBeDisabled();
      expect(http.match((request) => request.method === 'PATCH')).toHaveLength(0);
    },
  );

  it.each(WIDTHS)(
    'edit-target sent: a ceiling below the reservations is refused under it (%s)',
    async (width) => {
      const { opened, card } = await render(DECLARED);
      await card.getByRole('button', { name: 'Edit', exact: true }).click();
      const form = card.getByRole('form', { name: 'Edit lab' });
      const ceiling = form.getByRole('textbox', { name: 'Slots ceiling' });
      await userEvent.fill(ceiling, '1');
      await form.getByRole('button', { name: 'Save' }).click();
      await opened.idle();
      const patch = one('PATCH', TARGET);
      // The ceiling alone, as `qits targets update --slots 1` sends it.
      expect(patch.request.body).toEqual({ slots: 1 });
      patch.flush(
        {
          code: 'RESERVATIONS_EXCEED_TOTAL',
          message: "The reservations sum to 5, above the 1 slot(s) of target lab's total",
        },
        { status: 409, statusText: 'Conflict' },
      );
      await opened.settled();
      expect(reached()).toEqual(['edit-target:sent']);
      // Said once, under the ceiling; the draft stays open.
      const said = 'The reservations add up to more slots than the target has.';
      await expect.element(form.getByRole('alert')).toHaveTextContent(said);
      await expect.element(card.getByRole('alert')).toHaveTextContent(said);
      await expect.element(ceiling).toHaveAccessibleDescription(said);
      await expect.element(ceiling).toHaveAttribute('aria-invalid', 'true');
      await expect.element(ceiling).toHaveValue('1');
      expect(reads()).toHaveLength(0);
      await shootWidth(opened.frame, 'edit-refused-ceiling', width, 'ERROR');
    },
  );

  it.for(WIDTHS)(
    'edit-target sent: a slots ceiling is set, and the list is read again (%s)',
    async (width, context) => {
      // qits-system records the ceiling's patch from a later release than the pinned one (qits-2940).
      if (!(await recorded(SIZED_BY_MEMORY, 'patchTarget'))) context.skip();
      const { opened, card } = await render(DECLARED);
      await card.getByRole('button', { name: 'Edit', exact: true }).click();
      const form = card.getByRole('form', { name: 'Edit lab' });
      const ceiling = form.getByRole('textbox', { name: 'Slots ceiling' });
      await userEvent.fill(ceiling, '2');
      await opened.settled();
      await shootWidth(opened.frame, 'edit-ceiling', width);
      await form.getByRole('button', { name: 'Save' }).click();
      await opened.idle();
      const patch = one('PATCH', TARGET);
      // `a target sized by its memory`'s recorded request: the ceiling alone.
      expect(patch.request.body).toEqual({ slots: 2 });
      patch.flush(await goldenMaster(SIZED_BY_MEMORY, 'patchTarget', SYSTEM));
      await opened.idle();
      await answer(opened, DECLARED);
      expect(reached()).toEqual(['edit-target:sent']);
      await expect.element(card.getByRole('status')).toMatchTextContent('Saved.');
    },
  );

  it.for(WIDTHS)(
    'edit-target sent: the git mirror is switched on, and the list is read again (%s)',
    async (width, context) => {
      // qits-system records the git mirror's patch from qits-3003's release on.
      if (!(await recorded(WITHOUT_MIRROR, 'patchTarget'))) context.skip();
      const { opened, card } = await render(DECLARED);
      await card.getByRole('button', { name: 'Edit', exact: true }).click();
      const form = card.getByRole('form', { name: 'Edit lab' });
      const mirror = form.getByRole('checkbox', { name: 'Git mirror on the node' });
      await expect.element(mirror).not.toBeChecked();
      await expect
        .element(mirror)
        .toHaveAccessibleDescription(
          'Leases here clone and fetch from the node’s mirror instead of qits-githost. Turning it off keeps its cache.',
        );
      await expect.element(form.getByRole('button', { name: 'Save' })).toBeDisabled();
      await mirror.click();
      await expect.element(mirror).toBeChecked();
      await opened.settled();
      await shootWidth(opened.frame, 'edit-git-mirror', width);
      await form.getByRole('button', { name: 'Save' }).click();
      await opened.idle();
      const patch = one('PATCH', TARGET);
      // `a target without a node mirror`'s recorded request: the switch alone.
      expect(patch.request.body).toEqual({ gitMirror: true });
      patch.flush(await goldenMaster(WITHOUT_MIRROR, 'patchTarget', SYSTEM));
      await opened.idle();
      // No recording lists a target keeping a mirror: the list read again is the declared one.
      await answer(opened, DECLARED);
      expect(reached()).toEqual(['edit-target:sent']);
      await expect.element(card.getByRole('status')).toMatchTextContent('Saved.');
    },
  );

  it('ask-reset-target-mirror asked, kept: the first press asks, Keep cache takes it back', async () => {
    const { opened, card } = await render(DECLARED);
    // The listed target keeps no mirror: Reset cache is offered all the same (qits-3248).
    await card.getByRole('button', { name: 'Reset cache…' }).click();
    await card.getByRole('button', { name: 'Keep cache' }).click();
    await card.getByRole('button', { name: 'Reset cache…' }).click();
    await opened.settled();
    expect(reached()).toEqual([
      'ask-reset-target-mirror:asked',
      'ask-reset-target-mirror:kept',
      'ask-reset-target-mirror:asked',
    ]);
    http.expectNone((request) => request.method === 'POST');
    await expect
      .element(card.getByRole('group', { name: 'Reset the git mirror cache of lab' }))
      .toMatchTextContent('the next clone on this target starts from scratch');
    await shot(opened).toMatchScreenshot('confirm-mirror-reset', { kind: 'DATA' });
  });

  it('reset-target-mirror sent: the second press resets the cache, and the list is read again', async (context) => {
    // qits-system records the reset from qits-3021's release on.
    if (!(await recorded(WITHOUT_MIRROR, 'resetTargetNodeMirror'))) context.skip();
    const { opened, card } = await render(DECLARED);
    await card.getByRole('button', { name: 'Reset cache…' }).click();
    await card.getByRole('button', { name: 'Reset cache', exact: true }).click();
    await opened.idle();
    const reset = one('POST', `${TARGET}/node-mirror/reset`);
    // `a target without a node mirror`'s recorded request: the git option.
    expect(reset.request.body).toEqual({ mirror: 'git' });
    reset.flush(await goldenMaster(WITHOUT_MIRROR, 'resetTargetNodeMirror', SYSTEM), {
      status: 202,
      statusText: 'Accepted',
    });
    await opened.idle();
    await answer(opened, DECLARED);
    expect(reached()).toEqual(['ask-reset-target-mirror:asked', 'reset-target-mirror:sent']);
    await expect
      .element(card.getByRole('status'))
      .toMatchTextContent('Cache reset: the next clone starts from scratch.');
    await expect.element(card.getByRole('button', { name: 'Reset cache…' })).toBeVisible();
    await shot(opened).toMatchScreenshot('mirror-reset', { kind: 'DATA' });
  });

  it('reset-target-mirror sent: a refusal stays on the card', async () => {
    const { opened, card } = await render(DECLARED);
    await card.getByRole('button', { name: 'Reset cache…' }).click();
    await card.getByRole('button', { name: 'Reset cache', exact: true }).click();
    await opened.idle();
    one('POST', `${TARGET}/node-mirror/reset`).flush(
      { code: 'UNKNOWN_MIRROR', message: 'no node mirror option images' },
      { status: 400, statusText: 'Bad Request' },
    );
    await opened.settled();
    expect(reached()).toEqual(['ask-reset-target-mirror:asked', 'reset-target-mirror:sent']);
    await expect
      .element(card.getByRole('alert'))
      .toHaveTextContent('qits-system has no reset for this mirror.');
    expect(reads()).toHaveLength(0);
    await shot(opened).toMatchScreenshot('mirror-reset-refused', { kind: 'ERROR' });
  });

  it('says whether the node mirror caches artifacts, as the recorded list says (qits-3004)', async () => {
    const { card } = await render(DECLARED);
    await expect
      .element(card)
      .toMatchTextContent('Artifacts mirror: off · packages are read from qits-artifacts');
  });

  it.each(WIDTHS)(
    'edit-target sent: the artifacts mirror is switched on, and the list is read again (%s)',
    async (width) => {
      const { opened, card } = await render(DECLARED);
      await card.getByRole('button', { name: 'Edit', exact: true }).click();
      const form = card.getByRole('form', { name: 'Edit lab' });
      const mirror = form.getByRole('checkbox', { name: 'Artifacts mirror on the node' });
      await expect.element(mirror).not.toBeChecked();
      await expect
        .element(mirror)
        .toHaveAccessibleDescription(
          'Builds, workspaces and CI here read maven and npm packages through the node’s cache. Only reads: publishing goes straight to qits-artifacts. Turning it off keeps its cache.',
        );
      await expect.element(form.getByRole('button', { name: 'Save' })).toBeDisabled();
      await mirror.click();
      await expect.element(mirror).toBeChecked();
      await opened.settled();
      await shootWidth(opened.frame, 'edit-artifacts-mirror', width);
      await form.getByRole('button', { name: 'Save' }).click();
      await opened.idle();
      const patch = one('PATCH', TARGET);
      // `a target without an artifacts mirror`'s recorded request: the switch alone.
      expect(patch.request.body).toEqual({ artifactsMirror: true });
      patch.flush(await goldenMaster(WITHOUT_ARTIFACTS_MIRROR, 'patchTarget', SYSTEM));
      await opened.idle();
      await answer(opened, DECLARED);
      expect(reached()).toEqual(['edit-target:sent']);
      await expect.element(card.getByRole('status')).toMatchTextContent('Saved.');
    },
  );

  it('ask-reset-target-artifacts asked, kept: the first press asks, Keep artifacts cache takes it back', async () => {
    const { opened, card } = await render(DECLARED);
    await card.getByRole('button', { name: 'Reset artifacts cache…' }).click();
    await card.getByRole('button', { name: 'Keep artifacts cache' }).click();
    await card.getByRole('button', { name: 'Reset artifacts cache…' }).click();
    await opened.settled();
    expect(reached()).toEqual([
      'ask-reset-target-artifacts:asked',
      'ask-reset-target-artifacts:kept',
      'ask-reset-target-artifacts:asked',
    ]);
    http.expectNone((request) => request.method === 'POST');
    await expect
      .element(card.getByRole('group', { name: 'Reset the artifacts cache of lab' }))
      .toMatchTextContent(
        'The node’s artifacts cache is deleted, so the next builds on this target fetch everything again.',
      );
    // The git cache's Reset cache… waits while this one is asked.
    expect(card.getByRole('button', { name: 'Reset cache…' }).elements()).toHaveLength(0);
    await shot(opened).toMatchScreenshot('confirm-reset-artifacts', { kind: 'DATA' });
  });

  it('reset-target-artifacts sent: the second press resets the artifacts cache, and the list is read again', async () => {
    const { opened, card } = await render(DECLARED);
    await card.getByRole('button', { name: 'Reset artifacts cache…' }).click();
    await card.getByRole('button', { name: 'Reset artifacts cache', exact: true }).click();
    await opened.idle();
    const reset = one('POST', `${TARGET}/node-mirror/reset`);
    // `a target without an artifacts mirror`'s recorded request: the artifacts option.
    expect(reset.request.body).toEqual({ mirror: 'artifacts' });
    reset.flush(await goldenMaster(WITHOUT_ARTIFACTS_MIRROR, 'resetTargetNodeMirror', SYSTEM), {
      status: 202,
      statusText: 'Accepted',
    });
    await opened.idle();
    await answer(opened, DECLARED);
    expect(reached()).toEqual(['ask-reset-target-artifacts:asked', 'reset-target-artifacts:sent']);
    await expect
      .element(card.getByRole('status'))
      .toMatchTextContent('Artifacts cache reset: the next builds fetch everything again.');
    await expect
      .element(card.getByRole('button', { name: 'Reset artifacts cache…' }))
      .toBeVisible();
    await shot(opened).toMatchScreenshot('artifacts-cache-reset', { kind: 'DATA' });
  });

  it('reset-target-artifacts sent: a refusal stays on the card', async () => {
    const { opened, card } = await render(DECLARED);
    await card.getByRole('button', { name: 'Reset artifacts cache…' }).click();
    await card.getByRole('button', { name: 'Reset artifacts cache', exact: true }).click();
    await opened.idle();
    const reset = one('POST', `${TARGET}/node-mirror/reset`);
    expect(reset.request.body).toEqual({ mirror: 'artifacts' });
    reset.flush(
      { code: 'UNKNOWN_MIRROR', message: 'no node mirror option artifacts' },
      { status: 400, statusText: 'Bad Request' },
    );
    await opened.settled();
    expect(reached()).toEqual(['ask-reset-target-artifacts:asked', 'reset-target-artifacts:sent']);
    await expect
      .element(card.getByRole('alert'))
      .toHaveTextContent('qits-system has no reset for this mirror.');
    expect(reads()).toHaveLength(0);
  });

  it('says whether the node mirror caches container images, as the recorded list says (qits-3005)', async () => {
    const { card } = await render(DECLARED);
    await expect
      .element(card)
      .toMatchTextContent('Image mirror: off · base images are pulled from the platform');
  });

  it.each(WIDTHS)(
    'edit-target sent: the image mirror is switched on, and the list is read again (%s)',
    async (width) => {
      const { opened, card } = await render(DECLARED);
      await card.getByRole('button', { name: 'Edit', exact: true }).click();
      const form = card.getByRole('form', { name: 'Edit lab' });
      const mirror = form.getByRole('checkbox', { name: 'Image mirror on the node' });
      await expect.element(mirror).not.toBeChecked();
      await expect
        .element(mirror)
        .toHaveAccessibleDescription(
          'The builder here pulls base images through the node’s cache. Only reads: image pushes still go straight to the registry. Turning it off keeps its cache.',
        );
      await expect.element(form.getByRole('button', { name: 'Save' })).toBeDisabled();
      await mirror.click();
      await expect.element(mirror).toBeChecked();
      await opened.settled();
      await shootWidth(opened.frame, 'edit-image-mirror', width);
      await form.getByRole('button', { name: 'Save' }).click();
      await opened.idle();
      const patch = one('PATCH', TARGET);
      // `a target without an image mirror`'s recorded request: the switch alone.
      expect(patch.request.body).toEqual({ imageMirror: true });
      patch.flush(await goldenMaster(WITHOUT_IMAGE_MIRROR, 'patchTarget', SYSTEM));
      await opened.idle();
      await answer(opened, DECLARED);
      expect(reached()).toEqual(['edit-target:sent']);
      await expect.element(card.getByRole('status')).toMatchTextContent('Saved.');
    },
  );

  it('ask-reset-target-images asked, kept: the first press asks, Keep image cache takes it back', async () => {
    const { opened, card } = await render(DECLARED);
    await card.getByRole('button', { name: 'Reset image cache…' }).click();
    await card.getByRole('button', { name: 'Keep image cache' }).click();
    await card.getByRole('button', { name: 'Reset image cache…' }).click();
    await opened.settled();
    expect(reached()).toEqual([
      'ask-reset-target-images:asked',
      'ask-reset-target-images:kept',
      'ask-reset-target-images:asked',
    ]);
    http.expectNone((request) => request.method === 'POST');
    await expect
      .element(card.getByRole('group', { name: 'Reset the image cache of lab' }))
      .toMatchTextContent(
        'The node’s image cache is deleted, so the next build on this target pulls its base images from the platform again.',
      );
    // The git and artifacts caches' resets wait while this one is asked.
    expect(card.getByRole('button', { name: 'Reset cache…' }).elements()).toHaveLength(0);
    expect(card.getByRole('button', { name: 'Reset artifacts cache…' }).elements()).toHaveLength(0);
    await shot(opened).toMatchScreenshot('confirm-reset-images', { kind: 'DATA' });
  });

  it('reset-target-images sent: the second press resets the image cache, and the list is read again', async () => {
    const { opened, card } = await render(DECLARED);
    await card.getByRole('button', { name: 'Reset image cache…' }).click();
    await card.getByRole('button', { name: 'Reset image cache', exact: true }).click();
    await opened.idle();
    const reset = one('POST', `${TARGET}/node-mirror/reset`);
    // `a target without an image mirror`'s recorded request: the images option.
    expect(reset.request.body).toEqual({ mirror: 'images' });
    reset.flush(await goldenMaster(WITHOUT_IMAGE_MIRROR, 'resetTargetNodeMirror', SYSTEM), {
      status: 202,
      statusText: 'Accepted',
    });
    await opened.idle();
    await answer(opened, DECLARED);
    expect(reached()).toEqual(['ask-reset-target-images:asked', 'reset-target-images:sent']);
    await expect
      .element(card.getByRole('status'))
      .toMatchTextContent(
        'Image cache reset: the next build pulls its base images from the platform again.',
      );
    await expect.element(card.getByRole('button', { name: 'Reset image cache…' })).toBeVisible();
    await shot(opened).toMatchScreenshot('image-cache-reset', { kind: 'DATA' });
  });

  it('reset-target-images sent: a refusal stays on the card', async () => {
    const { opened, card } = await render(DECLARED);
    await card.getByRole('button', { name: 'Reset image cache…' }).click();
    await card.getByRole('button', { name: 'Reset image cache', exact: true }).click();
    await opened.idle();
    const reset = one('POST', `${TARGET}/node-mirror/reset`);
    expect(reset.request.body).toEqual({ mirror: 'images' });
    reset.flush(
      { code: 'UNKNOWN_MIRROR', message: 'no node mirror option images' },
      { status: 400, statusText: 'Bad Request' },
    );
    await opened.settled();
    expect(reached()).toEqual(['ask-reset-target-images:asked', 'reset-target-images:sent']);
    await expect
      .element(card.getByRole('alert'))
      .toHaveTextContent('qits-system has no reset for this mirror.');
    expect(reads()).toHaveLength(0);
  });

  it('shows a target in maintenance: the chip, until when and why, which kind and who started it', async () => {
    const { opened, card } = await render(WITH_MAINTENANCE_SCHEDULE);
    await expect.element(card.getByText('In maintenance', { exact: true })).toBeVisible();
    await expect.element(card).toMatchTextContent('In maintenance until cleared (kernel upgrade)');
    await expect.element(card).toMatchTextContent(/Ad hoc · started by an-operator/);
    await expect.element(card.getByRole('button', { name: 'End maintenance' })).toBeVisible();
    expect(card.getByRole('button', { name: 'Start maintenance…' }).elements()).toHaveLength(0);
    await shot(opened).toMatchScreenshot('maintenance', { kind: 'DATA' });
  });

  it.each(['start-maintenance', 'maintenance-started'])(
    'start-target-maintenance sent: Start puts the target in maintenance, and the list is read again (%s)',
    async (picture) => {
      const { opened, card } = await render();
      await expect.element(card).toMatchTextContent('Not in maintenance.');
      await card.getByRole('button', { name: 'Start maintenance…' }).click();
      const form = card.getByRole('form', { name: 'Start maintenance on lab' });
      await userEvent.fill(form.getByLabelText('Until (optional)'), '2099-01-01T00:00');
      await userEvent.fill(form.getByRole('textbox', { name: 'Reason' }), 'kernel upgrade');
      await expect
        .element(form.getByRole('checkbox', { name: 'End running leases' }))
        .not.toBeChecked();
      await opened.settled();
      if (picture === 'start-maintenance') {
        await shot(opened).toMatchScreenshot('start-maintenance', { kind: 'DATA' });
      }
      await form.getByRole('button', { name: 'Start maintenance', exact: true }).click();
      await opened.idle();
      const sent = one('POST', MAINTENANCE);
      // `a connected target`'s recorded request: until 2099, its reason, and the leases drained.
      expect(sent.request.body).toEqual({
        until: new Date('2099-01-01T00:00').toISOString(),
        reason: 'kernel upgrade',
        leases: 'DRAIN',
      });
      sent.flush(await goldenMaster(CONNECTED, 'setTargetMaintenance', SYSTEM));
      await opened.idle();
      await answer(opened, WITH_MAINTENANCE_SCHEDULE);
      expect(reached()).toEqual(['start-target-maintenance:sent']);
      await expect
        .element(card.getByRole('status'))
        .toMatchTextContent('In maintenance: running leases finish, and no new lease starts here.');
      if (picture === 'maintenance-started') {
        await shot(opened).toMatchScreenshot('maintenance-started', { kind: 'DATA' });
      }
    },
  );

  it('start-target-maintenance sent: a refusal stays on the card, the form still open', async () => {
    const { opened, card } = await render();
    await card.getByRole('button', { name: 'Start maintenance…' }).click();
    const form = card.getByRole('form', { name: 'Start maintenance on lab' });
    await form.getByRole('button', { name: 'Start maintenance', exact: true }).click();
    await opened.idle();
    one('POST', MAINTENANCE).flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    expect(reached()).toEqual(['start-target-maintenance:sent']);
    await expect.element(card.getByRole('alert')).toHaveTextContent('This needs an admin role.');
    await expect.element(form).toBeVisible();
    expect(reads()).toHaveLength(0);
    await shot(opened).toMatchScreenshot('start-maintenance-refused', { kind: 'ERROR' });
  });

  it('end-target-maintenance sent: End maintenance ends the window, and the list is read again', async () => {
    const { opened, card } = await render(WITH_MAINTENANCE_SCHEDULE);
    await card.getByRole('button', { name: 'End maintenance' }).click();
    await opened.idle();
    one('DELETE', MAINTENANCE).flush(
      await goldenMaster(IN_MAINTENANCE, 'clearTargetMaintenance', SYSTEM),
    );
    await opened.idle();
    await answer(opened, CONNECTED_WITH_LEASES);
    expect(reached()).toEqual(['end-target-maintenance:sent']);
    await expect.element(card.getByRole('status')).toMatchTextContent('Maintenance ended.');
    await expect.element(card).toMatchTextContent('Not in maintenance.');
    await shot(opened).toMatchScreenshot('maintenance-ended', { kind: 'DATA' });
  });

  it.each(['maintenance-schedules', 'maintenance-schedule-removed'])(
    'remove-target-maintenance-schedule sent: the Schedules list the recurring windows, and Remove takes one away (%s)',
    async (picture) => {
      const { opened, card } = await render(WITH_MAINTENANCE_SCHEDULE);
      await card.getByRole('button', { name: 'Schedules' }).click();
      await opened.idle();
      one('GET', SCHEDULES).flush(
        await goldenMaster(WITH_MAINTENANCE_SCHEDULE, 'listTargetMaintenanceSchedules', SYSTEM),
      );
      await opened.settled();
      const table = card.getByRole('table', { name: 'lab maintenance schedules' });
      await expect.element(table).toMatchTextContent('Sat');
      await expect.element(table).toMatchTextContent('22:00–06:00 (next day) Europe/Berlin');
      await expect.element(table).toMatchTextContent('nightly backups');
      if (picture === 'maintenance-schedules') {
        await shot(opened).toMatchScreenshot('maintenance-schedules', { kind: 'DATA' });
      }
      await table.getByRole('button', { name: 'Remove' }).click();
      await opened.idle();
      // `a target with a maintenance schedule`'s recorded 204, which has no body.
      one('DELETE', SCHEDULE).flush(null, { status: 204, statusText: 'No Content' });
      await opened.idle();
      one('GET', SCHEDULES).flush(
        await goldenMaster(IN_MAINTENANCE, 'listTargetMaintenanceSchedules', SYSTEM),
      );
      await answer(opened, WITH_MAINTENANCE_SCHEDULE);
      expect(reached()).toEqual(['remove-target-maintenance-schedule:sent']);
      await expect.element(card.getByText('No recurring maintenance windows.')).toBeVisible();
      await expect.element(card.getByText('Schedule removed.')).toBeVisible();
      if (picture === 'maintenance-schedule-removed') {
        await shot(opened).toMatchScreenshot('maintenance-schedule-removed', { kind: 'DATA' });
      }
    },
  );

  it.each(['add-maintenance-schedule', 'maintenance-schedule-added'])(
    'add-target-maintenance-schedule sent: Add schedule sends the days, times and zone, and the Schedules are read again (%s)',
    async (picture) => {
      const { opened, card } = await render(WITH_MAINTENANCE_SCHEDULE);
      await card.getByRole('button', { name: 'Schedules' }).click();
      await opened.idle();
      one('GET', SCHEDULES).flush(
        await goldenMaster(IN_MAINTENANCE, 'listTargetMaintenanceSchedules', SYSTEM),
      );
      await opened.settled();
      await card.getByRole('button', { name: 'Add schedule…' }).click();
      const form = card.getByRole('form', { name: 'Add a maintenance schedule to lab' });
      await form.getByRole('checkbox', { name: 'Sat' }).click();
      await form.getByRole('checkbox', { name: 'Sun' }).click();
      await userEvent.fill(form.getByLabelText('Start', { exact: true }), '22:00');
      await userEvent.fill(form.getByLabelText('End', { exact: true }), '06:00');
      await userEvent.fill(form.getByRole('textbox', { name: 'Time zone' }), 'Europe/Berlin');
      await userEvent.fill(form.getByRole('textbox', { name: 'Reason' }), 'nightly backups');
      await opened.settled();
      if (picture === 'add-maintenance-schedule') {
        await shot(opened).toMatchScreenshot('add-maintenance-schedule', { kind: 'DATA' });
      }
      await form.getByRole('button', { name: 'Add schedule', exact: true }).click();
      await opened.idle();
      const sent = one('POST', SCHEDULES);
      // `a target in maintenance`'s recorded request.
      expect(sent.request.body).toEqual({
        days: ['SATURDAY', 'SUNDAY'],
        start: '22:00',
        end: '06:00',
        zone: 'Europe/Berlin',
        reason: 'nightly backups',
      });
      sent.flush(await goldenMaster(IN_MAINTENANCE, 'addTargetMaintenanceSchedule', SYSTEM), {
        status: 201,
        statusText: 'Created',
      });
      await opened.idle();
      one('GET', SCHEDULES).flush(
        await goldenMaster(WITH_MAINTENANCE_SCHEDULE, 'listTargetMaintenanceSchedules', SYSTEM),
      );
      await answer(opened, WITH_MAINTENANCE_SCHEDULE);
      expect(reached()).toEqual(['add-target-maintenance-schedule:sent']);
      await expect.element(card.getByText('Schedule added.')).toBeVisible();
      await expect
        .element(card.getByRole('table', { name: 'lab maintenance schedules' }))
        .toMatchTextContent('nightly backups');
      if (picture === 'maintenance-schedule-added') {
        await shot(opened).toMatchScreenshot('maintenance-schedule-added', { kind: 'DATA' });
      }
    },
  );

  it('recalculate-target-slots sent: a refusal stays on the card', async () => {
    const { opened, card } = await render();
    await card.getByRole('button', { name: 'Recalculate slots' }).click();
    await opened.idle();
    one('POST', `${TARGET}/slots/recalculate`).flush(null, {
      status: 403,
      statusText: 'Forbidden',
    });
    await opened.settled();
    expect(reached()).toEqual(['recalculate-target-slots:sent']);
    await expect.element(card.getByRole('alert')).toHaveTextContent('This needs an admin role.');
    await expect.element(card).toMatchTextContent('Slots · 2/6 slots in use');
    expect(reads()).toHaveLength(0);
    await shot(opened).toMatchScreenshot('recalculate-refused', { kind: 'ERROR' });
  });

  it('recalculate-target-slots sent: the answered total shows by memory, in place', async (context) => {
    // qits-system records `slots` and the recalculation from a later release than the pinned one.
    if (!(await recorded(SIZED_BY_MEMORY, 'recalculateTargetSlots'))) context.skip();
    const { opened, card } = await render();
    // The listed target: no setting, no memory figure, the runner's 6.
    await expect
      .element(card)
      .toMatchTextContent('Total: 6 slots · as the runner reports (setting –, memory –, runner 6)');
    await card.getByRole('button', { name: 'Recalculate slots' }).click();
    await opened.idle();
    one('POST', `${TARGET}/slots/recalculate`).flush(
      await goldenMaster(SIZED_BY_MEMORY, 'recalculateTargetSlots', SYSTEM),
    );
    await opened.settled();
    expect(reached()).toEqual(['recalculate-target-slots:sent']);
    // The answer replaces the row: nothing is read again.
    expect(reads()).toHaveLength(0);
    const line = '5 slots · by memory (setting –, memory 5, runner 6)';
    await expect.element(card).toMatchTextContent(`Total: ${line}`);
    await expect.element(card).toMatchTextContent('Slots · 0/5 slots in use');
    await expect.element(card.getByRole('status')).toHaveTextContent(`Recalculated: ${line}.`);
    await shot(opened).toMatchScreenshot('recalculated', { kind: 'DATA' });
  });

  it.each(['rotate', 'rotated'])(
    'rotate-target-token sent: a rotation shows the new one-time install line (%s)',
    async (picture) => {
      const { opened, card } = await render();
      await card.getByRole('button', { name: 'Rotate registration token' }).click();
      const form = card.getByRole('form', { name: 'Rotate the registration token of lab' });
      await userEvent.fill(form.getByRole('textbox'), '2000');
      await expect.element(form).toMatchTextContent('Slots is a whole number from 0 to 1024.');
      await expect.element(form.getByRole('button', { name: 'Rotate' })).toBeDisabled();
      await userEvent.fill(form.getByRole('textbox'), '2');
      await opened.settled();
      if (picture === 'rotate') {
        await shot(opened).toMatchScreenshot('rotate', { kind: 'DATA' });
      }
      await form.getByRole('button', { name: 'Rotate' }).click();
      await opened.idle();
      const rotate = one('POST', `${TARGET}/registration-token`);
      expect(rotate.request.body).toEqual({ slots: 2 });
      rotate.flush(await goldenMaster(REGISTERED_RUNNER, 'rotateTargetRegistrationToken', SYSTEM));
      await opened.idle();
      await answer(opened, CONNECTED_WITH_LEASES);
      expect(reached()).toEqual(['rotate-target-token:sent']);
      await expect.element(card.getByRole('button', { name: 'Copy install line' })).toBeVisible();
      if (picture === 'rotated') {
        await shot(opened).toMatchScreenshot('rotated', { kind: 'DATA' });
      }
    },
  );

  it('request-target-health-check sent: a refusal stays on the card', async () => {
    const { opened, card } = await render();
    await card.getByRole('button', { name: 'Run health check' }).click();
    await opened.idle();
    // `a declared target`'s recorded 409.
    one('POST', `${TARGET}/healthcheck`).flush(
      { code: 'TARGET_UNAVAILABLE', message: 'Target lab is not connected' },
      { status: 409, statusText: 'Conflict' },
    );
    await opened.settled();
    expect(reached()).toEqual(['request-target-health-check:sent']);
    await expect
      .element(card.getByRole('alert'))
      .toMatchTextContent('The target’s runner is not connected.');
    expect(reads()).toHaveLength(0);
    await shot(opened).toMatchScreenshot('health-check-refused', { kind: 'ERROR' });
  });

  it('request-target-health-check sent: a connected target takes it', async (context) => {
    if (!(await recorded(CONNECTED, 'requestTargetHealthCheck'))) context.skip();
    const { opened, card } = await render();
    await card.getByRole('button', { name: 'Run health check' }).click();
    await opened.idle();
    one('POST', `${TARGET}/healthcheck`).flush(
      await goldenMaster(CONNECTED, 'requestTargetHealthCheck', SYSTEM),
      { status: 202, statusText: 'Accepted' },
    );
    await opened.idle();
    // Its result publishes no event: the list is read again.
    await answer(opened, CONNECTED_WITH_LEASES);
    await expect.element(card.getByRole('status')).toMatchTextContent('Health check requested');
  });

  it('request-target-login-check sent: a refusal stays on the card', async () => {
    const { opened, card } = await render();
    await card.getByRole('button', { name: 'Check sign-in' }).click();
    await opened.idle();
    one('POST', `${TARGET}/login-check`).flush(
      { code: 'TARGET_UNAVAILABLE', message: 'Target lab is not connected' },
      { status: 409, statusText: 'Conflict' },
    );
    await opened.settled();
    expect(reached()).toEqual(['request-target-login-check:sent']);
    await expect
      .element(card.getByRole('alert'))
      .toMatchTextContent('The target’s runner is not connected.');
    await shot(opened).toMatchScreenshot('login-check-refused', { kind: 'ERROR' });
  });

  // The login check's 202 is not shown here: qits-system answers it with no body, and the
  // golden-master guard lets only a 204 flush nothing. Its pact row binds it, and the refusal
  // above reaches `request-target-login-check:sent`.

  it.for(['quarantined', 'greenlit'])(
    'greenlight-target sent: Greenlight lifts a quarantine (%s)',
    async (picture, context) => {
      if (!(await recorded(QUARANTINED, 'listTargets'))) context.skip();
      const { opened, card } = await render(QUARANTINED);
      await expect.element(card.getByText('Quarantined', { exact: true })).toBeVisible();
      // The quarantined card, its Greenlight shown.
      if (picture === 'quarantined') {
        await shot(opened).toMatchScreenshot('quarantined', { kind: 'DATA' });
      }
      await card.getByRole('button', { name: 'Greenlight' }).click();
      await opened.idle();
      one('POST', `${TARGET}/greenlight`).flush(
        await goldenMaster(QUARANTINED, 'greenlightTarget', SYSTEM),
      );
      await opened.idle();
      await answer(opened, DECLARED);
      expect(reached()).toEqual(['greenlight-target:sent']);
      if (picture === 'greenlit') {
        await shot(opened).toMatchScreenshot('greenlit', { kind: 'DATA' });
      }
    },
  );

  it('shows the last settled health check, each check with its verdict', async () => {
    const { opened, card } = await render(DECLARED);
    await card.getByRole('button', { name: 'Details' }).click();
    await opened.idle();
    one('GET', `${TARGET}/health`).flush(await goldenMaster(DECLARED, 'getTargetHealth', SYSTEM));
    await opened.settled();
    const checks = card
      .getByRole('listitem')
      .elements()
      .filter((item) => item.closest('[data-health]'))
      .map((item) => item.textContent?.trim());
    expect(checks).toEqual([
      expect.stringMatching(/Passed\s*docker/),
      expect.stringMatching(/Passed\s*login/),
      expect.stringMatching(/Passed\s*slots/),
    ]);
    await shot(opened).toMatchScreenshot('health', { kind: 'DATA' });
  });

  it.for(WIDTHS)(
    'lists a target’s leases, and reads them again after a lease of it changed (%s)',
    async (width, context) => {
      const pass = movableClock();
      if (!(await recorded(CONNECTED_WITH_LEASES, 'listLeases'))) context.skip();
      const { opened, card } = await render();
      await card.getByRole('button', { name: 'Leases' }).click();
      await opened.idle();
      one('GET', LEASES).flush(await goldenMaster(CONNECTED_WITH_LEASES, 'listLeases', SYSTEM));
      await answerPreparers(IDLE_PREPARER);
      await opened.settled();
      await expect
        .element(card.getByRole('region', { name: 'lab preparer' }))
        .toMatchTextContent('idle, limit 128 MB');
      const rows = card.getByRole('table', { name: 'lab leases' }).getByRole('row').elements();
      expect(rows).toHaveLength(3);
      expect(rows[0].textContent).toMatch(/Slot\s*Owner\s*Ref\s*State\s*Detail/);
      await shootWidth(opened.frame, 'leases', width);
      // Another target's lease reads nothing; this one's reads its leases again, not the list's
      // own events' answer only.
      await pass(REOPEN_DEBOUNCE_MS + 50);
      const stream = streams.at(-1)!;
      stream.onmessage?.({
        data: JSON.stringify({
          name: 'TargetLeaseChanged',
          payload: JSON.stringify({
            targetId: '00000000-0000-4000-8000-000000000009',
            targetName: 'other',
          }),
        }),
      });
      stream.onmessage?.({
        data: JSON.stringify({
          name: 'TargetLeaseChanged',
          payload: JSON.stringify({ targetId: ID, targetName: 'lab' }),
        }),
      });
      await pass(REFRESH_DEBOUNCE_MS + 100);
      await opened.idle();
      one('GET', LEASES).flush(await goldenMaster(CONNECTED_WITH_LEASES, 'listLeases', SYSTEM));
      await answerPreparers(IDLE_PREPARER);
      await answer(opened, CONNECTED_WITH_LEASES);
    },
  );

  /** The card with its Leases open; the preparers' read is left to the test. */
  async function leasesOpen() {
    const rendered = await render();
    await rendered.card.getByRole('button', { name: 'Leases' }).click();
    await rendered.opened.idle();
    one('GET', LEASES).flush(await goldenMaster(CONNECTED_WITH_LEASES, 'listLeases', SYSTEM));
    return { ...rendered, block: rendered.card.getByRole('region', { name: 'lab preparer' }) };
  }

  it('shows what the preparer runs and what waits there, on a phone too (qits-4253)', async () => {
    const { opened, block } = await leasesOpen();
    await answerPreparers(BUSY_PREPARER);
    await opened.settled();
    await expect
      .element(block)
      .toMatchTextContent('1000 MB held, waits for 2000 MB, limit 1000 MB');
    expect(block.getByRole('listitem').elements()).toHaveLength(2);
    await shot(opened).toMatchScreenshot('preparer-busy', { kind: 'DATA' });
    await page.viewport(390, 2000);
    await opened.settled();
    const section = block.element();
    expect(section.scrollWidth).toBeLessThanOrEqual(section.clientWidth);
  });

  it('scrolls the leases table inside its card on a phone, each id readable (qits-4374)', async () => {
    const { opened, card } = await leasesOpen();
    await answerPreparers(IDLE_PREPARER);
    await page.viewport(390, 2000);
    await opened.settled();
    const table = card.getByRole('table', { name: 'lab leases' });
    const box = table.element().parentElement!;
    // The table scrolls in its own box; neither the card nor the page scrolls sideways.
    expect(box.scrollWidth).toBeGreaterThan(box.clientWidth);
    expect(card.element().scrollWidth).toBeLessThanOrEqual(card.element().clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    // A recorded 36 character id takes two lines, not one for every two characters.
    const ref = table.getByRole('cell', { name: '00000000-0000-4000-8000-000000000006' });
    expect(ref.element().getBoundingClientRect().width).toBeGreaterThanOrEqual(192);
    const text = document.createRange();
    text.selectNodeContents(ref.element());
    expect(new Set([...text.getClientRects()].map((line) => line.top)).size).toBeLessThanOrEqual(2);
    // `leases` shows the table's start on a phone; this, its end.
    box.scrollLeft = box.scrollWidth;
    const detail = table.getByRole('columnheader', { name: 'Detail' }).element();
    expect(detail.getBoundingClientRect().right).toBeLessThanOrEqual(
      box.getBoundingClientRect().right + 1,
    );
    await shot(opened).toMatchScreenshot('leases-end', {
      kind: 'DATA',
      viewports: ['PHONE'],
      reason: 'the table scrolls sideways on a phone only',
    });
  });

  it('says when the preparer cannot be read, the leases beside it kept (qits-4253)', async () => {
    const { opened, card, block } = await leasesOpen();
    one('GET', PREPARERS).flush(null, { status: 503, statusText: 'Service Unavailable' });
    await opened.settled();
    await expect
      .element(block.getByRole('alert'))
      .toMatchTextContent('This target’s preparer could not be read.');
    await expect.element(card.getByRole('table', { name: 'lab leases' })).toBeVisible();
    await shot(opened).toMatchScreenshot('preparer-unavailable', { kind: 'ERROR' });
    // Retry, by keyboard.
    (block.getByRole('button', { name: 'Retry' }).element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    await opened.idle();
    await answerPreparers(IDLE_PREPARER);
    await opened.settled();
    await expect.element(block).toMatchTextContent('idle, limit 128 MB');
  });

  it('reads the install script on opening, and says so when it cannot', async () => {
    // qits-system records the script as a JSON string, not as the text/plain it serves, so no
    // screenshot shows it: the pact binds its status and media type, and this shot the refusal
    // (RUNNER_PLANE_UNCONFIGURED, a 503) a page meets while commissioning is not set up.
    const { opened, view } = await render();
    await view.getByRole('button', { name: 'View install script' }).click();
    await opened.idle();
    one('GET', `${LIST}/install.sh`).flush(null, {
      status: 503,
      statusText: 'Service Unavailable',
    });
    await opened.settled();
    await expect
      .element(view.getByRole('region', { name: 'Install script' }))
      .toMatchTextContent('The install script could not be read.');
    await shot(opened).toMatchScreenshot('install-script-unavailable', { kind: 'ERROR' });
  });

  it.each(['sign-in-code', 'sign-in-cancelled'])(
    'start-, submit-, cancel-target-sign-in sent: a sign-in is followed until it is cancelled (%s)',
    async (picture) => {
      const pass = movableClock();
      const { opened, card } = await render();
      await card.getByRole('button', { name: 'Sign in to Claude again' }).click();
      await opened.idle();
      const start = one('POST', `${TARGET}/sign-ins`);
      expect(start.request.body).toEqual({ harness: 'claude' });
      start.flush(await goldenMaster(CONNECTED, 'startTargetSignIn', SYSTEM), {
        status: 202,
        statusText: 'Accepted',
      });
      await opened.settled();
      const signIn = card.getByRole('group', { name: 'Claude sign-in' });
      await expect.element(signIn).toMatchTextContent('Starting the sign-in on the target…');
      // No event follows a sign-in: it is read again every 2 s while it has not settled.
      await pass(SIGN_IN_POLL_MS + 150);
      await opened.idle();
      expect(await answerFollows(opened)).toBe(1);
      await expect.element(signIn).toMatchTextContent('paste the code the browser shows');
      const link = signIn.getByRole('link', { name: 'Open the Claude sign-in page' });
      await expect.element(link).toBeVisible();
      expect(link.element().getAttribute('href')).toMatch(/^https:\/\/claude\.com\//);
      await userEvent.fill(signIn.getByRole('textbox'), 'contract-code#contract');
      if (picture === 'sign-in-code') {
        await shot(opened).toMatchScreenshot('sign-in-code', { kind: 'DATA' });
      }
      await signIn.getByRole('button', { name: 'Submit' }).click();
      await opened.idle();
      const code = one('POST', `${SIGN_IN}/code`);
      expect(code.request.body).toEqual({ code: 'contract-code#contract' });
      code.flush(await goldenMaster(AWAITING_CODE, 'submitTargetSignInCode', SYSTEM), {
        status: 202,
        statusText: 'Accepted',
      });
      await answerFollows(opened);
      // Once per state: the field waits until the sign-in moves.
      await expect.element(signIn.getByRole('textbox')).toBeDisabled();
      await expect
        .element(signIn)
        .toMatchTextContent('Code sent: waiting for the target to take it.');
      await signIn.getByRole('button', { name: 'Cancel sign-in' }).click();
      await opened.idle();
      one('DELETE', SIGN_IN).flush(
        await goldenMaster(AWAITING_CODE, 'cancelTargetSignIn', SYSTEM),
        {
          status: 202,
          statusText: 'Accepted',
        },
      );
      await answerFollows(opened);
      expect(reached()).toEqual([
        'start-target-sign-in:sent',
        'submit-target-sign-in-code:sent',
        'cancel-target-sign-in:sent',
      ]);
      await expect.element(signIn).toMatchTextContent('The sign-in was cancelled.');
      if (picture === 'sign-in-cancelled') {
        await shot(opened).toMatchScreenshot('sign-in-cancelled', { kind: 'DATA' });
      }
      // Settled: nothing reads it again.
      await pass(SIGN_IN_POLL_MS + 150);
      await opened.idle();
      http.expectNone((r) => r.url === SIGN_IN);
    },
  );

  it('follows the running sign-in a SIGN_IN_RUNNING refusal names', async () => {
    const { opened, card } = await render();
    await card.getByRole('button', { name: 'Sign in to Claude again' }).click();
    await opened.idle();
    one('POST', `${TARGET}/sign-ins`).flush(
      {
        code: 'SIGN_IN_RUNNING',
        message: 'A claude sign-in is running: 00000000-0000-4000-8000-000000000003',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await opened.idle();
    one('GET', SIGN_IN).flush(await goldenMaster(AWAITING_CODE, 'getTargetSignIn', SYSTEM));
    await opened.settled();
    await expect
      .element(card.getByRole('group', { name: 'Claude sign-in' }))
      .toMatchTextContent('paste the code the browser shows');
    await card.getByRole('button', { name: 'Cancel sign-in' }).click();
    await opened.idle();
    one('DELETE', SIGN_IN).flush(await goldenMaster(AWAITING_CODE, 'cancelTargetSignIn', SYSTEM), {
      status: 202,
      statusText: 'Accepted',
    });
    await answerFollows(opened);
  });

  it('reads the targets again on Refresh, and after a runner connected', async () => {
    const pass = movableClock();
    const { opened, view } = await render();
    await view.getByRole('button', { name: 'Refresh' }).click();
    await opened.idle();
    await answer(opened, CONNECTED_WITH_LEASES);
    // The stream opens after `DomainEvents`' reopen debounce.
    await pass(REOPEN_DEBOUNCE_MS + 50);
    expect(streams.length).toBeGreaterThan(0);
    streams.at(-1)!.onmessage?.({
      data: JSON.stringify({
        name: 'TargetConnectionChanged',
        payload: JSON.stringify({ targetId: ID }),
      }),
    });
    await opened.idle();
    expect(reads()).toHaveLength(0);
    // One read once the burst's debounce is over.
    await pass(REFRESH_DEBOUNCE_MS + 100);
    await opened.idle();
    await answer(opened, CONNECTED_WITH_LEASES);
  });

  it('reads the queued release count again after a RELEASE lease changed, and only then', async () => {
    const pass = movableClock();
    const { opened } = await render();
    await pass(REOPEN_DEBOUNCE_MS + 50);
    const stream = streams.at(-1)!;
    const changed = (payload: object) =>
      stream.onmessage?.({
        data: JSON.stringify({ name: 'TargetLeaseChanged', payload: JSON.stringify(payload) }),
      });
    // A WORKSPACE lease moves the list, not the queued count.
    changed({ targetId: ID, slotType: 'WORKSPACE', state: 'RUNNING' });
    await pass(REFRESH_DEBOUNCE_MS + 100);
    await opened.idle();
    expect(http.match((request) => request.urlWithParams === CAPACITY)).toHaveLength(0);
    await answer(opened, CONNECTED_WITH_LEASES);
    // A RELEASE lease queued with no target yet reads the count again, and the list.
    changed({ targetId: null, slotType: 'RELEASE', state: 'QUEUED' });
    await pass(REFRESH_DEBOUNCE_MS + 100);
    await opened.idle();
    const counts = http.match((request) => request.urlWithParams === CAPACITY);
    expect(counts).toHaveLength(1);
    counts[0].flush(await goldenMaster(RUNNING_RELEASE_LEASE, 'getTargetCapacity', SYSTEM));
    await answer(opened, CONNECTED_WITH_LEASES);
  });
});
