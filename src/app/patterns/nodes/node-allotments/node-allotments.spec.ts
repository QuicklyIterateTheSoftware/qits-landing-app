import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { Subject } from 'rxjs';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../testing/live-release';
import type { AllotmentEntry } from '$core/nodes/nodes.consumes';
import { EDIT_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodeAllotments } from './node-allotments';

const ALLOTTED = 'a node with allotments, asked by an admin';
const API = '/nodes/api';
const RELEASE = 'dev-qits-release';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('NodeAllotments', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NodeAllotments>;
  let switched: number;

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
  const button = (label: string) => {
    const found = [...element().querySelectorAll('button')].find(
      (each) => each.textContent?.trim() === label,
    );
    if (!found) throw new Error(`no button ${label}`);
    return found;
  };
  const press = async (label: string) => {
    button(label).click();
    await redraw();
  };
  const recorded = () => nodesGoldenMaster<AllotmentEntry[]>(ALLOTTED, 'listAllotments');

  /** Answers the open read of the rows. */
  async function answer(rows: object = recorded()) {
    http.expectOne(`${API}/allotments?node=laptop`).flush(rows);
    await redraw();
  }

  async function open(rows: object = recorded(), applies = true) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => new Subject<QitsDomainEvent>() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NodeAllotments);
    switched = 0;
    fixture.componentInstance.switched.subscribe(() => switched++);
    fixture.componentRef.setInput('node', 'laptop');
    fixture.componentRef.setInput('applies', applies);
    fixture.detectChanges();
    await redraw();
    await answer(rows);
  }

  async function give(service: string, percent: string) {
    const [named, share] = element().querySelectorAll<HTMLInputElement>(
      'form[aria-label="Give a service a percentage"] input',
    );
    named.value = service;
    share.value = percent;
    await press('Set percentage');
  }

  it('shows what each service may use, uses and can still get', async () => {
    await open();
    const release = text(`[data-allotment="${RELEASE}"]`);
    expect(release).toContain('40 %, 3276 MiB');
    expect(release).toContain('0 MiB 6144 MiB 3276 MiB 40 %');
    expect(text('[data-allotment="qits-workspaces"]')).toContain('2048 MiB 6144 MiB 2457 MiB 55 %');
    expect(element().querySelector('[data-allotments-off]')).toBeNull();
  });

  it('says what is left when the others use all of theirs', async () => {
    const [release, workspaces] = recorded();
    await open([
      { ...release, percent: 100 },
      { ...workspaces, percent: 55 },
      { ...workspaces, service: 'another', percent: null, allottedMb: null, waits: true },
    ]);
    const kept = [...element().querySelectorAll('[data-kept]')].map((each) =>
      each.textContent?.trim(),
    );
    expect(kept).toEqual(['45 %', '0 %', '–']);
    expect(text('[data-allotment="another"]')).toContain('None: gets nothing new');
    expect(text('[data-allotment="another"]')).toContain('waits for memory');
  });

  it('says what the percentages would leave while they are off', async () => {
    const [, workspaces] = recorded();
    const free = { newJobMb: 6144, newPermanentMb: 6144 };
    await open(
      [
        { ...workspaces, ...free },
        { ...workspaces, ...free, service: 'another', percent: null, allottedMb: null },
      ],
      false,
    );
    expect(text('[data-allotment="qits-workspaces"]')).toContain('2048 MiB 6144 MiB 2457 MiB');
    expect(text('[data-allotment="another"]')).toContain('2048 MiB 0 MiB 0 MiB');
  });

  it('sets a percentage, and takes it back when its line is empty', async () => {
    await open();
    const label = `Edit percentage of ${RELEASE}`;
    await press(label);
    const field = () =>
      element().querySelector<HTMLInputElement>(`input[aria-label="Percentage of ${RELEASE}"]`)!;
    field().value = '101';
    await press('Save');
    expect(text('form [role="alert"]')).toBe('It is a whole number of percent from 0 to 100.');
    field().value = '45';
    await press('Save');
    const put = http.expectOne(`${API}/nodes/laptop/allotments/${RELEASE}`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ percent: 45 });
    put.flush(nodesGoldenMaster<object>(ALLOTTED, 'putAllotment'));
    await redraw();
    await answer();
    await press(label);
    field().value = ' ';
    await press('Save');
    const taken = http.expectOne(`${API}/nodes/laptop/allotments/${RELEASE}`);
    expect(taken.request.method).toBe('DELETE');
    taken.flush(null, { status: 204, statusText: 'No Content' });
    await redraw();
    await answer();
  });

  it('gives another service a percentage, and says why not', async () => {
    await open([]);
    expect(element().textContent).toContain('No service has a percentage or a container');
    await give('no name', '10');
    expect(text('[data-allotment-refusal]')).toContain('Name the service');
    await give(RELEASE, '');
    expect(text('[data-allotment-refusal]')).toContain('from 0 to 100');
    await give(RELEASE, '45');
    const refused = http.expectOne(`${API}/nodes/laptop/allotments/${RELEASE}`);
    refused.flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(text('[data-allotment-refusal]')).toBe(EDIT_FORBIDDEN);
    await press('Set percentage');
    http
      .expectOne(`${API}/nodes/laptop/allotments/${RELEASE}`)
      .flush(nodesGoldenMaster<object>(ALLOTTED, 'putAllotment'));
    await redraw();
    await answer();
    expect(element().querySelector('[data-allotment-refusal]')).toBeNull();
  });

  it('asks before it switches on, and names the services without a percentage', async () => {
    const [release, workspaces] = recorded();
    await open([release, { ...workspaces, percent: null, allottedMb: null }], false);
    expect(text('[data-allotments-off]')).toContain('These are switched off');
    await press('Switch on…');
    expect(text('[data-bare]')).toContain('qits-workspaces');
    await press('Leave them off');
    expect(element().querySelector('[role="alertdialog"]')).toBeNull();
    await press('Switch on…');
    await press('Switch on for laptop');
    const put = http.expectOne(`${API}/nodes/laptop/allotments`);
    expect(put.request.body).toEqual({ state: 'on' });
    put.flush(nodesGoldenMaster<object>(ALLOTTED, 'putAllotmentsState'));
    await redraw();
    await answer();
    expect(switched).toBe(1);
  });

  it('switches off at once', async () => {
    await open();
    await press('Switch off');
    const put = http.expectOne(`${API}/nodes/laptop/allotments`);
    expect(put.request.body).toEqual({ state: 'off' });
    put.flush(nodesGoldenMaster<object>(ALLOTTED, 'putAllotmentsState'));
    await redraw();
    await answer();
    expect(switched).toBe(1);
  });

  it("reads again when nodes-control's live stream names a node (nodes-104)", async () => {
    const streams = new FakeLiveStreams();
    streams.readyAtOnce = true;
    TestBed.configureTestingModule({ providers: [streams.provider] });
    await open([]);
    http.expectNone(() => true);
    streams.open('of=nodes')[0].tell({ kind: 'nodes', ids: ['a-node'] });
    await redraw();
    await answer();
    expect(text(`[data-allotment="${RELEASE}"]`)).toContain('40 %');
  });
});
