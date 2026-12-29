import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { Subject } from 'rxjs';
import { page } from 'vitest/browser';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { NodeCleanup } from './node-cleanup';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

@Component({
  imports: [NodeCleanup],
  host: { class: 'block w-[72rem] p-4' },
  template: `<app-node-cleanup node="laptop" />`,
})
class Section {}

/**
 * The clean-up of a node (qits-5497) as nodes-control recorded it: with a thing that could not be
 * removed, and of an agent that has not reported one. The page's own browser spec cannot show it, for
 * the reason `node-allotments.browser.spec.ts` names.
 */
describe('NodeCleanup (screenshots)', () => {
  async function shoot(state: string, shown: string, name: string) {
    await page.viewport(1280, 900);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => new Subject<QitsDomainEvent>() } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Section);
    fixture.autoDetectChanges();
    await settle();
    http
      .expectOne('/nodes/api/nodes/laptop/cleanup')
      .flush(await goldenMaster(state, 'getNodeCleanup', 'nodes-control'));
    await settle();
    await fixture.whenStable();
    const view = page.elementLocator(fixture.nativeElement as HTMLElement);
    await expect.element(view.getByText(shown).first()).toBeVisible();
    await expect.element(view).toMatchScreenshot(name, { kind: 'DATA' });
    http.verify();
    await page.viewport(800, 600);
  }

  it('shows what could not be removed above what was', async () => {
    await shoot(
      'a node with unused images, asked by an admin',
      'Could not be removed (1)',
      'failure',
    );
  });

  it('says that no clean-up was reported yet', async () => {
    await shoot(
      'nodes, asked by an admin',
      'Its agent has not reported a clean-up yet.',
      'unreported',
    );
  });
});
