import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { mcpCatalog } from '../../../../testing/agent-configuration';
import { AgentMcpCatalogPage } from './agent-mcp-catalog.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const CATALOG = '/projects/api/agent-mcp-catalog';

describe('AgentMcpCatalogPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<AgentMcpCatalogPage>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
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
  const input = (name: string) =>
    element().querySelector(`input[name="${name}"]`) as HTMLInputElement;
  const type = async (name: string, value: string) => {
    input(name).value = value;
    input(name).dispatchEvent(new Event('input'));
    await redraw();
  };
  const button = (label: string) =>
    Array.from(element().querySelectorAll('button')).find((b) => b.textContent?.trim() === label);

  async function render(status = 200) {
    fixture = TestBed.createComponent(AgentMcpCatalogPage);
    await redraw();
    http
      .expectOne(CATALOG)
      .flush(status === 200 ? mcpCatalog() : null, { status, statusText: 'x' });
    await redraw();
  }

  it('lists each entry with its credential reference and who attaches it', async () => {
    await render();
    const entry = element().querySelector('[data-entry="docs"]')?.textContent ?? '';
    expect(entry).toContain('Docs search');
    expect(entry).toContain('https://docs.example.test/mcp');
    expect(entry).toContain('Presents Authorization from env.DOCS_TOKEN');
    expect(entry).toContain('Pre-approved: search');
    expect(entry).toContain('Attached by: project.work');
    expect(element().textContent).toContain('qits is reserved');
  });

  it('explains a reserved key while it is typed and does not send it', async () => {
    await render();
    await type('key', 'QITS');
    expect(element().querySelector('[data-reserved]')).not.toBeNull();
    expect(button('Add')?.disabled).toBe(true);
  });

  it('adds an entry, then reads the catalog again', async () => {
    await render();
    await type('key', 'search');
    await type('url', ' https://search.example.test ');
    await type('allowedTools', 'find, open');
    button('Add')?.click();
    await redraw();
    const put = http.expectOne((r) => r.method === 'PUT' && r.url === `${CATALOG}/search`);
    expect(put.request.body).toEqual({
      displayName: '',
      url: 'https://search.example.test',
      headerName: '',
      credentialKey: '',
      allowedTools: ['find', 'open'],
    });
    put.flush({});
    await redraw();
    http.expectOne(CATALOG).flush(mcpCatalog());
    await redraw();
    expect(input('key').value).toBe('');
  });

  it('loads an entry into the form on Edit, its key fixed', async () => {
    await render();
    button('Edit')?.click();
    await redraw();
    expect(input('key').value).toBe('docs');
    expect(input('key').disabled).toBe(true);
    expect(input('allowedTools').value).toBe('search');
    expect(button('Save')).toBeDefined();
    button('Cancel')?.click();
    await redraw();
    expect(input('key').value).toBe('');
  });

  it('asks once before removing an entry', async () => {
    await render();
    button('Remove')?.click();
    await redraw();
    button('Confirm remove?')?.click();
    await redraw();
    http.expectOne((r) => r.method === 'DELETE' && r.url === `${CATALOG}/docs`).flush({});
    await redraw();
    http.expectOne(CATALOG).flush(mcpCatalog());
    await redraw();
  });

  it('shows the service’s words when a save is refused', async () => {
    await render();
    await type('key', 'search');
    button('Add')?.click();
    await redraw();
    http
      .expectOne((r) => r.method === 'PUT')
      .flush({ message: 'no credential env.X is set' }, { status: 400, statusText: 'Bad Request' });
    await redraw();
    expect(element().querySelector('[data-refusal]')?.textContent).toContain(
      'no credential env.X is set',
    );
  });

  it('says a refused read is for administrators', async () => {
    await render(403);
    expect(element().querySelector('[data-admin-only]')).not.toBeNull();
    expect(element().querySelector('form')).toBeNull();
  });
});
