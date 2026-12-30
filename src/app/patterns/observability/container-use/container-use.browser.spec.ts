import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { provideAppRoute } from '../../../../testing/browser/app-route';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { ContainerUse } from './container-use';

const WORKSPACE = 'containers of a deployment, a workspace and nobody, one of them';
const VERSIONS = 'containers of a deployment in two versions, one of them not heard of';

/**
 * What the containers of something use (nodes-146), 24rem wide: a version of a deployment, of which
 * one container was not heard of, beside the sum with the version before; a version that is gone;
 * and a workspace, which was killed for memory once, whose disk use nobody knows (ZFS), and which
 * three agents share.
 */
describe('ContainerUse (screenshots)', () => {
  // Taller than the test's own viewport, which would cut the pictures off.
  beforeEach(() => page.viewport(800, 1500));
  afterEach(() => page.viewport(800, 600));

  it.each([
    ['deployment', 'deployment', { owned: 'qits-example', version: '2026.101.120000' }, VERSIONS],
    ['gone', 'deployment', { owned: 'qits-example', version: '2026.101.1' }, VERSIONS],
    ['workspace', 'workspace', { owned: 'ws-7', agents: 3 }, WORKSPACE],
  ] as const)('shows it: %s', async (name, kind, inputs, state) => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ContainerUse);
    for (const [input, value] of Object.entries({ kind, ...inputs })) {
      fixture.componentRef.setInput(input, value);
    }
    const element = fixture.nativeElement as HTMLElement;
    element.style.cssText = 'width: min(24rem, 100vw); padding: 1rem';
    fixture.detectChanges();
    const recorded = await goldenMaster(state, 'getContainerUsage', 'qits-observability');
    await vi.waitFor(() =>
      http
        .expectOne(`/observability/api/memory/containers?kind=${kind}&id=${inputs.owned}`)
        .flush(recorded),
    );
    await expect.element(page.elementLocator(element)).toMatchTextContent('Highest memory');
    await expect.element(page.elementLocator(element)).toMatchScreenshot(name, { kind: 'DATA' });
  });
});
