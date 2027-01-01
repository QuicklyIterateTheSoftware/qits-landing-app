import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { client as projectsClient } from '../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../api/projects/client/client.gen';
import type { CapabilityCatalogue } from '$core/agent-configuration/agent-configuration.consumes';
import { surfaceList } from '../../../../../testing/agent-configuration';
import { goldenMaster } from '../../../../../testing/golden-masters';
import { AgentSurfacePage } from './agent-surface.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const SURFACES = '/projects/api/agent-surfaces';
const CAPABILITIES = '/projects/api/agent-capabilities';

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
  const field = (name: string) => element().querySelector(`[data-field="${name}"]`);

  async function render(
    surface = 'project.work',
    answer: object | null = surfaceList(),
    status = 200,
    capabilities: CapabilityCatalogue = claudeAndAgy(),
  ) {
    setup(surface);
    fixture = TestBed.createComponent(AgentSurfacePage);
    await redraw();
    http.expectOne(SURFACES).flush(answer, { status, statusText: status === 200 ? 'OK' : 'No' });
    http.expectOne(CAPABILITIES).flush(capabilities);
    await redraw();
  }

  it('renders the surface read-only without edit forms, Save button, or Edited chip', async () => {
    await render();
    expect(element().querySelector('h1')?.textContent).toContain('Front desk agent');
    expect(element().querySelector('form')).toBeNull();
    expect(element().querySelector('input, select, textarea')).toBeNull();
    expect(
      Array.from(element().querySelectorAll('button')).find((b) =>
        b.textContent?.trim().includes('Save'),
      ),
    ).toBeUndefined();
    expect(element().textContent).not.toContain('Edited');
    expect(element().textContent).not.toContain('Shipped default');
    expect(field('harness')?.textContent?.trim()).toBe('Claude Code');
    expect(field('model')?.textContent?.trim()).toBe('opus');
    expect(field('effort')?.textContent?.trim()).toBe('high');
    expect(field('remoteControl')?.textContent?.trim()).toBe('Enabled');
    expect(field('systemPrompt')?.tagName).toBe('PRE');
    expect(field('systemPrompt')?.textContent).toBe('You are the front desk.');
    expect(field('initialPrompt')?.tagName).toBe('PRE');
    expect(field('initialPrompt')?.textContent).toBe('Project {{project}}');
    expect(field('permissionMode')?.textContent?.trim()).toBe('Skip permissions');
    expect(field('activityTracking')?.textContent?.trim()).toBe('Enabled');
    const qitsServer = element().querySelector('[data-server="qits"]')?.textContent ?? '';
    expect(qitsServer).toContain('Narrow to the project');
    expect(qitsServer).toContain('Pre-approved: work_list');
    const external = element().querySelector('[data-external-servers]')?.textContent ?? '';
    expect(external).toContain('docs');
    expect(external).toContain('Docs search');
    expect(element().querySelector('[data-no-disabled-plugins]')?.textContent?.trim()).toBe(
      'None.',
    );
  });

  it('renders disabled plugins for project.agent', async () => {
    await render('project.agent');
    expect(element().querySelector('h1')?.textContent).toContain('Worker agent');
    const plugins = element().querySelector('[data-disabled-plugins]')?.textContent ?? '';
    expect(plugins).toContain('gopls-lsp@claude-plugins-official');
    expect(plugins).toContain('jdtls-lsp@claude-plugins-official');
    expect(plugins).toContain('typescript-lsp@claude-plugins-official');
    expect(field('model')?.textContent?.trim()).toBe('the harness’s own default');
    expect(field('effort')?.textContent?.trim()).toBe('the harness’s own default');
    expect(element().querySelector('[data-server="qits"]')?.textContent).toContain(
      'No narrowing flags',
    );
  });

  it('uses the backend display name from capabilities when available', async () => {
    const base = claudeAndAgy();
    const entry = surfaceList().surfaces?.find(({ surface }) => surface === 'project.work');
    await render('project.work', { surfaces: [{ ...entry, harness: 'CODEX' }] }, 200, {
      harnesses: [
        ...(base.harnesses ?? []),
        {
          ...base.harnesses![0],
          harness: 'CODEX',
          displayName: 'Codex CLI',
        },
      ],
    });
    expect(field('harness')?.textContent?.trim()).toBe('Codex CLI');
  });

  it('shows defaults, empty states, and warns when permissionMode is PROMPT', async () => {
    await render('ticket.dispatch');
    expect(field('harness')?.textContent?.trim()).toBe('Antigravity');
    expect(field('model')?.textContent?.trim()).toBe('the harness’s own default');
    expect(field('effort')?.textContent?.trim()).toBe('the harness’s own default');
    expect(field('remoteControl')?.textContent?.trim()).toBe('Disabled');
    expect(field('permissionMode')?.textContent?.trim()).toBe('Ask before acting');
    expect(field('activityTracking')?.textContent?.trim()).toBe('Disabled');
    expect(element().querySelector('[data-prompting]')).not.toBeNull();
    expect(element().querySelector('[data-no-builtin]')).not.toBeNull();
    expect(element().querySelector('[data-no-external]')).not.toBeNull();
    expect(field('systemPrompt')?.tagName).toBe('P');
    expect(field('initialPrompt')?.tagName).toBe('P');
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
