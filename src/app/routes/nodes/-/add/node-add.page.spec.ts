import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { of, Subject } from 'rxjs';
import { client as nodesClient } from '../../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../../testing/live-release';
import { NodeAddPage } from './node-add.page';

const NODES = 'nodes, asked by an admin';
const NOT_JOINED = 'a target that has not joined, asked by an admin';
const OUTSIDE = 'a target that has not joined, asked by an admin for a machine outside';
const NO_OUTSIDE = 'a service without a public address, asked by an admin for a machine outside';
const TAKEN = 'a node to create or rename whose name another has, asked by an admin';
const WRONG = 'nodes, asked by an admin with wrong values';
const API = '/nodes/api';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('NodeAddPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NodeAddPage>;

  const events = new Subject<QitsDomainEvent>();

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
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
  const field = <T extends HTMLElement>(name: string) =>
    element().querySelector<T>(`[name="${name}"]`)!;
  const alert = () => element().querySelector('[role="alert"]:not(ui-load-failure *)');

  async function open(target?: string) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
        provideHeyApiClient(nodesClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => events } },
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: of(convertToParamMap(target ? { target } : {})) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NodeAddPage);
    fixture.detectChanges();
    await settle();
    http.expectOne(`${API}/nodes`).flush(nodesGoldenMaster(NODES, 'listNodes'));
    await redraw();
  }

  const made = () =>
    nodesGoldenMaster<{ token: string; line: string }>(NOT_JOINED, 'createJoinToken');

  async function invite() {
    await press('Make the invite');
    http.expectOne(`${API}/join-tokens`).flush(made(), { status: 201, statusText: 'Created' });
    await redraw();
  }

  const type = (name: string, value: string) => {
    const input = field<HTMLInputElement>(name);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };

  it('offers a new machine, then the nodes that have not joined first', async () => {
    await open();
    const options = [...field<HTMLSelectElement>('target').options].map((o) => o.text.trim());
    expect(options).toEqual(['A new machine', 'spare', 'laptop (joined)', 'platform (joined)']);
    expect(field('name')).not.toBeNull();
    const target = field<HTMLSelectElement>('target');
    target.value = 'spare';
    target.dispatchEvent(new Event('change'));
    await redraw();
    expect(field('name')).toBeNull();
  });

  it('makes a node of a new machine with its invite, by its name alone (nodes-143)', async () => {
    await open();
    type('name', ' build-box ');
    await press('Make the invite');
    const post = http.expectOne(`${API}/join-tokens`);
    expect(post.request.body).toEqual({
      target: 'build-box',
      create: true,
      ttlMinutes: 60,
      memoryLimitMb: 128,
    });
    post.flush(made(), { status: 201, statusText: 'Created' });
    await redraw();
    const codes = [...element().querySelectorAll('code')].map((code) => code.textContent);
    expect(codes).toEqual([made().line]);
  });

  it.each([
    ['', 'Give the machine a name.'],
    ['Build_Box', 'A name has only small letters, digits and hyphens'],
  ])('says at the field why the name "%s" cannot be, and sends nothing', async (name, why) => {
    await open();
    type('name', name);
    await press('Make the invite');
    http.expectNone(`${API}/join-tokens`);
    expect(alert()?.id).toBe('name-refusal');
    expect(alert()?.textContent).toContain(why);
    expect(field('name').getAttribute('aria-describedby')).toContain('name-refusal');
    type('name', 'build-box');
    await redraw();
    expect(alert()).toBeNull();
  });

  it.each([
    ['taken', TAKEN, 409, 'There is a node of this name already.'],
    ['not allowed', WRONG, 400, null],
  ])('shows at the field that the name is %s', async (_, state, status, why) => {
    await open();
    type('name', 'laptop');
    await press('Make the invite');
    const refused = nodesGoldenMaster<{ message: string }>(state, 'createJoinToken');
    http.expectOne(`${API}/join-tokens`).flush(refused, { status, statusText: 'Refused' });
    await redraw();
    expect(element().querySelectorAll('[role="alert"]:not(ui-load-failure *)')).toHaveLength(1);
    expect(alert()?.id).toBe('name-refusal');
    expect(alert()?.textContent?.toLowerCase()).toContain((why ?? refused.message).toLowerCase());
    expect(field<HTMLInputElement>('name').value).toBe('laptop');
  });

  it('sends the target, the lifetime and the memory limit, and shows the one line to copy', async () => {
    await open('spare');
    expect(field<HTMLSelectElement>('target').value).toBe('spare');
    const lifetime = field<HTMLSelectElement>('lifetime');
    lifetime.value = '240';
    lifetime.dispatchEvent(new Event('change'));
    const memory = field<HTMLInputElement>('memory');
    memory.value = '256';
    memory.dispatchEvent(new Event('input'));
    await press('Make the invite');
    const post = http.expectOne(`${API}/join-tokens`);
    expect(post.request.body).toEqual({ target: 'spare', ttlMinutes: 240, memoryLimitMb: 256 });
    post.flush(made(), { status: 201, statusText: 'Created' });
    await redraw();
    const codes = [...element().querySelectorAll('code')].map((code) => code.textContent);
    expect(codes).toEqual([made().line]);
  });

  it('keeps the token out of the address, the storage and every attribute, and drops it with Done', async () => {
    await open('spare');
    await invite();
    const { token } = made();
    const attributes = [...element().querySelectorAll('*')].flatMap((each) =>
      [...each.attributes].map(({ value }) => value),
    );
    expect(attributes.filter((value) => value.includes(token))).toEqual([]);
    expect(TestBed.inject(Router).url).not.toContain(token);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(token);
    await press('Done');
    expect(element().textContent).not.toContain(token);
  });

  it('asks for a line for a machine outside, and shows it as it is', async () => {
    await open('spare');
    field<HTMLInputElement>('outside').click();
    await press('Make the invite');
    const post = http.expectOne(`${API}/join-tokens`);
    expect(post.request.body).toEqual({
      target: 'spare',
      ttlMinutes: 60,
      memoryLimitMb: 128,
      outside: true,
    });
    const answer = nodesGoldenMaster<{ line: string }>(OUTSIDE, 'createJoinToken');
    post.flush(answer, { status: 201, statusText: 'Created' });
    await redraw();
    const codes = [...element().querySelectorAll('code')].map((code) => code.textContent);
    expect(codes).toEqual([answer.line]);
  });

  it('says beside the checkbox why no machine outside can join, and keeps the form', async () => {
    await open('spare');
    const outside = field<HTMLInputElement>('outside');
    outside.click();
    const memory = field<HTMLInputElement>('memory');
    memory.value = '256';
    memory.dispatchEvent(new Event('input'));
    await press('Make the invite');
    const refused = nodesGoldenMaster<{ message: string }>(NO_OUTSIDE, 'createJoinToken');
    http.expectOne(`${API}/join-tokens`).flush(refused, { status: 409, statusText: 'Conflict' });
    await redraw();
    const alerts = [...element().querySelectorAll('[role="alert"]:not(ui-load-failure *)')];
    expect(alerts.map((each) => each.textContent?.trim())).toEqual([refused.message]);
    expect(outside.getAttribute('aria-describedby')).toBe(alerts[0].id);
    expect(outside.checked).toBe(true);
    expect(field<HTMLSelectElement>('target').value).toBe('spare');
    expect(field<HTMLInputElement>('memory').value).toBe('256');
    outside.click();
    await redraw();
    expect(alert()).toBeNull();
  });

  it('takes the invite back, offers to remove an unjoined node from the list, and removes it', async () => {
    await open('spare');
    await invite();
    await press('Take the invite back');
    const taken = http.expectOne(`${API}/nodes/spare/join-token`);
    expect(taken.request.method).toBe('DELETE');
    taken.flush(nodesGoldenMaster(NODES, 'revokeJoinToken'));
    await redraw();
    http.expectOne(`${API}/nodes`).flush(nodesGoldenMaster(NODES, 'listNodes'));
    await redraw();
    expect(element().textContent).toContain('The invite of spare is taken back.');
    expect(element().textContent).not.toContain(made().token);

    // Refusal keeps the banner and shows the reason.
    await press('Remove spare from the list');
    const refused = http.expectOne(`${API}/nodes/spare/entry`);
    expect(refused.request.method).toBe('DELETE');
    refused.flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(alert()?.textContent).toContain('Only an administrator');

    // Success removes the entry, reloads the list, and clears the chosen target.
    await press('Remove spare from the list');
    const deleted = http.expectOne(`${API}/nodes/spare/entry`);
    expect(deleted.request.method).toBe('DELETE');
    deleted.flush(nodesGoldenMaster(NODES, 'deleteNode'));
    await redraw();
    http
      .expectOne(`${API}/nodes`)
      .flush(
        nodesGoldenMaster<{ target: string }[]>(NODES, 'listNodes').filter(
          ({ target }) => target !== 'spare',
        ),
      );
    await redraw();
    expect(element().querySelector('[data-removed]')?.textContent?.trim()).toBe(
      'spare is removed from the list.',
    );
    expect(field<HTMLSelectElement>('target').value).toBe('');
  });

  it('does not offer to remove a joined node after taking its invite back', async () => {
    await open('laptop');
    await press('Make the invite');
    const joinedInvite = {
      ...made(),
      node: {
        ...nodesGoldenMaster<{ target: string; joinedAt: string | null }>(NODES, 'getNode'),
        target: 'laptop',
      },
    };
    http
      .expectOne(`${API}/join-tokens`)
      .flush(joinedInvite, { status: 201, statusText: 'Created' });
    await redraw();
    await press('Take the invite back');
    http
      .expectOne(`${API}/nodes/laptop/join-token`)
      .flush(nodesGoldenMaster(NODES, 'revokeJoinToken'));
    await redraw();
    http.expectOne(`${API}/nodes`).flush(nodesGoldenMaster(NODES, 'listNodes'));
    await redraw();
    expect(element().textContent).toContain('The invite of laptop is taken back.');
    const buttons = [...element().querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(buttons).not.toContain('Remove laptop from the list');
  });

  it('warns before a joined node is invited again, and checks the memory limit', async () => {
    await open('laptop');
    expect(element().querySelector('[data-rejoin]')?.textContent).toContain('takes the');
    const memory = field<HTMLInputElement>('memory');
    memory.value = '32';
    memory.dispatchEvent(new Event('input'));
    await press('Make the invite');
    expect(alert()?.textContent?.trim()).toBe(
      'The memory limit is a number of MB from 64 to 4096.',
    );
  });

  it('reads the list again when nodes changed, and keeps the chosen one', async () => {
    await open();
    const target = field<HTMLSelectElement>('target');
    target.value = 'spare';
    target.dispatchEvent(new Event('change'));
    events.next({ name: 'NodesChanged' } as QitsDomainEvent);
    await vi.waitFor(async () => {
      await redraw();
      http.expectOne(`${API}/nodes`).flush(nodesGoldenMaster(NODES, 'listNodes'));
    }, 4000);
    await redraw();
    expect(field<HTMLSelectElement>('target').value).toBe('spare');
  });

  it("reads again when nodes-control's live stream names a node (nodes-104)", async () => {
    const streams = new FakeLiveStreams();
    streams.readyAtOnce = true;
    TestBed.configureTestingModule({ providers: [streams.provider] });
    await open();
    http.expectNone(() => true);
    streams.open('of=nodes')[0].tell({ kind: 'nodes', ids: ['a-node'] });
    await redraw();
    http.expectOne(`${API}/nodes`).flush(nodesGoldenMaster(NODES, 'listNodes'));
    await redraw();
  });

  it('adds a public-endpoint node and shows the one-line install command cleanly (qits-5995)', async () => {
    await open();
    const peRadio = element().querySelector<HTMLInputElement>(
      'input[name="kind"][value="public-endpoint"]',
    )!;
    peRadio.click();
    await redraw();

    type('pe-name', 'edge-eu');
    type('pe-addresses', '203.0.113.10');
    await press('Add public endpoint');

    const post = http.expectOne(`${API}/public-endpoints`);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({
      name: 'edge-eu',
      addresses: ['203.0.113.10'],
      managementPort: 8443,
      ttlMinutes: 60,
      outside: true,
    });
    const invitation = nodesGoldenMaster<{ enrollToken: string; line: string }>(
      'a signed public-ingress release, asked by an admin',
      'createPublicEndpoint',
    );
    post.flush(invitation, { status: 201, statusText: 'Created' });
    await redraw();

    expect(element().querySelector('[data-made-public-endpoint]')?.textContent).toContain(
      'edge-eu',
    );
    expect(element().querySelector('[data-public-endpoint-line] code')?.textContent).toBe(
      invitation.line,
    );
    // Keeps secret out of URL and storage, and drops it on Done.
    expect(TestBed.inject(Router).url).not.toContain(invitation.enrollToken);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(
      invitation.enrollToken,
    );
    await press('Done');
    expect(element().textContent).not.toContain(invitation.enrollToken);
  });

  it('shows refusal beside the outside checkbox when public-endpoint outside is unavailable (qits-5995)', async () => {
    await open();
    element()
      .querySelector<HTMLInputElement>('input[name="kind"][value="public-endpoint"]')!
      .click();
    await redraw();

    type('pe-name', 'edge-eu');
    type('pe-addresses', '203.0.113.10');
    await press('Add public endpoint');

    const refused = nodesGoldenMaster<{ message: string }>(
      'a signed public-ingress release without a public address, asked by an admin',
      'createPublicEndpoint',
    );
    http
      .expectOne(`${API}/public-endpoints`)
      .flush(refused, { status: 409, statusText: 'Conflict' });
    await redraw();

    expect(element().querySelector('#pe-outside-refusal')?.textContent).toContain('outside=false');
  });
});
