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
import { NodeAllotments } from './node-allotments';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

@Component({
  imports: [NodeAllotments],
  host: { class: 'block w-[72rem] p-4' },
  template: `<app-node-allotments node="laptop" [applies]="true" />`,
})
class Section {}

/**
 * The memory for each service of a node (nodes-65) as nodes-control recorded it, while the
 * percentages apply. The page's own browser spec cannot show it: only a node with Docker has the
 * section, and no recording lists the containers of one node, which that page reads beside it.
 */
describe('NodeAllotments (screenshots)', () => {
  it('shows what each service has and what it may still use', async () => {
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
      .expectOne('/nodes/api/allotments?node=laptop')
      .flush(
        await goldenMaster(
          'a node with allotments, asked by an admin',
          'listAllotments',
          'nodes-control',
        ),
      );
    await settle();
    await fixture.whenStable();
    const view = page.elementLocator(fixture.nativeElement as HTMLElement);
    await expect.element(view.getByText('dev-qits-release').first()).toBeVisible();
    await expect.element(view).toMatchScreenshot('applied', { kind: 'DATA' });
    http.verify();
    await page.viewport(800, 600);
  });
});
