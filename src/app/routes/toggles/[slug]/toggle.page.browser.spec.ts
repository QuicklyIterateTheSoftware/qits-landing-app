import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { workLink } from '$core/work/work-briefs';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';

const ADMIN = 'a toggle is declared, asked by an admin';
const MALFORMED = 'a toggle is declared, sent malformed rules by an admin';
const STALE = "a toggle's rules changed since an admin read them";
const UNDECLARED = 'a toggle slug is not declared';
const RETIRING = 'a toggle has an open removal ticket, asked by an admin';
const TOGGLES = 'qits-toggles';
const SMOKE = '/toggles/api/toggles/toggles-smoke';
const RULES = `${SMOKE}/rules`;
const PEOPLE = '/idp/api/user-subjects';
const IDP = 'qits-idp';
const PEOPLE_ADMIN = 'an admin signed in to the CLI';

/**
 * Screenshots of one toggle's rule editor (qits-2704) inside the shell, with no project open. Its
 * read (`getToggle`) is answered with qits-toggles' "a toggle is declared, asked by an admin" (the
 * smoke toggle at version 0, its one STATIC rule, never used by a deployed pact, no removal ticket),
 * or with "a toggle has an open removal ticket, asked by an admin" (qits-2726: last used at the
 * frozen instant, its removal ticket `qits-1` a link to the item); a save (`putToggleRules`) with the same state's
 * answer (version 1), or refused: 409 from "a toggle's rules changed since an admin read them", 400
 * from "a toggle is declared, sent malformed rules by an admin" (the rule at position 0), and 403 (no
 * body). An undeclared slug is "a toggle slug is not declared" (404).
 *
 * The people a USER rule can name (`listUserSubjects`, qits-idp, qits-2725) are qits-idp's "an admin
 * signed in to the CLI" once the pinned `@qits/idp-golden-masters` records it and the pact holds it;
 * until then every state is answered 403, the picker is hidden, and `user-picker` skips itself.
 * `user-picker-refused` is the 403 on purpose.
 */
