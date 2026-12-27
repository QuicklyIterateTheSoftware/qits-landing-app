import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, inject } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../../testing/golden-masters';
import { NodeSubnetsRead } from '$core/nodes/node-subnets-read';
import type { NodeSubnetsEntry, SubnetsAnswer } from '$core/nodes/nodes.consumes';
import { EDIT_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodeSubnets } from './node-subnets';

const WITHOUT = 'a node without a subnet for a swarm, asked by an admin';
const WITH = 'a node with a subnet for a swarm, asked by an admin';
const CONFLICTING = 'a node whose subnet for a swarm conflicts, asked by an admin';
const TWO_SWARMS = 'two swarms whose subnets conflict, asked by an admin';
const SWITCHING = 'a node that is being switched to a swarm, asked by an admin';
const SWITCHED = 'a node that was switched to a swarm, asked by an admin';
const FAILED = 'a node whose switch to a swarm failed, asked by an admin';
const NO_DOCKER = 'a node without Docker, with a subnet for a swarm, asked by an admin';
const AWAY = 'a node that is away, with a subnet for a swarm, asked by an admin';
const UNREPORTED = 'a node beside one whose agent does not report its subnets, asked by an admin';
const WRONG = 'nodes, asked by an admin with wrong values';
const API = '/nodes/api';
const PUT = `${API}/nodes/laptop/swarm-subnet`;
const POST = `${API}/nodes/laptop/swarm`;
/** Both conflicts of the subnet that the recordings of `CONFLICTING` have saved. */
const OVERLAPS = [
  '172.17.0.0/20 saved for laptop overlaps with 172.17.0.0/16 of the Docker network bridge of laptop',
  '172.17.0.0/20 saved for laptop overlaps with 172.17.0.0/16 of the Docker network bridge of platform',
];
const settle = () => new Promise((resolve) => setTimeout(resolve));
const recorded = (state: string) => nodesGoldenMaster<SubnetsAnswer>(state, 'listSubnets');
/** The recording of `state` with `change` made to the laptop, for what no recording has. */
const derived = (state: string, change: Partial<NodeSubnetsEntry>): SubnetsAnswer => {
  const { nodes, ...rest } = recorded(state);
  const [laptop, ...others] = nodes;
  return { ...rest, nodes: [{ ...laptop, ...change }, ...others] };
};

/** What the node's page does: it provides the read and hands in the node's part of it. */
@Component({
  imports: [NodeSubnets],
  providers: [NodeSubnetsRead],
  template: `<app-node-subnets
    node="laptop"
    [entry]="read.of('laptop')"
    [conflicts]="read.conflictsOf('laptop')"
  />`,
})
class Host {
  readonly read = inject(NodeSubnetsRead);
}

