import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { commands, page, userEvent } from 'vitest/browser';
import { DATABASE_NAMES, databaseDiagram } from '../../../../testing/database-diagrams';
import { EntityGraph } from './entity-graph';

/** The entity graph on the database diagrams of real services, whose tables are all links but one. */
@Component({
  imports: [EntityGraph],
  template: `
    <ui-entity-graph
      [tables]="diagram().tables"
      [relations]="diagram().relations"
      [about]="about()"
      [linked]="linked"
      [link]="link"
    />
    <ng-template #link let-name let-title="title">
      <a class="truncate after:absolute after:inset-0" href="#{{ name }}" [title]="title">{{
        name
      }}</a>
    </ng-template>
  `,
  host: { class: 'block p-4' },
})
class Host {
  readonly diagram = signal(databaseDiagram('workspaces'));
  readonly about = signal<string | undefined>(undefined);
  readonly linked: ReadonlySet<string> = new Set(
    DATABASE_NAMES.flatMap((name) =>
      databaseDiagram(name).tables.map((table) => table.name),
    ).filter((name) => name !== 'workspace_event'),
  );
}

describe('EntityGraph', () => {
  afterEach(() => page.viewport(800, 600));

  async function render(width: number, height: number) {
    await page.viewport(width, height);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const view = page.elementLocator(host);
    await expect.element(view.getByRole('button', { name: 'Zoom in' })).toBeVisible();
    await commands.parkPointer();
    return { fixture, host, view };
  }

  const cards = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[data-table]')];

  it('draws a unit’s tables, one without a page dashed', async () => {
    const { host, view } = await render(1120, 1000);
    expect(cards(host)).toHaveLength(14);
    expect(host.querySelector('[data-table="workspace_event"] a')).toBeNull();
    await expect.element(view).toMatchScreenshot('unit', { kind: 'DATA' });
  });

  it.each(DATABASE_NAMES)('as drawn, keeps cards and lines of qits-%s apart', async (name) => {
    for (const width of [1120, 390, 360]) {
      const { fixture, host } = await render(width, 1000);
      fixture.componentInstance.diagram.set(databaseDiagram(name));
      for (const about of [undefined, ...databaseDiagram(name).tables.map((t) => t.name)]) {
        fixture.componentInstance.about.set(about);
        fixture.detectChanges();
        await fixture.whenStable();
        const boxes = cards(host).map((card) => ({
          name: card.dataset['table'],
          // Every row fits: the layout's heights are the drawn ones.
          fits: card.scrollHeight <= card.clientHeight,
          rect: card.getBoundingClientRect(),
        }));
        expect(boxes.filter(({ fits }) => !fits)).toEqual([]);
        // The first view shows the whole width.
        const canvas = host.querySelector('[data-canvas]')!.getBoundingClientRect();
        const beyond = boxes.filter(
          ({ rect }) => rect.left < canvas.left || rect.right > canvas.right,
        );
        expect(
          beyond.map((box) => box.name),
          `${about} in ${width} px`,
        ).toEqual([]);
        for (const [index, { rect: a }] of boxes.entries()) {
          for (const { rect: b } of boxes.slice(index + 1)) {
            const apart =
              a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top;
            expect(apart).toBe(true);
          }
        }
        const lines = [...host.querySelectorAll<SVGPathElement>('[data-line] path.fill-none')];
        for (const line of lines) {
          const matrix = line.getScreenCTM()!;
          const length = line.getTotalLength();
          for (let at = 2; at < length - 2; at += 5) {
            const { x, y } = line.getPointAtLength(at).matrixTransform(matrix);
            const over = boxes.find(
              ({ rect }) =>
                x > rect.left + 1 && x < rect.right - 1 && y > rect.top + 1 && y < rect.bottom - 1,
            );
            expect(over?.name, line.parentElement?.dataset['line']).toBeUndefined();
          }
        }
      }
      fixture.destroy();
    }
  });

  it('brings out the lines of the card pointed at, and fades the others', async () => {
    const { host, view } = await render(1120, 1000);
    const tones = () =>
      [...host.querySelectorAll('[data-line]')].map((line) => ({
        own: [line.getAttribute('data-from'), line.getAttribute('data-to')].includes('agent_wait'),
        out: line.classList.contains('text-accent'),
        faded: line.classList.contains('opacity-40'),
      }));
    expect(tones().some(({ out, faded }) => out || faded)).toBe(false);
    await userEvent.hover(host.querySelector('[data-table="agent_wait"]')!);
    await expect.poll(() => tones().filter(({ out }) => out)).toHaveLength(3);
    expect(tones().every(({ own, out, faded }) => own === out && own !== faded)).toBe(true);
    await expect.element(view).toMatchScreenshot('pointed', { kind: 'DATA' });
  });

  it('brings a focused card into view on a phone', async () => {
    const { host } = await render(390, 420);
    const canvas = host.querySelector('[data-canvas]')!.getBoundingClientRect();
    expect(canvas.height).toBeLessThanOrEqual(0.8 * 420 + 1);
    const lowest = cards(host)
      .filter((card) => card.querySelector('a'))
      .sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0];
    expect(lowest.getBoundingClientRect().bottom).toBeGreaterThan(canvas.bottom);
    lowest.querySelector('a')!.focus({ preventScroll: true });
    await expect
      .poll(() => lowest.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(canvas.bottom);
    expect(lowest.getBoundingClientRect().top).toBeGreaterThanOrEqual(canvas.top);
  });
});