describe('TogglePage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    // The app's own work link (`open-work-ref:opened`, `app.config.ts`' `provideWorkReferences()`),
    // so the removal ticket links to the item's page.
    TestBed.configureTestingModule({ providers: [provideAppRoute(), workLink] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /** The outcomes the test reached, as their marks name them. */
  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  /** qits-idp's recorded people, or undefined while the pinned golden masters predate the door. */
  const recordedPeople = () =>
    goldenMaster(PEOPLE_ADMIN, 'listUserSubjects', IDP).catch(() => undefined);

  /** The people read: the recorded people, or 403 when `refused` or nothing is recorded yet. */
  async function answerPeople(refused = false) {
    const request = http.expectOne(PEOPLE);
    const recorded = refused ? undefined : await recordedPeople();
    if (recorded === undefined) {
      request.flush(null, { status: 403, statusText: 'Forbidden' });
      return;
    }
    request.flush(await goldenMaster(PEOPLE_ADMIN, 'listUserSubjects', IDP));
  }

  async function open(state = ADMIN, refused = false): Promise<OpenedRoute> {
    await page.viewport(1140, 900);
    const opened = await openRoute('/toggles/toggles-smoke');
    http.expectOne(SMOKE).flush(await goldenMaster(state, 'getToggle', TOGGLES));
    await answerPeople(refused);
    await opened.settled();
    return opened;
  }

  /** Presses Save and answers it with `flush`. */
  async function save(
    opened: OpenedRoute,
    flush: (request: ReturnType<HttpTestingController['expectOne']>) => Promise<void> | void,
  ) {
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Save' }).click();
    await opened.idle();
    const request = http.expectOne((r) => r.method === 'PUT' && r.url === RULES);
    await flush(request);
    await opened.settled();
    return request;
  }

  it.each(['rules', 'draft', 'saved', 'shell menus'])(
    'shows the ordered rules, the default last, and edits them in a draft (%s)',
    async (picture) => {
      const opened = await open();
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { name: 'toggles-smoke', exact: true }))
        .toBeVisible();
      await expect.element(view).toMatchTextContent('version 0');
      await expect.element(view).toMatchTextContent('Last used: never by a deployed pact');
      expect(view.getByRole('button', { name: 'qits-1' }).elements()).toHaveLength(0);
      const rules = view.getByRole('list', { name: 'Rules' });
      expect(rules.getByRole('listitem').elements()).toHaveLength(1);
      await expect.element(rules.getByRole('listitem', { name: 'Rule 1: Default' })).toBeVisible();
      // The default cannot be removed or moved.
      expect(rules.getByRole('button', { name: 'Remove' }).elements()).toHaveLength(0);
      if (picture === 'rules') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('rules', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'rules');
      }

      await view.getByRole('button', { name: 'Add user rule' }).click();
      await view.getByRole('button', { name: 'Add time rule' }).click();
      await view
        .getByRole('textbox', { name: /type subjects/ })
        .fill('tok-project-agent-qits-developer');
      await view.getByRole('textbox', { name: /From/ }).fill('2026-12-01T00:00:00Z');
      expect(rules.getByRole('listitem').elements()).toHaveLength(3);
      await expect.element(rules.getByRole('listitem', { name: 'Rule 3: Default' })).toBeVisible();
      if (picture === 'draft') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('draft', { kind: 'DATA' });
      }

      const request = await save(opened, async (r) =>
        r.flush(await goldenMaster(ADMIN, 'putToggleRules', TOGGLES)),
      );
      expect(request.request.body).toEqual({
        version: 0,
        rules: [
          { kind: 'USER', value: true, userSubjects: ['tok-project-agent-qits-developer'] },
          { kind: 'TIME', value: true, afterInstant: '2026-12-01T00:00:00Z' },
          { kind: 'STATIC', value: false },
        ],
      });
      await expect.element(view.getByRole('status')).toMatchTextContent('Saved.');
      if (picture === 'saved') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('saved', { kind: 'DATA' });
      }
    },
  );

  it('edit-toggle-rules moved, removed: Down moves a rule, Remove drops it, in the draft', async () => {
    const opened = await open();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Add user rule' }).click();
    await view.getByRole('button', { name: 'Add time rule' }).click();
    const rules = view.getByRole('list', { name: 'Rules' });
    await expect.element(rules.getByRole('listitem', { name: 'Rule 1: User' })).toBeVisible();
    await rules
      .getByRole('listitem', { name: 'Rule 1: User' })
      .getByRole('button', { name: 'Down' })
      .click();
    await opened.settled();
    await expect.element(rules.getByRole('listitem', { name: 'Rule 1: Time' })).toBeVisible();
    await expect.element(rules.getByRole('listitem', { name: 'Rule 2: User' })).toBeVisible();
    await rules
      .getByRole('listitem', { name: 'Rule 1: Time' })
      .getByRole('button', { name: 'Remove' })
      .click();
    await opened.settled();
    expect(rules.getByRole('listitem').elements()).toHaveLength(2);
    await expect.element(rules.getByRole('listitem', { name: 'Rule 1: User' })).toBeVisible();
    expect(reached()).toEqual([
      'edit-toggle-rules:added',
      'edit-toggle-rules:added',
      'edit-toggle-rules:moved',
      'edit-toggle-rules:removed',
    ]);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('draft-edited', { kind: 'DATA' });
  });

  it('back-to-toggles list: the back link opens the toggles', async () => {
    const opened = await open();
    await page.elementLocator(opened.page).getByRole('link', { name: '← Toggles' }).click();
    await opened.idle();
    // The list is its own spec's: its read is only a status here.
    http.expectOne('/toggles/api/toggles').flush(null, { status: 503, statusText: 'Unavailable' });
    await opened.settled();
    expect(TestBed.inject(Router).url).toBe('/toggles');
    expect(reached()).toEqual(['back-to-toggles:list']);
  });

  it('shows the last use by a deployed pact and links the open removal ticket', async () => {
    const opened = await open(RETIRING);
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('Last used: 1 Jan 2026 00:00:00Z');
    await expect.element(view.getByRole('button', { name: 'qits-1' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('removal-ticket', { kind: 'DATA' });
    await view.getByRole('button', { name: 'qits-1' }).click();
    await expect
      .element(view.getByRole('tooltip').getByRole('link', { name: 'qits-1' }))
      .toHaveAttribute('href', '/work/detail/qits-1');
    await commands.parkPointer();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('work-item-popover-open', {
        kind: 'DATA',
        viewports: ['DESKTOP'],
        reason: 'work-ref popover layout is covered in work-ref.browser.spec.ts',
      });
  });

  it.each(['conflict', 'reloaded'])(
    'says someone else changed the rules (409) and reloads them (%s)',
    async (picture) => {
      const opened = await open();
      const view = page.elementLocator(opened.page);
      await save(opened, async (r) =>
        r.flush(await goldenMaster(STALE, 'putToggleRules', TOGGLES), {
          status: 409,
          statusText: 'Conflict',
        }),
      );
      await expect
        .element(view.getByRole('alert'))
        .toMatchTextContent('Someone else changed these rules since you opened them.');
      if (picture === 'conflict') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('conflict', { kind: 'ERROR' });
      }
      await view.getByRole('button', { name: 'Reload' }).click();
      await opened.idle();
      http.expectOne(SMOKE).flush(await goldenMaster(ADMIN, 'getToggle', TOGGLES));
      await opened.settled();
      expect(view.getByRole('alert').elements()).toHaveLength(0);
      expect(reached()).toContain('reload-toggle-rules:reloaded');
      if (picture === 'reloaded') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('reloaded', { kind: 'DATA' });
      }
    },
  );

  it('says changing rules needs qits:admin or the delivery desk (403)', async () => {
    const opened = await open();
    const view = page.elementLocator(opened.page);
    await save(opened, (r) => r.flush(null, { status: 403, statusText: 'Forbidden' }));
    await expect
      .element(view.getByRole('alert'))
      .toMatchTextContent('Changing rules needs qits:admin, qits:admin-agent or qits:desk-admin.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('forbidden', { kind: 'ERROR' });
  });

  it('shows a 400 beside the rule it names', async () => {
    const opened = await open();
    const view = page.elementLocator(opened.page);
    await save(opened, async (r) =>
      r.flush(await goldenMaster(MALFORMED, 'putToggleRules', TOGGLES), {
        status: 400,
        statusText: 'Bad Request',
      }),
    );
    const first = view.getByRole('listitem', { name: 'Rule 1: Default' });
    await expect
      .element(first.getByRole('alert'))
      .toMatchTextContent('the STATIC rule must be the last one');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('refused', { kind: 'ERROR' });
  });

  it('says an undeclared slug is declared nowhere (404)', async () => {
    await page.viewport(1140, 900);
    const opened = await openRoute('/toggles/no-such-toggle');
    await answerPeople();
    http
      .expectOne('/toggles/api/toggles/no-such-toggle')
      .flush(await goldenMaster(UNDECLARED, 'getToggle', TOGGLES), {
        status: 404,
        statusText: 'Not Found',
      });
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.page).getByRole('status'))
      .toMatchTextContent('No toggle is declared as “no-such-toggle”.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('undeclared', { kind: 'NO_DATA' });
  });

  it('adds a person picked by username, and names the subjects it knows (qits-2725)', async (context) => {
    // qits-idp records the state from its qits-2725 release on: until the pin reaches it (and the
    // pact holds it), the reader refuses it and the test skips itself.
    const people = (await recordedPeople()) as { subject: string; username: string }[] | undefined;
    if (!people?.length) context.skip();
    const person = people![0];
    const opened = await open();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Add user rule' }).click();
    await view
      .getByRole('textbox', { name: /type subjects/ })
      .fill('tok-project-agent-qits-developer');
    await view.getByRole('combobox', { name: 'Add a person' }).selectOptions(person.username);
    await expect
      .element(view.getByLabelText('Subjects of rule 1'))
      .toMatchTextContent(person.username);
    await expect
      .element(view.getByLabelText('Subjects of rule 1'))
      .toMatchTextContent(/not a person/);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('user-picker', { kind: 'DATA' });
  });

  it('offers typing alone when the people cannot be listed (403)', async () => {
    const opened = await open(ADMIN, true);
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Add user rule' }).click();
    expect(view.getByRole('combobox', { name: 'Add a person' }).elements()).toHaveLength(0);
    await expect
      .element(view)
      .toMatchTextContent('People cannot be listed with this sign-in; type their ids.');
    await expect.element(view.getByRole('textbox', { name: /type subjects/ })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('user-picker-refused', { kind: 'DATA' });
  });
});
