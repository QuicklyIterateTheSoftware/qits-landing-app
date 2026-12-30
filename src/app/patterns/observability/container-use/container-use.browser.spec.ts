import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { provideAppRoute } from '../../../../testing/browser/app-route';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { ContainerUse } from './container-use';

const ALL = 'containers of a deployment, a workspace and nobody';

/**
 * What the containers of something use (nodes-146), 24rem wide: the recorded deployment, and the
 * recorded workspace, which was killed for memory once, whose disk use nobody knows (ZFS), and which three
 * agents share. No recording holds an owner with several containers: the plain spec has that.
 */
describe('ContainerUse (screenshots)', () => {
  it.each([
    ['deployment', 'qits-example', 0, ALL],
    ['workspace', 'ws-7', 3, `${ALL}, one of them`],
  ] as const)('shows a %s', async (kind, owned, agents, state) => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ContainerUse);
    for (const [name, value] of Object.entries({ kind, owned, agents })) {
      fixture.componentRef.setInput(name, value);
    }
    const element = fixture.nativeElement as HTMLElement;
    element.style.cssText = 'width: min(24rem, 100vw); padding: 1rem';
    fixture.detectChanges();
    const recorded = await goldenMaster(state, 'getContainerUsage', 'qits-observability');
    await vi.waitFor(() =>
      http
        .expectOne(`/observability/api/memory/containers?kind=${kind}&id=${owned}`)
        .flush(recorded),
    );
    await expect.element(page.elementLocator(element)).toMatchTextContent('Highest memory');
    await expect.element(page.elementLocator(element)).toMatchScreenshot(kind, { kind: 'DATA' });
  });
});
