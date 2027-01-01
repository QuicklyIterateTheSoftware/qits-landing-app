import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { of, Subject } from 'rxjs';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../testing/live-release';
import { localMinute } from '$core/nodes/node-maintenance';
import type { NodeDetails, NodeResourcesEntry } from '$core/nodes/nodes.consumes';
import { EDIT_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodePage } from './node.page';

const NODES = 'nodes, asked by an admin';
const NONE = 'no nodes, asked by an admin';
const NOT_JOINED = 'a target that has not joined, asked by an admin';
const WRONG = 'nodes, asked by an admin with wrong values';
const RESOURCES = 'the resources of nodes, asked by an agent of the platform';
const DOCKER = 'a node with Docker, asked by an admin';
/**
 * The node's containers. nodes-control recorded the list of a known node only as asked with
 * `consumer` too (`?consumer=qits-workspaces&node=laptop`); the page asks by `node` alone, which
 * answers the same rows here.
 */
const RUNNING = 'a running container, asked by an admin';
const ALLOTTED = 'a node with allotments, asked by an admin';
const CLEANED = 'a node with unused images, asked by an admin';
const MAINTAINED = 'a node in maintenance, asked by an admin';
const UNWELL = 'a node whose health check fails, asked by an admin';
const NO_SWARM = 'a node without a subnet for a swarm, asked by an admin';
const WITH_SUBNET = 'a node with a subnet for a swarm, asked by an admin';
const TWO_SWARMS = 'two swarms whose subnets conflict, asked by an admin';
const MIRROR_AGENT = 'a node whose mirror its agent has, asked by an admin';
const MANAGED = 'a node with managed platform objects, asked by an admin';
const TERMINAL_GLANCES = 'a node with a live glances terminal, asked by an admin';
const BACKUP_CONFIGURED =
  'a Docker node configured as backup host and restore-test node, asked by an admin';
