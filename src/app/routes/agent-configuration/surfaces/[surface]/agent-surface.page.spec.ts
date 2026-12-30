import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { client as projectsClient } from '../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../api/projects/client/client.gen';
import type { CapabilityCatalogue } from '$core/agent-configuration/agent-configuration.consumes';
import { mcpCatalog, surfaceList } from '../../../../../testing/agent-configuration';
import { goldenMaster } from '../../../../../testing/golden-masters';
import { AgentSurfacePage } from './agent-surface.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const SURFACES = '/projects/api/agent-surfaces';
const CAPABILITIES = '/projects/api/agent-capabilities';
const CATALOG = '/projects/api/agent-mcp-catalog';

/**
 * The recorded capabilities of Claude Code and Antigravity alone. qits-projects records every
 * harness it ships, so a new one must not change what these tests see (qits-5160).
 */
function claudeAndAgy(): CapabilityCatalogue {
  const recorded = goldenMaster<CapabilityCatalogue>(
    'a container reported its harness capabilities',
    'getAgentCapabilities',
  );
  const claude = recorded.harnesses.find(({ harness }) => harness === 'CLAUDE')!;
  const agy = recorded.harnesses.find(({ harness }) => harness === 'AGY') ?? {
    ...claude,
    harness: 'AGY',
    displayName: 'Antigravity',
    effortSupported: false,
    effortLevels: [],
  };
  return { harnesses: [claude, agy] };
}

describe('AgentSurfacePage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<AgentSurfacePage>;

  function setup(surface: string) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ surface })) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const field = <T extends Element>(name: string) =>
    element().querySelector(`[name="${name}"]`) as T | null;
  const button = (label: string) =>
    Array.from(element().querySelectorAll('button')).find((b) => b.textContent?.trim() === label);

  async function render(
    surface = 'project.work',
    answer: object | null = surfaceList(),
    status = 200,
  ) {
    setup(surface);
    fixture = TestBed.createComponent(AgentSurfacePage);
    await redraw();
    http.expectOne(SURFACES).flush(answer, { status, statusText: status === 200 ? 'OK' : 'No' });
    http.expectOne(CAPABILITIES).flush(claudeAndAgy());
    http.expectOne(CATALOG).flush(mcpCatalog());
    await redraw();
  }

  it('fills the form from the surface the address names', async () => {
    await render();
    expect(element().querySelector('h1')?.textContent).toContain('Front desk agent');
    expect(field<HTMLSelectElement>('harness')?.value).toBe('CLAUDE');
    expect(
      Array.from(field<HTMLSelectElement>('harness')?.options ?? []).map((o) => [
        o.value,
        o.textContent?.trim(),
      ]),
    ).toEqual([
      ['CLAUDE', 'Claude Code'],
      ['AGY', 'Antigravity'],
    ]);
    expect(field<HTMLInputElement>('model')?.value).toBe('opus');
    expect(field<HTMLSelectElement>('effort')?.value).toBe('high');
    expect(field<HTMLTextAreaElement>('systemPrompt')?.value).toBe('You are the front desk.');
    expect(element().querySelector('[data-server="qits"]')?.textContent).toContain(
      'Pre-approved: work_list',
    );
    expect(element().textContent).toContain('{{project}}');
  });

  it('offers every harness the capability catalogue returns with its backend display name', async () => {
    setup('project.work');
    fixture = TestBed.createComponent(AgentSurfacePage);
    await redraw();
    http.expectOne(SURFACES).flush(surfaceList());
    const base = claudeAndAgy();
    http.expectOne(CAPABILITIES).flush({
      harnesses: [
        ...(base.harnesses ?? []),
        {
          ...base.harnesses![0],
          harness: 'CODEX',
          displayName: 'Codex CLI',
        },
      ],
    });
    http.expectOne(CATALOG).flush(mcpCatalog());
    await redraw();
    expect(
      Array.from(field<HTMLSelectElement>('harness')?.options ?? []).map((o) => [
        o.value,
        o.textContent?.trim(),
      ]),
    ).toEqual([
      ['CLAUDE', 'Claude Code'],
      ['AGY', 'Antigravity'],
      ['CODEX', 'Codex CLI'],
    ]);
  });

  it('draws no effort control for a harness without effort, and warns when it starts asking', async () => {
    setup('ticket.dispatch');
    fixture = TestBed.createComponent(AgentSurfacePage);
    await redraw();
    http.expectOne(SURFACES).flush(surfaceList());
    const base = claudeAndAgy();
    http.expectOne(CAPABILITIES).flush({
      harnesses: base.harnesses.map((entry) =>
        entry.harness === 'AGY' ? { ...entry, effortSupported: false, effortLevels: [] } : entry,
      ),
    });
    http.expectOne(CATALOG).flush(mcpCatalog());
    await redraw();
    expect(field('effort')).toBeNull();
    expect(element().querySelector('[data-no-effort]')).not.toBeNull();
    expect(element().querySelector('[data-prompting]')).not.toBeNull();
  });

  it('says for each harness where a remote session is reached', async () => {
    const entry = surfaceList().surfaces?.find(({ surface }) => surface === 'project.work');
    const hint = async (harness: string) => {
      await render('project.work', { surfaces: [{ ...entry, harness }] });
      const text = element().querySelector('[aria-labelledby="remote-heading"]')?.textContent;
      TestBed.resetTestingModule();
      return text;
    };
    const claude = await hint('CLAUDE');
    expect(claude).toContain('reached from claude.ai, named after the surface');
    const antigravity = await hint('AGY');
    expect(antigravity).toContain('Antigravity’s Remote Control');
    expect(antigravity).not.toMatch(/claude\.ai|named/);
    expect(await hint('CODEX')).toContain('CODEX does not use this');
  });

  it('sends the whole surface on Save and reads the list again', async () => {
    await render();
    const remote = field<HTMLInputElement>('remoteControl');
    remote?.click();
    button('Save')?.click();
    await redraw();
    const put = http.expectOne((r) => r.method === 'PUT' && r.url === `${SURFACES}/project.work`);
    expect(put.request.body).toEqual({
      harness: 'CLAUDE',
      model: 'opus',
      effort: 'high',
      remoteControl: false,
      permissionMode: 'SKIP_PERMISSIONS',
      activityTracking: true,
      systemPrompt: 'You are the front desk.',
      initialPrompt: 'Project {{project}}',
      mcpServers: [
        {
          server: 'qits',
          narrowProject: true,
          narrowRepository: false,
          narrowWorkspace: false,
          readOnly: false,
        },
      ],
      externalMcpServers: ['docs'],
    });
    put.flush({});
    await redraw();
    http.expectOne(SURFACES).flush(surfaceList());
    await redraw();
    expect(element().querySelector('[data-saved]')).not.toBeNull();
  });

  it('shows the service’s words when a save is refused', async () => {
    await render();
    button('Save')?.click();
    await redraw();
    http
      .expectOne((r) => r.method === 'PUT')
      .flush({ message: 'unknown harness' }, { status: 400, statusText: 'Bad Request' });
    await redraw();
    expect(element().querySelector('[data-refusal]')?.textContent).toContain('unknown harness');
  });

  it('says a refused read is for administrators', async () => {
    await render('project.work', null, 403);
    expect(element().querySelector('[data-admin-only]')).not.toBeNull();
    expect(element().querySelector('form')).toBeNull();
  });

  it('says when no surface has the key', async () => {
    await render('no.such');
    expect(element().querySelector('[data-unknown-surface]')?.textContent).toContain('no.such');
  });
});
