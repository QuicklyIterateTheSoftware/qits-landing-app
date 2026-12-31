import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { provideQitsWorkBriefs, workLink, type QitsWorkBrief } from '$core/work/work-briefs';
import { commands, page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { QitsWorkRef } from './work-ref';

const BRIEFS = 'a project with work to brief';
const NOW = new Date('2026-01-01T01:30:00Z');

@Component({
  standalone: true,
  template: `<p>Detail</p>`,
})
class DetailStub {}

@Component({
  imports: [QitsWorkRef],
  host: { class: 'block h-64 w-[36rem] p-4' },
  template: `
    <div data-testid="work-ref-host">
      <div id="container" (click)="outerClicks.set(outerClicks() + 1)">
        <qits-work-ref
          lazy
          class="font-mono text-sm text-accent"
          [qualifiedId]="qualifiedId()"
          [label]="label()"
          [fragment]="fragment()"
        />
      </div>
      <p id="outside" class="mt-24 text-sm">Outside target</p>
    </div>
  `,
})
class LazyHost {
  readonly qualifiedId = signal('');
  readonly label = signal<string | undefined>(undefined);
  readonly fragment = signal<string | undefined>(undefined);
  readonly outerClicks = signal(0);
}

describe('QitsWorkRef lazy mode (browser)', () => {
  let ticket: QitsWorkBrief;
  let requests: { project: string; ids: readonly string[] }[];

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const recorded = await goldenMaster(BRIEFS, 'listProjectWorkBriefs');
    const briefs: readonly QitsWorkBrief[] = recorded.briefs;
    ticket = briefs[0];
    requests = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'work/detail/:id', component: DetailStub }]),
        workLink,
        provideQitsWorkBriefs(async (project, ids) => {
          requests.push({ project, ids: [...ids] });
          return briefs.filter((brief) => ids.includes(brief.qualifiedId));
        }),
      ],
    });
  });

  afterEach(async () => {
    await commands.touch('cancel', 0, 0);
    await commands.parkPointer();
    vi.useRealTimers();
  });

  async function render(init: { label?: string; fragment?: string } = {}) {
    const fixture = TestBed.createComponent(LazyHost);
    fixture.componentInstance.qualifiedId.set(ticket.qualifiedId);
    fixture.componentInstance.label.set(init.label);
    fixture.componentInstance.fragment.set(init.fragment);
    fixture.detectChanges();
    const view = page.getByTestId('work-ref-host');
    const trigger = view.getByRole('button', { name: init.label ?? ticket.qualifiedId });
    await expect.element(trigger).toBeVisible();
    const tap = async (element: Element) => {
      const rect = element.getBoundingClientRect();
      const at = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      await commands.touch('down', at.x, at.y);
      await commands.touch('up', at.x, at.y);
    };
    return { fixture, view, trigger, tap };
  }

  it('fetches zero briefs on initial render, opens on hover/click, pins across mouse leave, and navigates via link', async () => {
    const { fixture, view, trigger } = await render({
      label: `ticket/${ticket.qualifiedId}`,
      fragment: 'comment-7',
    });

    expect(requests).toEqual([]);
    expect(fixture.nativeElement.querySelector('[data-qits-outcome]')).toBeNull();

    // Hover opens and triggers the single lazy fetch.
    await userEvent.hover(trigger);
    await expect.element(view.getByText(ticket.title)).toBeVisible();
    expect(requests).toEqual([
      { project: ticket.qualifiedId.replace(/-\d+$/, ''), ids: [ticket.qualifiedId] },
    ]);

    // Click pins so moving pointer away keeps it open, without firing outer click.
    await userEvent.click(trigger);
    await commands.parkPointer();
    await expect.element(view.getByText(ticket.title)).toBeVisible();
    expect(fixture.componentInstance.outerClicks()).toBe(0);

    // Clicking the popover link navigates with open-work-ref:opened and fragment.
    const link = view.getByRole('tooltip').getByRole('link', { name: ticket.qualifiedId });
    await expect.element(link).toHaveAttribute('data-qits-outcome', 'open-work-ref:opened');
    await userEvent.click(link);
    await expect
      .poll(() => TestBed.inject(Router).url)
      .toBe(`/work/detail/${ticket.qualifiedId}#comment-7`);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-work-ref:opened',
    ]);
    expect(requests).toHaveLength(1);
  });

  it('supports keyboard focus, Escape returning focus to trigger, and coarse touch tap + outside dismiss', async () => {
    const { fixture, view, trigger, tap } = await render();

    (trigger.element() as HTMLElement).focus();
    await expect.element(view.getByText(ticket.title)).toBeVisible();

    const link = view.getByRole('tooltip').getByRole('link', { name: ticket.qualifiedId });
    (link.element() as HTMLElement).focus();
    await userEvent.keyboard('{Escape}');
    await expect.element(view.getByText(ticket.title)).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger.element());

    // Mobile tap opens without outer click; tap outside closes.
    await tap(trigger.element());
    await expect.element(view.getByText(ticket.title)).toBeVisible();
    expect(fixture.componentInstance.outerClicks()).toBe(0);

    await tap(document.querySelector('#outside')!);
    await expect.element(view.getByText(ticket.title)).not.toBeInTheDocument();
  });
});
