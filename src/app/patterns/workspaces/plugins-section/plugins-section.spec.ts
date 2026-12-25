import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as workspaceDaemonClient } from '../../../api/workspace-daemon/client.gen';
import { provideHeyApiClient } from '../../../api/workspace-daemon/client/client.gen';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { workspaceDaemonGoldenMaster } from '../../../../testing/golden-masters';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { PluginsSection } from './plugins-section';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const INSTALLED = 'a workspace daemon with plugins installed';
const ORIGIN = 'https://workspaces.qits.example';
const BASE = `${ORIGIN}/workspaces/container/1`;

@Component({
  imports: [PluginsSection],
  template: `<app-plugins-section [workspaceRowId]="1" [harness]="harness()" />`,
})
class Host {
  readonly harness = signal<string | null | undefined>('CLAUDE');
}

describe('PluginsSection', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspaceDaemonClient),
        provideTestPlatformOrigins({ workspaces: ORIGIN }),
        // Its staleness (a new container) is the harness setup spec's; no event arrives here.
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Renders the section, which reads the plugins from the slot's daemon, and answers the read. */
  async function render(harness: string | null = 'CLAUDE') {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.harness.set(harness);
    fixture.detectChanges();
    await settle();
    http
      .expectOne(`${BASE}/agent-plugins`)
      .flush(workspaceDaemonGoldenMaster(INSTALLED, 'listPlugins'));
    await settle();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const row = (name: string) =>
      Array.from(element.querySelectorAll('li')).find((li) => li.textContent?.includes(name))!;
    return { fixture, element, row };
  }

  it('shows each curated plugin, installed, switched off or to install', async () => {
    const { row } = await render();
    expect(row('Java language server').textContent).toContain('installed');
    expect(row('Java language server').querySelector('button')).toBeNull();
    expect(row('TypeScript language server').textContent).toContain('installed, switched off');
    expect(row('Python language server').querySelector('button')?.textContent).toContain('Install');
  });

  it('installs one and shows the refreshed list', async () => {
    const { fixture, row } = await render();
    row('Python language server').querySelector('button')!.click();
    fixture.detectChanges();
    expect(row('Python language server').textContent).toContain('Installing…');
    await settle();
    http
      .expectOne(`${BASE}/agent-plugins/pyright-lsp/install`)
      .flush(workspaceDaemonGoldenMaster(INSTALLED, 'installPlugin'));
    await settle();
    fixture.detectChanges();
    expect(row('Python language server').querySelector('button')).toBeNull();
  });

  it('says why an install failed', async () => {
    const { fixture, element, row } = await render();
    row('Rust language server').querySelector('button')!.click();
    await settle();
    // No refused install is recorded; an error answer is only a status and its message.
    http
      .expectOne(`${BASE}/agent-plugins/rust-analyzer-lsp/install`)
      .flush({ message: 'Unknown plugin.' }, { status: 400, statusText: 'Bad Request' });
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('[role=alert]')?.textContent).toContain(
      'rust-analyzer-lsp was not installed — 400 Unknown plugin.',
    );
  });

  it('offers Antigravity its own plugins, none of Claude’s, and installs by the bare id', async () => {
    const { fixture, element, row } = await render('AGY');
    for (const name of ['Chrome DevTools', 'Modern web guidance', 'Android CLI']) {
      expect(row(name).querySelector('button')?.textContent).toContain('Install');
    }
    expect(element.textContent).not.toContain('Python language server');
    expect(element.textContent).not.toContain('Rust language server');
    row('Chrome DevTools').querySelector('button')!.click();
    await settle();
    http
      .expectOne(`${BASE}/agent-plugins/chrome-devtools-plugin/install`)
      .flush(workspaceDaemonGoldenMaster(INSTALLED, 'installPlugin'));
    await settle();
    fixture.detectChanges();
  });

  it('reads nothing until the harness is known', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.harness.set(undefined);
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    http.expectNone(`${BASE}/agent-plugins`);
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('ui-spinner')?.getAttribute('aria-busy')).toBe('true');
    fixture.componentInstance.harness.set('CLAUDE');
    fixture.detectChanges();
    await settle();
    http
      .expectOne(`${BASE}/agent-plugins`)
      .flush(workspaceDaemonGoldenMaster(INSTALLED, 'listPlugins'));
    await settle();
    fixture.detectChanges();
    expect(element.textContent).toContain('Java language server');
  });

  it('lists what is installed and offers nothing when the harness could not be read', async () => {
    const { element } = await render(null);
    expect(element.textContent).toContain('installed, switched off');
    expect(element.querySelector('button')).toBeNull();
  });

  it('says Kimi Code has no plugins, and reads none', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.harness.set('KIMI');
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    http.expectNone(`${BASE}/agent-plugins`);
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('Kimi Code has no plugins.');
    expect(element.textContent).not.toContain('shared agent home');
    expect(element.querySelector('li')).toBeNull();
  });
});
