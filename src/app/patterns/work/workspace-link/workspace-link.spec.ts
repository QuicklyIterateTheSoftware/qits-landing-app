import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import { SelectedProject } from '$core/projects/selected-project';
import { WorkspaceActivity } from '$core/workspaces/workspace-activity';
import {
  workspacesGoldenMaster,
  workspacesGoldenMasters,
} from '../../../../testing/golden-masters';
import { WorkspaceLink } from './workspace-link';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const BOUND = 'a project with workspaces bound to work items';
const params = workspacesGoldenMasters.operation(BOUND, 'listOpenWorkspaces').params;

@Component({
  imports: [WorkspaceLink],
  template: `<app-workspace-link [qualifiedId]="qualifiedId()" />`,
})
class Host {
  readonly qualifiedId = input<string>();
}

/** `app-workspace-link` on qits-workspaces' open workspaces of "a project with workspaces …". */
describe('WorkspaceLink', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
        { provide: SelectedProject, useValue: { slug: signal('qits') } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(qualifiedId: string, loaded = true) {
    if (loaded) {
      TestBed.inject(WorkspaceActivity).wantOpen();
      TestBed.tick();
      await settle();
      http
        .expectOne('/workspaces/api/work/workspaces')
        .flush(workspacesGoldenMaster(BOUND, 'listOpenWorkspaces'));
      await settle();
      TestBed.tick();
    }
    const fixture = TestBed.createComponent(Host);
    fixture.componentRef.setInput('qualifiedId', qualifiedId);
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('app-workspace-link') as HTMLElement;
  }

  it('links the workspace page of an item with an active workspace', async () => {
    const link = await render(params['bugTicketQualifiedId']);
    expect(link.classList.contains('hidden')).toBe(false);
    expect(link.querySelector('a')?.getAttribute('href')).toBe(
      `/projects/qits/work/detail/${params['bugTicketQualifiedId']}/agent`,
    );
    expect(link.textContent?.trim()).toBe('Workspace');
  });

  it('hides itself for an item without one', async () => {
    const link = await render(params['improvementTicketQualifiedId']);
    expect(link.classList.contains('hidden')).toBe(true);
    // Not rendered at all: no trigger a person cannot reach (qits-2225).
    expect(link.querySelector('a')).toBeNull();
  });

  it('hides itself until the open workspaces are loaded', async () => {
    const link = await render(params['bugTicketQualifiedId'], false);
    expect(link.classList.contains('hidden')).toBe(true);
    expect(link.querySelector('a')).toBeNull();
  });
});
