import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { exit, outcomes } from '@qits/angular';
import { commands, page, userEvent } from 'vitest/browser';
import type { InteractionSlug } from '../../../interactions';
import { type GraphCpu, type GraphLine, type GraphNode, NodeGraph } from './node-graph';

const NAMES = ['platform', 'laptop', 'workstation-in-the-attic', 'nas', 'ws-proof'];

/** Current, busy, old, not known, idle. */
const CPUS: readonly GraphCpu[] = [
  { text: '13%', age: null, title: 'CPU utilization: 12.5%' },
  { text: '100%', age: null, title: 'CPU utilization: 100%' },
  { text: '100%', age: '59m ago', title: 'CPU utilization: 100%. Out of date, received 59m ago' },
  { text: '–', age: null, title: 'CPU utilization: not known' },
  { text: '0%', age: null, title: 'CPU utilization: 0%' },
];

/** A gateway and a node with a long name and an old value; the others have none. */
const CONFLICTS: ReadonlyMap<string, string> = new Map(
  ['platform', 'workstation-in-the-attic'].map((name) => [name, `Subnet conflict: of ${name}`]),
);

const line = (from: string, to: string, state: GraphLine['state'], label: string): GraphLine => ({
  key: `${from} ${to}`,
  from,
  to,
  state,
  label,
  title: `${from} – ${to}: ${label}`,
});

@Component({
  imports: [NodeGraph],
  host: { class: 'block w-[56rem] p-4' },
  template: `
    <ui-node-graph
      [nodes]="nodes()"
      [lines]="lines"
      [open]="open"
      [picked]="picked()"
      (pick)="picked.set($event)"
      (draw)="drawn.push($event)"
    />
  `,
})
class Host {
  // A slug no file declares: this shot must not count as showing a real outcome (`uiSpecExits`).
  readonly open = outcomes('ui-spec' as InteractionSlug, { node: exit('nodes/:node') }).node;
  readonly nodes = signal<readonly GraphNode[]>(
    NAMES.map((name, index) => ({
      name,
      address: `100.97.0.${index + 1}`,
      contact: 'last contact just now',
      contactTitle: '1 Jan 2026 00:00:00Z',
      gateway: name === 'platform',
      cpu: CPUS[index],
      conflict: CONFLICTS.get(name) ?? null,
    })),
  );
  /** One line of each state, and one to a node that is not shown. */
  readonly lines = [
    line('laptop', 'platform', 'gateway', 'gateway'),
    line('laptop', 'nas', 'direct', 'direct'),
    line('workstation-in-the-attic', 'nas', 'broken', 'broken'),
    line('ws-proof', 'workstation-in-the-attic', 'suggested', 'suggested'),
    line('platform', 'ws-proof', 'unknown', 'no report'),
    line('laptop', 'gone', 'gateway', 'gateway'),
  ];
  readonly picked = signal<string | null>(null);
  readonly drawn: { from: string; to: string }[] = [];
}