describe('NodeSubnets', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<Host>;

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) =>
    element().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  const lines = (selector: string) =>
    [...element().querySelectorAll(selector)].map((line) => line.textContent?.trim());
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const button = (label: string) =>
    [...element().querySelectorAll('button')].find((each) => each.textContent?.trim() === label);
  const press = async (label: string) => {
    const found = button(label);
    if (!found) throw new Error(`no button ${label}`);
    found.click();
    await redraw();
  };
  const field = (name: string) =>
    element().querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const type = async (name: string, value: string) => {
    field(name).value = value;
    field(name).dispatchEvent(new Event('input'));
    await redraw();
  };
  const question = () => element().querySelector('[role="alertdialog"]');
  const SWITCH = 'Switch to swarm…';
  const CONFIRM = 'Switch laptop to swarm';

  async function answer(body: string | SubnetsAnswer) {
    http.expectOne(`${API}/subnets`).flush(typeof body === 'string' ? recorded(body) : body);
    await redraw();
  }
  /** The page's Refresh, or an event: read again, and answered with `body`. */
  async function again(body: string | SubnetsAnswer) {
    fixture.componentInstance.read.reload();
    await redraw();
    await answer(body);
  }
  async function open(body?: string | SubnetsAnswer) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await redraw();
    if (body) await answer(body);
  }

  it('says nothing before the first answer, and that a node of no answer is not known', async () => {
    await open();
    expect(element().querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(element().querySelector('input')).toBeNull();
    await answer({ ...recorded(WITH), nodes: [] });
    expect(element().querySelector('[aria-busy="true"]')).toBeNull();
    expect(text('section')).toContain('Its subnets are not known.');
  });

  it('shows the Docker networks, with and without subnets', async () => {
    await open(WITH);
    expect(text('[data-swarm]')).toBe('no swarm');
    expect(text('[data-network="bridge"]')).toBe('bridge bridge 172.17.0.0/16');
    expect(text('[data-network="host"]')).toBe('host host no subnet');
    expect(text('[data-network="none"]')).toBe('none null no subnet');
    expect(element().querySelector('[data-as-of]')).toBeNull();
    expect(element().querySelector('[data-conflicts]')).toBeNull();
  });

  it('shows every subnet of a network, also IPv6, and names as text only', async () => {
    const network = {
      name: '<b>x</b>',
      driver: 'bridge',
      scope: 'local',
      subnets: ['172.30.0.0/16', 'fd00:1::/64'],
    } as NodeSubnetsEntry['networks'][number];
    await open(derived(WITH, { networks: [network] }));
    expect(lines('[data-network] td:last-child span')).toEqual(['172.30.0.0/16', 'fd00:1::/64']);
    expect(text('[data-network] th')).toBe('<b>x</b>');
    expect(element().querySelector('table b')).toBeNull();
  });

  it('shows the range of its swarm and its conflicts, and no form', async () => {
    await open(TWO_SWARMS);
    expect(text('[data-swarm]')).toBe('10.0.0.0/8');
    expect(text('[data-network-size]')).toBe('/24');
    expect(lines('[data-conflicts] [data-conflict]')).toEqual([
      '10.0.0.0/8 of the swarm of laptop overlaps with 10.0.0.0/8 of the swarm of platform',
    ]);
    expect(element().querySelector('input')).toBeNull();
    expect(button(SWITCH)).toBeUndefined();
  });

  it('offers nothing in a swarm that no manager here has described', async () => {
    await open(derived(WITH, { swarmState: 'active', swarm: null }));
    expect(text('[data-swarm]')).toBe('not known');
    expect(element().querySelector('input')).toBeNull();
    expect(button(SWITCH)).toBeUndefined();
  });

  it('says how old the values of a node that is away are, and when it reported none', async () => {
    await open(AWAY);
    expect(text('[data-as-of]')).toBe('Out of date: as of 2026-01-01 00:00 UTC');
    expect(text('[data-network="bridge"]')).toContain('172.17.0.0/16');
    await again(derived(WITH, { state: 'missing', swarmState: null, networks: [] }));
    expect(text('[data-subnets-missing]')).toBe('Its agent has not reported its subnets.');
    expect(element().querySelector('table')).toBeNull();
    expect(button(SWITCH)?.disabled).toBe(true);
  });

  it('fills the fields with the suggested subnet, and saves what is typed', async () => {
    await open(WITHOUT);
    expect(field('subnet').value).toBe('172.16.0.0/20');
    expect(field('networkSize').value).toBe('24');
    expect(text('section')).toContain('changes nothing on the node yet');
    expect(button(SWITCH)?.disabled).toBe(true);
    expect(text('[data-blocker]')).toBe('Save a subnet first.');
    await type('subnet', ' 172.16.16.0/20 ');
    await type('networkSize', '26');
    await press('Save subnet');
    const put = http.expectOne(PUT);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ subnet: '172.16.16.0/20', networkSize: 26 });
    expect(button('Saving…')?.disabled).toBe(true);
    put.flush(nodesGoldenMaster(WITH, 'putSwarmSubnet'));
    await redraw();
    // The answer is shown at once, before the subnets are read again.
    expect(field('subnet').value).toBe('172.16.16.0/20');
    expect(button(SWITCH)?.disabled).toBe(false);
    await answer(derived(WITH, { setting: { subnet: '172.16.16.0/20', networkSize: 26 } }));
    expect(field('networkSize').value).toBe('26');
    expect(button(SWITCH)?.disabled).toBe(false);
  });

  it('saves with Enter, once', async () => {
    await open(WITHOUT);
    for (let press = 0; press < 2; press++) {
      field('subnet').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    }
    await redraw();
    http.expectOne(PUT).flush(nodesGoldenMaster(WITHOUT, 'putSwarmSubnet'));
    await redraw();
    await answer(WITH);
  });

  it('names every conflict of a saved subnet as why it cannot be switched', async () => {
    await open(WITHOUT);
    await type('subnet', '172.17.0.0/20');
    await press('Save subnet');
    http.expectOne(PUT).flush(nodesGoldenMaster(CONFLICTING, 'putSwarmSubnet'));
    await redraw();
    const shown = () => {
      expect(button(SWITCH)?.disabled).toBe(true);
      expect(text('[data-blocker]')).toBe('The saved subnet overlaps with others.');
      expect(lines('[data-setting-conflicts] [data-conflict]')).toEqual(OVERLAPS);
    };
    shown();
    await answer(CONFLICTING);
    shown();
    // Plans are no conflicts of the node's own.
    expect(element().querySelector('[data-conflicts]')).toBeNull();
    // Another subnet that is typed has to be saved first.
    await type('subnet', '172.16.0.0/20');
    expect(text('[data-blocker]')).toBe('Save the subnet first.');
  });

  it('keeps the fields with the reason when it cannot be saved', async () => {
    await open(WITHOUT);
    await type('subnet', '172.16.0.1');
    await press('Save subnet');
    expect(text('[data-save-refusal]')).toBe(
      '“172.16.0.1” is no subnet. Write it as 172.16.0.0/20.',
    );
    await type('subnet', '172.16.0.1/20');
    await press('Save subnet');
    const refused = nodesGoldenMaster<{ message: string }>(WRONG, 'putSwarmSubnet');
    http.expectOne(PUT).flush(refused, { status: 400, statusText: 'Bad Request' });
    await redraw();
    await answer(WITHOUT);
    expect(text('[data-save-refusal]')).toBe(refused.message);
    expect(field('subnet').value).toBe('172.16.0.1/20');
    await press('Save subnet');
    http.expectOne(PUT).flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    await answer(WITHOUT);
    expect(text('[data-save-refusal]')).toBe(EDIT_FORBIDDEN);
  });

  it('does not switch while a field differs from what is saved', async () => {
    await open(WITH);
    expect(button(SWITCH)?.disabled).toBe(false);
    await type('networkSize', '25');
    expect(button(SWITCH)?.disabled).toBe(true);
    expect(text('[data-blocker]')).toBe('Save the subnet first.');
    await again(WITH);
    expect(field('networkSize').value).toBe('25');
    await type('networkSize', '24');
    expect(button(SWITCH)?.disabled).toBe(false);
    expect(element().querySelector('[data-blocker]')).toBeNull();
  });

  it('switches only after it was asked, with one request', async () => {
    await open(WITH);
    await press(SWITCH);
    const asked = question()!.textContent!.replace(/\s+/g, ' ');
    expect(asked).toContain('laptop becomes the manager of a new swarm');
    expect(asked).toContain('172.16.0.0/20');
    expect(asked).toContain('/24');
    expect(asked).toContain('The subnet cannot be changed afterwards');
    expect(asked).toContain('cannot leave the swarm from here');
    await press('Cancel');
    expect(question()).toBeNull();
    http.expectNone(POST);
    await press(SWITCH);
    http.expectNone(POST);
    const confirm = button(CONFIRM)!;
    confirm.click();
    confirm.click();
    await redraw();
    const post = http.expectOne(POST);
    expect(post.request.method).toBe('POST');
    expect(button('Switching…')?.disabled).toBe(true);
    post.flush(nodesGoldenMaster(WITH, 'createNodeSwarm'), {
      status: 202,
      statusText: 'Accepted',
    });
    await redraw();
    // At once, before the subnets are read again.
    expect(question()).toBeNull();
    expect(text('[data-switch]')).toContain('Requested: its agent does it within seconds.');
    expect(button(SWITCH)?.disabled).toBe(true);
    await answer(SWITCHING);
    expect(text('[data-blocker]')).toBe('A switch is under way.');
  });

  it.each([
    [
      'another subnet is saved',
      derived(WITH, { setting: { subnet: '172.16.16.0/20', networkSize: 24 } }),
    ],
    [
      'another network size is saved',
      derived(WITH, { setting: { subnet: '172.16.0.0/20', networkSize: 26 } }),
    ],
    ['the saved subnet conflicts', recorded(CONFLICTING)],
    ['a switch is under way', recorded(SWITCHING)],
  ])('takes the question back when %s', async (_, now) => {
    await open(WITH);
    await press(SWITCH);
    const confirm = button(CONFIRM)!;
    await again(WITH);
    expect(question()).not.toBeNull();
    await again(now);
    expect(question()).toBeNull();
    confirm.click();
    await redraw();
    http.expectNone(POST);
  });

  it('takes the question back when a field is changed, or the subnets cannot be read', async () => {
    await open(WITH);
    await press(SWITCH);
    await type('subnet', '172.16.32.0/20');
    expect(question()).toBeNull();
    await type('subnet', '172.16.0.0/20');
    expect(question()).toBeNull();
    await press(SWITCH);
    fixture.componentInstance.read.reload();
    await redraw();
    http.expectOne(`${API}/subnets`).flush(null, { status: 503, statusText: 'Unavailable' });
    await redraw();
    expect(question()).toBeNull();
    expect(text('[data-blocker]')).toBe('What is saved now is not known: refresh first.');
    expect(text('[data-subnets-problem]')).toContain('The last ones are shown.');
    await again(WITH);
    expect(button(SWITCH)?.disabled).toBe(false);
  });

  it('says a refusal in the service’s words, with every conflict once', async () => {
    await open(WITH);
    await press(SWITCH);
    await press(CONFIRM);
    const refused = nodesGoldenMaster<{ message: string }>(CONFLICTING, 'createNodeSwarm');
    http.expectOne(POST).flush(refused, { status: 409, statusText: 'Conflict' });
    await redraw();
    expect(question()).toBeNull();
    expect(text('[data-switch-refusal]')).toBe(refused.message);
    expect(lines('[data-setting-conflicts] [data-conflict]')).toEqual(OVERLAPS);
    await answer(CONFLICTING);
    expect(lines('[data-setting-conflicts] [data-conflict]')).toEqual(OVERLAPS);
  });

  it.each([
    [409, nodesGoldenMaster<{ message: string }>(UNREPORTED, 'createNodeSwarm')],
    [403, null],
  ])('says why a switch was refused with %i, and offers it again', async (status, refused) => {
    await open(WITH);
    await press(SWITCH);
    await press(CONFIRM);
    http.expectOne(POST).flush(refused, { status, statusText: 'Refused' });
    await redraw();
    await answer(WITH);
    expect(text('[data-switch-refusal]')).toBe(refused?.message ?? EDIT_FORBIDDEN);
    expect(element().querySelector('[data-setting-conflicts]')).toBeNull();
    await press(SWITCH);
    expect(element().querySelector('[data-switch-refusal]')).toBeNull();
  });

  it('shows a switch that runs, and one that failed, which can be asked for again', async () => {
    const { switch: requested } = recorded(SWITCHING).nodes[0];
    await open(derived(SWITCHING, { switch: { ...requested!, state: 'running' } }));
    expect(text('[data-switch]')).toBe(
      'The last switch, with 172.16.0.0/20 and networks of /24: Under way.',
    );
    expect(button(SWITCH)?.disabled).toBe(true);
    await again(FAILED);
    expect(text('[data-switch]')).toContain(
      'Failed: Docker cannot make the ingress network: operation not supported',
    );
    await press(SWITCH);
    await press(CONFIRM);
    http.expectOne(POST).flush(nodesGoldenMaster(FAILED, 'createNodeSwarm'), {
      status: 202,
      statusText: 'Accepted',
    });
    await redraw();
    await answer(SWITCHING);
    expect(text('[data-switch]')).toContain('Requested');
  });

  it('shows the last switch of a node in its swarm only when it is not done', async () => {
    await open(SWITCHED);
    expect(text('[data-swarm]')).toBe('172.16.0.0/20');
    expect(element().querySelector('[data-switch]')).toBeNull();
    const { switch: failed } = recorded(FAILED).nodes[0];
    await again(derived(SWITCHED, { switch: failed }));
    expect(text('[data-switch]')).toContain('Failed: Docker cannot make');
    expect(button(SWITCH)).toBeUndefined();
  });

  it('says that a node without Docker cannot be switched, in place of the button', async () => {
    await open(NO_DOCKER);
    expect(text('[data-no-swarm]')).toBe(
      'It has no Docker that answers, so it cannot be switched to a swarm.',
    );
    expect(button(SWITCH)).toBeUndefined();
    expect(text('section')).toContain('It has no Docker network.');
  });
});
