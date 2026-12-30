import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page } from 'vitest/browser';
import { SUBJECTS_URL } from '../../../../testing/adhoc';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';

/**
 * Screenshots of a person's page (`/people/:userId`) inside the shell (`openRoute`): the person
 * from qits-idp's "an admin signed in to the CLI" (`listUserSubjects`), their assigned work from
 * qits-projects, and the release requests they take part in from qits-release.
 *
 * Its exits, each followed once: an item (`open-person-assigned-item` `open`) and a release
 * request (`open-person-release-request` `open`).
 */
const PEOPLE_STATE = 'an admin signed in to the CLI';
const HELD = 'work of two projects that one agent holds';
const TAKES_PART = 'release requests of two projects a person takes part in';

describe('PersonPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  async function shown(width = 1140, height = 1100) {
    await page.viewport(width, height);
    const people = await goldenMaster<{ subject: string; username: string }[]>(
      PEOPLE_STATE,
      'listUserSubjects',
      'qits-idp',
    );
    const [person] = people;
    const opened = await openRoute(`/people/${person.subject}`);
    http.expectOne(SUBJECTS_URL).flush(people);
    const work = http.expectOne(`/projects/api/work?assigneeId=${person.subject}`);
    const requests = http.expectOne(
      `/release/api/release-requests?state=all&participant=${person.subject}&limit=21`,
    );
    return { opened, person, work, requests };
  }

  async function answered(width?: number, height?: number) {
    const { opened, person, work, requests } = await shown(width, height);
    const held = await goldenMaster(HELD, 'listWork');
    const taken = await goldenMaster(TAKES_PART, 'listReleaseRequests', 'qits-release');
    work.flush(held);
    requests.flush(taken);
    await opened.settled();
    return { opened, person, held, taken, view: page.elementLocator(opened.page) };
  }

  it.each(['person', 'shell menus'])(
    'lists the person’s work and release requests (%s)',
    async (picture) => {
      const { opened, person, held, taken, view } = await answered();
      await expect.element(view).toMatchTextContent(person.username);
      await expect.element(view).toMatchTextContent(held.entities[0].title);
      await expect.element(view).toMatchTextContent(taken.requests[0].qualifiedId);
      if (picture === 'person') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('person', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'person');
      }
    },
  );

  it('fits a phone without scrolling sideways', async () => {
    const { opened } = await answered(390, 1100);
    expect(opened.page.scrollWidth).toBeLessThanOrEqual(opened.page.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });

  it('shows that the lists are loading', async () => {
    const { opened, work, requests } = await shown();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('loading', { kind: 'PENDING' });
    for (const read of [work, requests]) {
      read.flush(null, { status: 500, statusText: 'Server Error' });
    }
    await opened.settled();
  });

  it('says which lists could not be read', async () => {
    const { opened, work, requests } = await shown();
    for (const read of [work, requests]) {
      read.flush(null, { status: 500, statusText: 'Server Error' });
    }
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('The work of this person could not be read.');
    await expect
      .element(view)
      .toMatchTextContent('The release requests of this person could not be read.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('error', { kind: 'ERROR' });
  });

  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
  }

  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it('open-person-assigned-item open: an item opens its page', async () => {
    const { opened, held, view } = await answered();
    const [item] = held.entities;
    await view.getByRole('link', { name: item.title }).click();
    await leftFor(opened);
    expect(reached()).toEqual(['open-person-assigned-item:open']);
    expect(TestBed.inject(Router).url).toBe(`/work/detail/${item.qualifiedId}`);
  });

  it('open-person-release-request open: a request opens its page', async () => {
    const { opened, taken, view } = await answered();
    const [request] = taken.requests;
    await view.getByRole('link', { name: request.qualifiedId }).click();
    await leftFor(opened);
    expect(reached()).toEqual(['open-person-release-request:open']);
    expect(TestBed.inject(Router).url).toBe(`/releases/requests/${request.qualifiedId}`);
  });
});