/** The graph of nodes on synthetic data: every way two nodes can be connected, picked and drawn. */
describe('NodeGraph (screenshots)', () => {
  /** The graph frames itself once it is measured: wait until its cards stay where they are. */
  async function framed(element: HTMLElement) {
    const place = () => {
      const box = element.querySelector('[data-node]')!.getBoundingClientRect();
      return `${box.x} ${box.y} ${box.width}`;
    };
    let last = '';
    await vi.waitFor(() => {
      const now = place();
      const still = now === last;
      last = now;
      expect(still).toBe(true);
    });
  }

  async function render() {
    await page.viewport(960, 720);
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }])] });
    const fixture = TestBed.createComponent(Host);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => expect(element.querySelectorAll('[data-line]')).toHaveLength(5));
    await framed(element);
    return { fixture, element, host: fixture.componentInstance };
  }

  afterEach(() => page.viewport(800, 600));

  it('draws a card per node and a line per pair, by its state', async () => {
    const { element } = await render();
    expect(element.querySelectorAll('[data-node]')).toHaveLength(5);
    expect(element.querySelectorAll('[data-arrow]')).toHaveLength(1);
    await expect
      .element(page.elementLocator(element))
      .toMatchScreenshot('states', { kind: 'DATA' });
  });

  it('marks the line whose label is pressed', async () => {
    const { element, host } = await render();
    await userEvent.click(page.getByRole('button', { name: /nas: broken/ }));
    expect(host.picked()).toBe('workstation-in-the-attic nas');
    await expect
      .element(page.elementLocator(element))
      .toMatchScreenshot('picked', { kind: 'DATA' });
  });

  it('names the conflict of a card in full, moves no card for it, and shows it whole', async () => {
    const { fixture, element, host } = await render();
    const graph = page.elementLocator(element);
    for (const name of CONFLICTS.values()) {
      await expect.element(graph.getByRole('img', { name, exact: true })).toBeVisible();
    }
    for (const card of element.querySelectorAll<HTMLElement>('[data-node]')) {
      expect(card.scrollHeight, card.dataset['node']).toBeLessThanOrEqual(card.clientHeight);
    }
    const places = () =>
      [...element.querySelectorAll('[data-node]')].map((card) => {
        const { x, y } = card.getBoundingClientRect();
        return `${x} ${y}`;
      });
    const before = places();
    host.nodes.update((nodes) => nodes.map((node) => ({ ...node, conflict: null })));
    await fixture.whenStable();
    await vi.waitFor(() => expect(element.querySelector('[data-conflict]')).toBeNull());
    await framed(element);
    expect(places()).toEqual(before);
  });

  it('marks a node in maintenance, beside a conflict too, and moves no card for it (qits-5349)', async () => {
    const { fixture, element, host } = await render();
    const places = () =>
      [...element.querySelectorAll('[data-node]')].map((card) => {
        const { x, y } = card.getBoundingClientRect();
        return `${x} ${y}`;
      });
    const before = places();
    const title = 'in maintenance until 2026-12-29 18:00 UTC (kernel upgrade)';
    host.nodes.update((nodes) =>
      nodes.map((node) => ({
        ...node,
        maintenance: ['platform', 'nas'].includes(node.name) ? `${node.name} is ${title}` : null,
      })),
    );
    await fixture.whenStable();
    const graph = page.elementLocator(element);
    for (const name of ['platform', 'nas']) {
      await expect
        .element(graph.getByRole('img', { name: `${name} is ${title}`, exact: true }))
        .toBeVisible();
      const card = element.querySelector<HTMLElement>(`[data-node="${name}"]`)!;
      expect(card.scrollHeight).toBeLessThanOrEqual(card.clientHeight);
      expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
    }
    await framed(element);
    expect(places()).toEqual(before);
    await expect.element(graph).toMatchScreenshot('maintenance', { kind: 'DATA' });
  });

  it('names the CPU of each node in words', async () => {
    const { element } = await render();
    const graph = page.elementLocator(element);
    for (const { title } of CPUS) {
      await expect.element(graph.getByRole('img', { name: title, exact: true })).toBeVisible();
    }
  });

  it('keeps the cards, the lines, the focus and the view when only a value changes', async () => {
    const { fixture, element, host } = await render();
    const card = element.querySelector<HTMLElement>('[data-node="nas"]')!;
    const label = element.querySelector<HTMLElement>('button[aria-label$="nas: broken"]')!;
    await userEvent.click(page.getByRole('button', { name: 'Zoom in' }));
    await framed(element);
    const link = card.querySelector('a')!;
    link.focus();
    const before = JSON.stringify(card.getBoundingClientRect());
    host.nodes.update((nodes) =>
      nodes.map((node) => ({ ...node, cpu: { text: '77%', age: null, title: 'CPU: 77%' } })),
    );
    await fixture.whenStable();
    await vi.waitFor(() => expect(card.querySelector('[data-cpu]')?.textContent).toContain('77%'));
    await framed(element);
    expect(element.querySelector('[data-node="nas"]')).toBe(card);
    expect(element.querySelector('button[aria-label$="nas: broken"]')).toBe(label);
    expect(document.activeElement).toBe(link);
    expect(JSON.stringify(card.getBoundingClientRect())).toBe(before);
  });

  it('says who calls whom when a line is drawn from one card to another, and nothing on the canvas', async () => {
    const { element, host } = await render();
    const middle = (selector: string) => {
      const box = element.querySelector(selector)!.getBoundingClientRect();
      return [box.x + box.width / 2, box.y + box.height / 2] as const;
    };
    const drag = async (to: readonly [number, number]) => {
      await commands.mouse('down', ...middle('[data-node="laptop"] [data-draw]'));
      await commands.mouse('move', ...to, 6);
      await commands.mouse('up', ...to);
    };
    await drag(middle('[data-node="ws-proof"]'));
    await vi.waitFor(() => expect(host.drawn).toEqual([{ from: 'laptop', to: 'ws-proof' }]));
    // A pair that has a line can be drawn too: that changes it.
    await drag(middle('[data-node="nas"]'));
    await vi.waitFor(() => expect(host.drawn).toHaveLength(2));
    const canvas = element.querySelector('[data-canvas]')!.getBoundingClientRect();
    await drag([canvas.x + 12, canvas.bottom - 12]);
    expect(host.drawn).toHaveLength(2);
  });
});
