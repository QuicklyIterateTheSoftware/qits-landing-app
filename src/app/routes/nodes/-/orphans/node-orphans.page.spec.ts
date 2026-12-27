import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as nodesClient } from '../../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../../../testing/golden-masters';
import { EDIT_FORBIDDEN, READ_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodeOrphansPage } from './node-orphans.page';

const GIVEN_UP = 'a container that was given up, asked by an admin';
const ORPHAN = 'an orphan that nobody gave up, asked by an admin';
const DOCKER = 'a node with Docker, asked by an admin';
const NO_CONTAINER = 'no such container, asked by an admin';
const API = '/nodes/api';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('NodeOrphansPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NodeOrphansPage>;

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) =>
    element().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const press = async (label: string) => {
    const found = [...element().querySelectorAll('button')].find(
      (each) => each.textContent?.trim() === label,
    );
    if (!found) throw new Error(`no button ${label}`);
    found.click();
    await redraw();
  };

  async function list(answer: object | null, status = 200) {
    const read = http.expectOne(`${API}/orphans`);
    expect(read.request.method).toBe('GET');
    read.flush(answer, { status, statusText: status === 200 ? 'OK' : 'Refused' });
    await redraw();
  }

  async function open(answer: object | null, status = 200) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
        provideHeyApiClient(nodesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NodeOrphansPage);
    fixture.detectChanges();
    await redraw();
    await list(answer, status);
  }

  it('lists each orphan with its node, size, last consumer and when it goes', async () => {
    await open(nodesGoldenMaster(GIVEN_UP, 'listOrphans'));
    const row = text('[data-orphan]');
    expect(row).toBe(
      'laptop volume work 70.0 MiB qits-workspaces 2026-01-01 00:00 UTC 2026-01-01 00:00 UTC kept Remove…',
    );
    expect(element().querySelector('[data-orphan] a')?.getAttribute('href')).toBe('/nodes/laptop');
  });

  it('says “never” of an orphan nobody gave up', async () => {
    await open(nodesGoldenMaster(ORPHAN, 'listOrphans'));
    expect(text('[data-delete-at]')).toBe('never');
  });

  it('says so when there is none', async () => {
    await open(nodesGoldenMaster(DOCKER, 'listOrphans'));
    expect(element().textContent).toContain('No node has an orphan.');
  });

  it('names the roles a read needs', async () => {
    await open(null, 403);
    expect(text('[role="alert"]')).toBe(READ_FORBIDDEN);
  });

  it('removes one only once asked, by its node, kind and id', async () => {
    await open(nodesGoldenMaster(GIVEN_UP, 'listOrphans'));
    await press('Remove…');
    expect(text('[data-orphan] + [data-confirm] [role="status"]')).toBe(
      'Everything in it is lost for ever.',
    );
    await press('Remove it');
    const removal = http.expectOne(
      `${API}/orphans/laptop/volume/00000000-0000-4000-8000-000000000002`,
    );
    expect(removal.request.method).toBe('DELETE');
    removal.flush(nodesGoldenMaster(GIVEN_UP, 'removeOrphan'));
    await redraw();
    await list([nodesGoldenMaster(GIVEN_UP, 'removeOrphan')]);
    expect(text('[data-orphan]')).toContain('removing');
    expect([...element().querySelectorAll('[data-orphan] button')]).toHaveLength(0);
  });

  it('says why a removal was refused', async () => {
    await open(nodesGoldenMaster(GIVEN_UP, 'listOrphans'));
    await press('Remove…');
    await press('Remove it');
    http
      .expectOne(`${API}/orphans/laptop/volume/00000000-0000-4000-8000-000000000002`)
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    await list(nodesGoldenMaster(GIVEN_UP, 'listOrphans'));
    expect(text('[data-orphan-refusal]')).toBe(EDIT_FORBIDDEN);
    await press('Remove…');
    await press('Remove it');
    http
      .expectOne(`${API}/orphans/laptop/volume/00000000-0000-4000-8000-000000000002`)
      .flush(nodesGoldenMaster(NO_CONTAINER, 'removeOrphan'), {
        status: 404,
        statusText: 'Not Found',
      });
    await redraw();
    await list([]);
    expect(text('[data-orphan-refusal]')).toBe('This orphan is gone already.');
  });
});