const API = '/nodes/api';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('NodePage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NodePage>;
  let node: string;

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

  const RECORDED = nodesGoldenMaster<NodeResourcesEntry[]>(RESOURCES, 'listNodeResources');
  const text = (selector: string) =>
    element().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();

  const subnets = (state = NO_SWARM) => nodesGoldenMaster<object>(state, 'listSubnets');

  /**
   * Answers one round of the page's reads, the node itself with `read`; null refuses the values or
   * the subnets.
   */
  async function answer(
    read: object,
    resources: object[] | null = RECORDED,
    used: object | null = subnets(),
  ) {
    http.expectOne(`${API}/nodes/${node}`).flush(read);
    http.expectOne(`${API}/nodes/${node}/paths`).flush(nodesGoldenMaster(NODES, 'listNodePaths'));
    http.expectOne(`${API}/nodes`).flush(nodesGoldenMaster(NODES, 'listNodes'));
    http
      .expectOne(`${API}/direct-connections`)
      .flush(nodesGoldenMaster(NODES, 'listDirectConnections'));
    http.expectOne(`${API}/suggestions`).flush(nodesGoldenMaster(NONE, 'listSuggestions'));
    const values = http.expectOne(`${API}/resources`);
    if (resources) values.flush(resources);
    else values.flush(null, { status: 503, statusText: 'Service Unavailable' });
    http
      .expectOne(`${API}/subnets`)
      .flush(used, used ? undefined : { status: 503, statusText: 'Service Unavailable' });
    await redraw();
    allotments();
    backup();
    mirror();
    containers();
    managed();
    cleanup();
    maintenance();
    await redraw();
  }

  /** Answers the open read of the backup configuration, if there is one. */
  function backup(body: object = nodesGoldenMaster(BACKUP_CONFIGURED, 'getBackup')) {
    for (const read of http.match(`${API}/backup`)) {
      read.flush(body);
    }
  }

  /** Answers the open reads of the node's managed platform objects, if any. */
  function managed() {
    for (const read of http.match(`${API}/nodes/${node}/images`)) {
      read.flush(nodesGoldenMaster(MANAGED, 'listNodeImages'));
    }
    for (const read of http.match(`${API}/nodes/${node}/volumes`)) {
      read.flush(nodesGoldenMaster(MANAGED, 'listNodeVolumes'));
    }
    for (const read of http.match(`${API}/nodes/${node}/configs`)) {
      read.flush(nodesGoldenMaster(MANAGED, 'listNodeConfigs'));
    }
    for (const read of http.match(`${API}/nodes/${node}/secrets`)) {
      read.flush(nodesGoldenMaster(MANAGED, 'listNodeSecrets'));
    }
  }

  /** Answers the open read of the node's mirror, if there is one. */
  function mirror(body: object = nodesGoldenMaster(MIRROR_AGENT, 'getNodeMirror')) {
    for (const read of http.match(`${API}/nodes/${node}/mirror`)) {
      read.flush(body);
    }
  }

  /** Answers the open read of the node's allotments, if there is one. */
  function allotments(rows: object = nodesGoldenMaster(ALLOTTED, 'listAllotments')) {
    for (const read of http.match((request) => request.url.includes(`${API}/allotments`))) {
      expect(read.request.urlWithParams).toContain(`node=${node}`);
      read.flush(rows);
    }
  }

  /** Answers every open read of the node's containers with the recorded running one. */
  function containers(rows: object = nodesGoldenMaster(RUNNING, 'listContainers')) {
    for (const read of http.match((request) => request.url.includes(`${API}/containers`))) {
      expect(read.request.urlWithParams).toContain(`node=${node}`);
      read.flush(rows);
    }
  }

  /** Answers the open read of the node's clean-up, if there is one; null refuses it. */
  function cleanup(answer: object | null = nodesGoldenMaster(CLEANED, 'getNodeCleanup')) {
    for (const read of http.match(`${API}/nodes/${node}/cleanup`)) {
      read.flush(answer, answer ? undefined : { status: 503, statusText: 'Service Unavailable' });
    }
  }

  /** Answers the open read of the node's maintenance windows, if there is one. */
  function maintenance(operation = 'endNodeMaintenance') {
    for (const read of http.match(`${API}/nodes/${node}/maintenance`)) {
      read.flush(nodesGoldenMaster<object>(MAINTAINED, operation));
    }
  }

  async function open(name: string) {
    node = name;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
        provideHeyApiClient(nodesClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => events } },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ node: name })) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NodePage);
    fixture.detectChanges();
    await redraw();
  }
  const laptop = () => nodesGoldenMaster<object>(NODES, 'getNode');

  it('shows its path, what its machine reported and its settings', async () => {
    await open('laptop');
    await answer(laptop());
    const text = element().textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('no answer from 192.168.1.5:27812');
    expect(text).toContain('100.97.0.2');
    expect(text).toContain('2026.1224.93000, UDP port 27812');
    expect(text).toContain('192.168.1.20 eth0, local network');
    expect(text).toContain('tcp/22');
    expect(text).toContain('128 MB');
  });

  it('says under its name that it is in maintenance, and takes it back when that ends (qits-5349)', async () => {
    await open('laptop');
    await answer(nodesGoldenMaster<object>(MAINTAINED, 'getNode'));
    expect(text('[data-in-maintenance]')).toBe(
      `in maintenance until ${localMinute('2026-01-01T00:00:00Z')} (kernel upgrade)`,
    );
    expect(text('app-node-maintenance h2')).toBe('Maintenance');
    await press('Remove');
    http
      .expectOne({
        method: 'DELETE',
        url: `${API}/nodes/laptop/maintenance/schedules/00000000-0000-4000-8000-000000000003`,
      })
      .flush(null, { status: 204, statusText: 'No Content' });
    await redraw();
    // The section and the page read again, and nothing else does.
    maintenance();
    http.expectOne(`${API}/nodes/laptop`).flush(laptop());
    await redraw();
    expect(element().querySelector('[data-in-maintenance]')).toBeNull();
  });

  it('says why it gets no new containers, and takes it back once it is well (nodes-145)', async () => {
    await open('laptop');
    const unwell = nodesGoldenMaster<NodeDetails>(UNWELL, 'getNode');
    await answer(unwell);
    const said = text('[data-unwell]');
    expect(said).toContain(
      `no new containers since ${localMinute(unwell.health!.since)}: ${unwell.health!.reason}`,
    );
    expect(said).toContain('What runs there goes on.');
    expect(said).toContain('Fix the cause on the machine');
    expect(said).not.toContain('by itself');
    await press('Refresh');
    await answer({ ...unwell, health: null });
    expect(element().querySelector('[data-unwell]')).toBeNull();
  });

  it('shows all values of its machine, and names what cannot be measured', async () => {
    await open('laptop');
    await answer(laptop());
    const section = text('app-node-resources');
    expect(section).toContain('Received less than a minute ago');
    expect(section).toContain('CPU 12.5% of 4 cores');
    expect(section).toContain('Memory 2.76 GiB of 7.76 GiB (36%) · 5.00 GiB available');
    expect(text('[data-container-memory]')).toBe(
      '1.50 GiB free of 5.76 GiB; container limits 3.00 GiB, everything else 1.26 GiB',
    );
    expect(text('[data-load]')).toBe('23.7 on 12 CPUs, of the host of its container');
    expect(text('[data-busy]')).toContain('17.3% in the last 30 s');
    expect(text('[data-disk-wait]')).toContain('93.4% of the last 30 s');
    expect(text('[data-cpu-wait]')).toContain('1.2% of the last 30 s');
    expect(text('[data-file-system="/"]')).toBe('/ 42% 92.0 GiB 129 GiB 233 GiB');
    expect(text('[data-file-system="/boot/efi"]')).toBe('/boot/efi 2% 6.12 MiB 505 MiB 511 MiB');
    expect(text('[data-unmeasurable="/home"]')).toBe(
      '/home not measurable: its agent cannot see it',
    );
    expect(text('[data-virtual-disk]')).toBeUndefined();
  });

  it('shows no load and no allotments of a nodes-control from before them', async () => {
    await open('laptop');
    const { allotmentsApply, ...node } = nodesGoldenMaster<Record<string, unknown>>(
      DOCKER,
      'getNode',
    );
    expect(allotmentsApply).toBe(false);
    await answer(
      node,
      RECORDED.map((entry) => {
        const { load, ...before } = entry;
        return before;
      }),
    );
    expect(element().querySelector('app-node-allotments')).toBeNull();
    expect(element().querySelector('[data-load]')).toBeNull();
    expect(text('app-node-resources')).toContain('CPU 12.5% of 4 cores Memory 2.76 GiB');
    expect(element().querySelector('app-node-containers')).not.toBeNull();
    // A section's failure is always there, and hidden while its read is well.
    const alerts = [...element().querySelectorAll('[role="alert"]')];
    expect(alerts.filter((alert) => !alert.closest('.hidden'))).toEqual([]);
  });

  it('shows the memory for each service of a node with Docker', async () => {
    await open('laptop');
    await answer(nodesGoldenMaster<object>(DOCKER, 'getNode'));
    expect(text('[data-allotment="dev-qits-release"]')).toContain('40 %');
  });

  it('says that the storage of a node in WSL2 is that of its virtual disk', async () => {
    await open('laptop');
    const node = nodesGoldenMaster<{ report: object }>(NODES, 'getNode');
    await answer({ ...node, report: { ...node.report, wsl2Nat: true } });
    expect(text('[data-virtual-disk]')).toContain('Windows may have less free');
  });

  it('shows old values with their age, and what is not known in words', async () => {
    await open('laptop');
    await answer(laptop(), [
      { ...RECORDED[1], target: 'laptop', memory: null, fileSystems: [], ageSeconds: 7300 },
    ]);
    const section = text('app-node-resources');
    expect(section).toContain('Received Out of date, received 2h ago');
    expect(section).toContain('CPU not known, 4 cores');
    expect(section).toContain('Memory not known');
    expect(section).toContain('Storagenot known');
  });

  it('says what its machine can do', async () => {
    await open('laptop');
    await answer(nodesGoldenMaster<object>(DOCKER, 'getNode'));
    const chips = [...element().querySelectorAll('[data-capability]')].map((chip) =>
      chip.textContent?.trim(),
    );
    expect(chips).toEqual(['no gateway', 'Docker', 'swarm worker', 'no KVM']);
    expect(element().textContent!.replace(/\s+/g, ' ')).toContain('Architecture amd64');
  });

  it.each([
    ['none', undefined],
    ['worker', '/nodes/-/services?node=laptop'],
    ['manager', '/nodes/-/services?node=laptop'],
  ])('leads to the services when it is in a swarm: %s (qits-5769)', async (dockerSwarm, href) => {
    await open('laptop');
    const node = nodesGoldenMaster<{ capabilities: object }>(DOCKER, 'getNode');
    // Derived: the recorded node is a worker.
    await answer({ ...node, capabilities: { ...node.capabilities, dockerSwarm } });
    expect(element().querySelector('[data-in-swarm] a')?.getAttribute('href')).toBe(href);
  });

  it('says "no swarm" once of a node without a swarm (qits-5493)', async () => {
    await open('laptop');
    await answer(laptop());
    const chip = element().querySelector('[data-capability="swarm"]');
    expect(chip?.textContent?.trim()).toBe('no swarm');
  });

  it('reads no containers before its agent reported Docker', async () => {
    await open('laptop');
    await answer(laptop());
    expect(text('[data-no-docker]')).toBe(
      'Its agent has not reported Docker yet, so no container can run here.',
    );
    expect(element().querySelector('app-node-containers')).toBeNull();
    expect(element().querySelector('app-node-cleanup')).toBeNull();
  });

  it('lists the containers on it, and reads them again on Refresh', async () => {
    const docker = () => nodesGoldenMaster<object>(DOCKER, 'getNode');
    await open('laptop');
    await answer(docker());
    const row = text('[data-container]');
    expect(row).toContain('qits-workspaces');
    expect(row).toContain('workspace 17');
    expect(row).toContain('running');
    expect(row).toContain('healthy');
    expect(text('[data-memory]')).toBe('512 MiB of 2048 MiB');
    await press('Refresh');
    await answer(docker());
    expect(text('[data-container]')).toContain('workspace 17');
  });

  it('shows what its agent cleaned up, and reads it again on Refresh', async () => {
    const docker = () => nodesGoldenMaster<object>(DOCKER, 'getNode');
    await open('laptop');
    await answer(docker());
    expect(text('[data-cleaned-total]')).toBe('Removed: 3, 200 MiB freed');
    await press('Refresh');
    cleanup({
      ...nodesGoldenMaster<object>(CLEANED, 'getNodeCleanup'),
      removed: 4,
    });
    await answer(docker());
    expect(text('[data-cleaned-total]')).toBe('Removed: 4, 200 MiB freed');
  });

  it('keeps the rest of the page when the values cannot be read', async () => {
    await open('laptop');
    await answer(laptop(), null);
    expect(text('[data-resources-problem]')).toBe('Memory, CPU and storage could not be read.');
    expect(text('[data-no-resources]')).toBe('Memory, CPU and storage: not known');
    expect(element().textContent).toContain('tcp/22');
  });

  it('shows the subnets of a joined node, and reads them again on Refresh', async () => {
    await open('laptop');
    await answer(laptop());
    expect(text('app-node-subnets [data-swarm]')).toBe('no swarm');
    await press('Refresh');
    await answer(laptop(), RECORDED, subnets(TWO_SWARMS));
    expect(text('app-node-subnets [data-swarm]')).toBe('10.0.0.0/8');
    expect(text('app-node-subnets [data-conflicts]')).toContain(
      '10.0.0.0/8 of the swarm of laptop overlaps with 10.0.0.0/8 of the swarm of platform',
    );
  });

  it('keeps the rest of the page when the subnets cannot be read', async () => {
    await open('laptop');
    await answer(laptop(), RECORDED, null);
    expect(text('app-node-subnets')).toBe('Subnets The subnets could not be read.');
    expect(text('app-node-resources')).toContain('CPU 12.5% of 4 cores');
    expect(element().textContent).toContain('tcp/22');
  });

  it('keeps the subnet that is typed when nodes changed', async () => {
    await open('laptop');
    await answer(laptop());
    const field = () => element().querySelector<HTMLInputElement>('input[name="subnet"]')!;
    expect(field().value).toBe('172.16.0.0/20');
    field().value = '172.16.64.0/20';
    field().dispatchEvent(new Event('input'));
    events.next({ name: 'NodesChanged' } as QitsDomainEvent);
    await vi.waitFor(async () => {
      await redraw();
      await answer(laptop(), RECORDED, subnets(WITH_SUBNET));
    }, 4000);
    expect(field().value).toBe('172.16.64.0/20');
    expect(text('[data-blocker]')).toBe('Save the subnet first.');
  });

  /** Opens `label`'s field, types `line` and saves. */
  async function edit(label: string, line: string) {
    await press(`Edit ${label.toLowerCase()}`);
    const field = element().querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    field.value = line;
    await press('Save');
  }

  it.each([
    [
      'Allowed ports',
      'allowed-ports',
      'tcp/22, udp/53',
      {
        ports: [
          { protocol: 'tcp', port: 22 },
          { protocol: 'udp', port: 53 },
        ],
      },
      'putAllowedPorts',
      'tcp/22, udp/53',
    ],
    [
      'Public addresses',
      'public-addresses',
      '203.0.113.9:27812',
      { addresses: [{ address: '203.0.113.9', port: 27812 }] },
      'putPublicAddresses',
      '203.0.113.9:27812',
    ],
    [
      'Usable memory',
      'usable-memory',
      '6144',
      { usableMemoryMb: 6144 },
      'putUsableMemory',
      '6144 MiB',
    ],
    ['Memory limit', 'memory-limit', '256', { memoryLimitMb: 256 }, 'putMemoryLimit', '256 MB'],
  ])('edits the %s and reads the node again', async (label, door, line, body, operation, shown) => {
    await open('laptop');
    await answer(laptop());
    await edit(label, line);
    const put = http.expectOne(`${API}/nodes/laptop/${door}`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual(body);
    const edited = nodesGoldenMaster<object>(NODES, operation);
    put.flush(edited);
    await redraw();
    await answer(edited);
    expect(element().querySelector('app-edit-line input')).toBeNull();
    expect(element().textContent).toContain(shown);
  });

  it('takes the usable memory back when its line is empty, and reads no other text', async () => {
    await open('laptop');
    const set = nodesGoldenMaster<object>(NODES, 'putUsableMemory');
    await answer(set);
    await edit('Usable memory', 'all');
    expect(element().querySelector('form [role="alert"]')?.textContent?.trim()).toBe(
      'It is a number of MiB from 1 to 16777216, or empty.',
    );
    element().querySelector<HTMLInputElement>('input[aria-label="Usable memory"]')!.value = ' ';
    await press('Save');
    const taken = http.expectOne(`${API}/nodes/laptop/usable-memory`);
    expect(taken.request.method).toBe('DELETE');
    const without = nodesGoldenMaster<object>(NODES, 'deleteUsableMemory');
    taken.flush(without);
    await redraw();
    await answer(without);
    expect(element().textContent).toContain('Not set: all but 2048 MiB');
  });

  it('keeps the field open with the reason: what it cannot read, the service’s words, the role', async () => {
    await open('laptop');
    await answer(laptop());
    const alert = () => element().querySelector('form [role="alert"]')?.textContent?.trim();
    await edit('Memory limit', '1');
    expect(alert()).toBe('The limit is a number of MB from 64 to 4096.');
    const field = element().querySelector<HTMLInputElement>('input[aria-label="Memory limit"]')!;
    field.value = '256';
    await press('Save');
    const refused = nodesGoldenMaster<{ message: string }>(WRONG, 'putMemoryLimit');
    http
      .expectOne(`${API}/nodes/laptop/memory-limit`)
      .flush(refused, { status: 400, statusText: 'Bad Request' });
    await redraw();
    expect(alert()).toBe(refused.message);
    await press('Save');
    http
      .expectOne(`${API}/nodes/laptop/memory-limit`)
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(alert()).toBe(EDIT_FORBIDDEN);
  });

  it('removes the node only after saying what that does', async () => {
    await open('laptop');
    await answer(laptop());
    await press('Remove…');
    const question = element().querySelector('[role="alertdialog"]')!;
    expect(question.textContent).toContain('It loses its key');
    await press('Keep it');
    expect(element().querySelector('[role="alertdialog"]')).toBeNull();
    await press('Remove…');
    await press('Remove laptop');
    const removal = http.expectOne(`${API}/nodes/laptop`);
    expect(removal.request.method).toBe('DELETE');
    const removed = nodesGoldenMaster<object>(NODES, 'removeNode');
    removal.flush(removed);
    await redraw();
    await answer(removed);
    expect(element().textContent).toContain('not joined');
  });

  it('takes the unused invite of a target that has not joined back, and offers to remove it', async () => {
    await open('spare');
    const { node: invited } = nodesGoldenMaster<{ node: object }>(NOT_JOINED, 'createJoinToken');
    await answer(invited);
    expect(element().querySelector('[data-invite]')?.textContent).toContain('valid until');
    expect(element().querySelector('a')?.getAttribute('href')).toBe('/nodes/-/add?target=spare');
    await press('Take the invite back');
    const taken = http.expectOne(`${API}/nodes/spare/join-token`);
    expect(taken.request.method).toBe('DELETE');
    taken.flush(nodesGoldenMaster(NODES, 'revokeJoinToken'));
    await redraw();
    await answer(nodesGoldenMaster(NOT_JOINED, 'getNode'));
    expect(element().querySelector('app-node-resources')).toBeNull();
    expect(element().querySelector('app-node-subnets')).toBeNull();
    expect(element().querySelector('[data-invite]')).toBeNull();
    expect(text('[data-invite-taken-back]')).toContain('The invite is taken back.');

    // Refusal stays on the page and shows the reason.
    await press('Remove spare from the list');
    const refused = http.expectOne(`${API}/nodes/spare/entry`);
    expect(refused.request.method).toBe('DELETE');
    refused.flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(text('[data-invite-taken-back] [role="alert"]')).toBe(EDIT_FORBIDDEN);

    // Success navigates back to the nodes list.
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await press('Remove spare from the list');
    const deleted = http.expectOne(`${API}/nodes/spare/entry`);
    expect(deleted.request.method).toBe('DELETE');
    deleted.flush(nodesGoldenMaster(NODES, 'deleteNode'));
    await redraw();
    expect(go).toHaveBeenCalledWith('/nodes', undefined);
  });

  it('reads again when nodes changed, and keeps what is typed in an open field', async () => {
    await open('laptop');
    await answer(laptop());
    await press('Edit memory limit');
    const field = element().querySelector<HTMLInputElement>('input[aria-label="Memory limit"]')!;
    field.value = '300';
    events.next({ name: 'NodesChanged' } as QitsDomainEvent);
    await vi.waitFor(async () => {
      await redraw();
      await answer(nodesGoldenMaster<object>(NODES, 'putAllowedPorts'));
    }, 4000);
    expect(element().textContent).toContain('tcp/22, udp/53');
    expect(element().querySelector<HTMLInputElement>('app-edit-line input')?.value).toBe('300');
  });

  it('shows the mirror section for a node with Docker and reloads it on Refresh (qits-5792)', async () => {
    await open('laptop');
    await answer(nodesGoldenMaster<object>(DOCKER, 'getNode'));
    expect(element().querySelector('app-node-mirror')).not.toBeNull();
    expect(element().querySelector('[data-mirror-address="git"]')).toBeNull();
    expect(text('[data-mirror-address="packages"]')).toBe(
      'http://172.20.0.1:47380/artifacts/registry/',
    );

    await press('Refresh');
    await answer(nodesGoldenMaster<object>(DOCKER, 'getNode'));
    expect(text('[data-mirror-manager]')).toContain('agent');
  });

  it('omits the mirror section when Docker has not been reported yet (qits-5792)', async () => {
    await open('laptop');
    await answer(laptop());
    expect(element().querySelector('app-node-mirror')).toBeNull();
    expect(element().querySelector('app-node-managed')).toBeNull();
  });

  it('opens glances from Load (glances) and shows refusals (qits-5352)', async () => {
    await open('laptop');
    await answer(nodesGoldenMaster<object>(DOCKER, 'getNode'));
    expect(element().querySelector('app-node-managed')).not.toBeNull();

    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await press('Load (glances)');
    const post = http.expectOne(`${API}/nodes/laptop/terminals`);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ kind: 'GLANCES' });
    post.flush(nodesGoldenMaster(TERMINAL_GLANCES, 'openTerminal'));
    await redraw();
    expect(go).toHaveBeenCalledOnce();

    await press('Load (glances)');
    http
      .expectOne(`${API}/nodes/laptop/terminals`)
      .flush(
        nodesGoldenMaster(
          'a node whose agent has no terminal ability, asked by an admin',
          'openTerminal',
        ),
        { status: 409, statusText: 'Conflict' },
      );
    await redraw();
    expect(text('[data-glances-refusal]')).toContain('no terminal ability');
  });

  it("reads again when nodes-control's live stream names a node (nodes-104)", async () => {
    const streams = new FakeLiveStreams();
    streams.readyAtOnce = true;
    TestBed.configureTestingModule({ providers: [streams.provider] });
    await open('laptop');
    await answer(laptop());
    http.expectNone(() => true);
    streams.open('of=nodes')[0].tell({ kind: 'nodes', ids: ['a-node'] });
    await redraw();
    await answer(nodesGoldenMaster<object>(NODES, 'putAllowedPorts'));
    expect(element().textContent).toContain('tcp/22, udp/53');
    expect(streams.opened).toHaveLength(1);
  });

  it('renders a filtered detail view for a public-endpoint node and removes it via deleteNode (qits-5995)', async () => {
    const peInvite = nodesGoldenMaster<{
      node: {
        target: string;
        kind: string;
        publicEndpoint: {
          managementPort: number;
          certFingerprint: string | null;
          pinnedAt: string | null;
          enrollExpiresAt: string | null;
          pinnedVersion: string | null;
        };
      };
    }>('a signed public-ingress release, asked by an admin', 'createPublicEndpoint');
    const enrolled = {
      ...peInvite.node,
      publicEndpoint: {
        ...peInvite.node.publicEndpoint,
        certFingerprint: 'a'.repeat(64),
        pinnedAt: '2026-12-30T19:00:00Z',
        enrollExpiresAt: null,
      },
    };

    await open('edge-eu');
    await answer(enrolled);

    expect(element().querySelector('[data-public-endpoint]')).not.toBeNull();
    const content = element().textContent!.replace(/\s+/g, ' ');
    expect(content).toContain('public-endpoint');
    expect(content).toContain('enrolled');
    expect(content).toContain('203.0.113.10');
    expect(content).toContain('8443');
    expect(content).toContain('a'.repeat(64));

    // Ordinary-node sections are hidden.
    expect(element().querySelector('app-node-resources')).toBeNull();
    expect(element().querySelector('app-node-maintenance')).toBeNull();
    expect(element().querySelector('app-node-subnets')).toBeNull();
    expect(element().querySelector('app-node-containers')).toBeNull();
    expect(element().querySelector('app-node-mirror')).toBeNull();
    expect(element().querySelector('app-node-backup')).toBeNull();
    expect(element().querySelector('app-node-cleanup')).toBeNull();
    expect(content).not.toContain('Paths to the other nodes');
    expect(content).not.toContain('Allowed ports');
    expect(content).not.toContain('Memory limit');
    expect(content).not.toContain('Load (glances)');

    // Two-step remove calls DELETE /nodes/api/nodes/edge-eu/entry and navigates to /nodes.
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await press('Remove…');
    expect(element().querySelector('[role="alertdialog"]')?.textContent).toContain(
      'Remove edge-eu from the list of nodes?',
    );
    await press('Remove edge-eu');
    const del = http.expectOne(`${API}/nodes/edge-eu/entry`);
    expect(del.request.method).toBe('DELETE');
    del.flush(null, { status: 204, statusText: 'No Content' });
    await redraw();
    expect(go).toHaveBeenCalledOnce();
  });

  it('shows the backup section on ordinary nodes with backup store and restore-test controls (qits-6063)', async () => {
    await open('laptop');
    await answer(nodesGoldenMaster<object>(DOCKER, 'getNode'));

    const section = element().querySelector('app-node-backup');
    expect(section).not.toBeNull();
    expect(section?.textContent).toContain('Backup store (:443)');
    expect(section?.textContent).toContain('https://laptop.nodes.example.org/');
    expect(section?.textContent).toContain('Restore test');
  });
});
