import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient as provideProjectsClient } from '../../api/projects/client/client.gen';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { provideHeyApiClient as provideWorkspacesClient } from '../../api/workspaces/client/client.gen';
import { surfaceList } from '../../../testing/agent-configuration';
import { AgentConfigurationPage } from './agent-configuration.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const SURFACES = '/projects/api/agent-surfaces';
const LOGINS = '/workspaces/api/logins';

describe('AgentConfigurationPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<AgentConfigurationPage>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideProjectsClient(projectsClient),
        provideWorkspacesClient(workspacesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const links = () =>
    Array.from(element().querySelectorAll('ul[aria-label="Session surfaces"] a')).map((a) =>
      a.getAttribute('href'),
    );

  async function render(answer: object | null, status = 200) {
    fixture = TestBed.createComponent(AgentConfigurationPage);
    await redraw();
    http.expectOne(SURFACES).flush(answer, { status, statusText: status === 200 ? 'OK' : 'No' });
    http.expectOne(LOGINS).flush({ logins: [] });
    await redraw();
  }

  it('lists each surface by name with its key, chip and summary', async () => {
    await render(surfaceList());
    const text = element().textContent ?? '';
    expect(text).toContain('Front desk agent');
    expect(text).toContain('project.work');
    expect(text).toContain('Edited');
    expect(text).toContain('Claude Code · opus · skips permissions · 2 MCP servers');
    expect(text).toContain('Agent dispatched for a ticket');
    expect(text).toContain('Shipped default');
    expect(text).toContain('Antigravity · the harness’s default model · asks before acting');
    expect(text).toContain('Harness logins');
    expect(links()).toEqual([
      '/agent-configuration/surfaces/project.work',
      '/agent-configuration/surfaces/ticket.dispatch',
    ]);
    const catalog = element().querySelector('[data-catalog-link]');
    expect(catalog?.getAttribute('href')).toBe('/agent-configuration/mcp-catalog');
  });

  it('says which roles may read agent configuration on a 403, and still lists the known surfaces', async () => {
    await render(null, 403);
    expect(element().querySelector('[data-admin-only]')?.textContent).toContain(
      'Reading agent configuration needs qits:admin, qits:admin-agent, qits:desk-admin or qits:agent.',
    );
    expect(links()).toContain('/agent-configuration/surfaces/project.work');
    expect(links()).toHaveLength(7);
    expect(element().textContent).not.toContain('The session surfaces could not be read.');
  });

  it('offers Retry on any other failure', async () => {
    await render(null, 500);
    expect(element().textContent).toContain('The session surfaces could not be read.');
    expect(element().querySelector('[data-admin-only]')).toBeNull();
    expect(links()).toHaveLength(7);
  });
});
