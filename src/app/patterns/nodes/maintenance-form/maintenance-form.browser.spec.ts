import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { emptyDraft, type MaintenanceDraft } from '$core/nodes/node-maintenance';
import type { MaintainedContainer } from '$core/nodes/nodes.consumes';
import { NODE_MAINTENANCE } from '$core/nodes/nodes.operations';
import { MaintenanceForm } from './maintenance-form';

/**
 * The form for a maintenance window (qits-5349), in a block of 45rem or the width of a phone. The
 * containers are inputs, not answers: no recording has a node on which only others than workspaces run.
 */
describe('MaintenanceForm (screenshots)', () => {
  const JOBS: MaintainedContainer[] = [
    {
      id: 'a',
      consumer: 'dev-qits-release',
      reference: 'build of qits-ci-service',
      memoryMb: 3072,
    },
    { id: 'b', consumer: 'nodes-13-check', reference: null, memoryMb: 128 },
  ];
  const WORKSPACE = { id: 'c', consumer: 'qits-workspaces', reference: 'ws-17', memoryMb: 10240 };

  function render(
    kind: 'window' | 'recurring',
    running: MaintainedContainer[],
    change: Partial<MaintenanceDraft> = {},
  ): HTMLElement {
    const fixture = TestBed.createComponent(MaintenanceForm);
    fixture.componentRef.setInput('node', 'laptop');
    fixture.componentRef.setInput('kind', kind);
    fixture.componentRef.setInput('initial', { ...emptyDraft('Europe/Berlin'), ...change });
    fixture.componentRef.setInput('running', running);
    fixture.componentRef.setInput('read', { operation: NODE_MAINTENANCE });
    fixture.componentRef.setInput('save', () => Promise.resolve(null));
    const element = fixture.nativeElement as HTMLElement;
    element.style.cssText = 'width: min(47rem, 100vw); padding: 1rem';
    fixture.autoDetectChanges();
    return element;
  }

  afterEach(() => page.viewport(800, 600));

  it('names every container before it stops them', async () => {
    const element = render('window', JOBS, { reason: 'kernel upgrade' });
    const locator = page.elementLocator(element);
    await expect.element(locator.getByRole('radio', { name: 'Let them run on' })).toBeChecked();
    await userEvent.click(locator.getByRole('radio', { name: 'Stop them' }));
    await userEvent.click(locator.getByRole('button', { name: 'Start maintenance' }));
    await expect
      .element(locator.getByRole('alertdialog', { name: 'Stop the containers of laptop' }))
      .toMatchTextContent('dev-qits-release, build of qits-ci-service (3072 MiB)');
    await expect.element(locator).toMatchScreenshot('stop-asked', { kind: 'DATA' });
  });

  it('says that workspaces pause before it stops them (qits-5915)', async () => {
    const element = render('window', [WORKSPACE, ...JOBS]);
    const locator = page.elementLocator(element);
    await userEvent.click(locator.getByRole('radio', { name: 'Stop them' }));
    await userEvent.click(locator.getByRole('button', { name: 'Start maintenance' }));
    await expect.element(locator.getByText('Workspaces and agents there pause')).toBeVisible();
    await expect.element(locator).toMatchScreenshot('workspaces-pause', { kind: 'DATA' });
  });

  it('is no wider than a phone, for a recurring window with a long name in it', async () => {
    await page.viewport(390, 1000);
    const element = render('recurring', [{ ...JOBS[0], reference: 'n'.repeat(120) }], {
      days: ['SATURDAY', 'SUNDAY'],
      start: '22:00',
      end: '06:00',
      containers: 'stop',
    });
    const locator = page.elementLocator(element);
    await userEvent.click(locator.getByRole('button', { name: 'Add window' }));
    await expect.element(locator.getByText('It stops whatever runs there')).toBeVisible();
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
    await expect.element(locator).toMatchScreenshot('recurring-phone', { kind: 'DATA' });
  });
});
