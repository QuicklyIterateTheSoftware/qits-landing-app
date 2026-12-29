import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client as idpClient } from '../../../../../api/idp/client.gen';
import { client as workspacesClient } from '../../../../../api/workspaces/client.gen';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { client as projectsClient } from '../../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../../api/projects/client/client.gen';
import { goldenMaster, projectsGoldenMasters } from '../../../../../../testing/golden-masters';
import {
  answerAgents,
  answerCapacity,
  answerLoads,
  assigneeField,
  chooseAssignee,
  openAssignees,
  SILENT_EVENTS,
  USERS,
  USERS_URL,
} from '../../../../../../testing/assignee-picker';
import { WorkCreatePage } from './work-create.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const IDEAS = 'a project with ideas';
const NO_WORK = 'a project with no work';
const ideaId = projectsGoldenMasters.operation(IDEAS, 'getIdea').params['ideaId'];

/**
 * The work create form (epic qits-888): the open project is "a project exists"' one; a create is
 * answered with "a project with no work"'s created ticket, the project's work read again after it
 * with that state's (empty) list.
 */
describe('WorkCreatePage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects/:slug/work/create', component: WorkCreatePage },
          { path: 'work/detail/:id', children: [] },
          { path: 'work', children: [] },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(idpClient),
        provideHeyApiClient(workspacesClient),
        SILENT_EVENTS,
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function ticked() {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await settle();
    }
  }

  async function shown(query: string) {
    const list = goldenMaster('a project exists', 'listProjects');
    const project = list.entries[0].project;
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/projects/${project.slug}/work/create${query}`);
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await navigated;
    await ticked();
    // The Assignee field's agents: the shell's read in the app.
    answerAgents(http);
    await ticked();
    harness.fixture.detectChanges();
    const element = harness.routeNativeElement as HTMLElement;
    const field = <T extends HTMLElement>(label: string) =>
      element.querySelector<T>(`[aria-label="${label}"]`)!;
    const type = (label: string, text: string) => {
      const box = field<HTMLInputElement>(label);
      box.value = text;
      box.dispatchEvent(new Event('input'));
      harness.fixture.detectChanges();
    };
    const button = (label: string) =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
    return { harness, project, element, field, type, button };
  }

  /** Chooses `name` in the Assignee field. */
  async function assigned(harness: RouterTestingHarness, element: HTMLElement, name: string) {
    openAssignees(element);
    await ticked();
    http.expectOne(USERS_URL).flush(USERS);
    answerAgents(http);
    answerLoads(http);
    answerCapacity(http);
    await ticked();
    harness.fixture.detectChanges();
    chooseAssignee(element, name);
    harness.fixture.detectChanges();
  }

  it('sends the assignee by id, and shows its refusal there', async () => {
    const { element, type, button, harness, project } = await shown('?archetype=EPIC');
    type('Title', 'Faster builds');
    await assigned(harness, element, 'qits-12 qits 2');
    button('Create').click();
    await settle();
    const create = http.expectOne('/projects/api/work');
    expect(create.request.body).toEqual({
      archetype: 'EPIC',
      project: project.slug,
      title: 'Faster builds',
      assigneeType: 'AGENT',
      assigneeId: 'a-1',
    });
    const message = 'assigneeId names no agent of qits that still exists.';
    create.flush({ message }, { status: 400, statusText: 'Bad Request' });
    await ticked();
    harness.fixture.detectChanges();
    const alerts = [...element.querySelectorAll('[role=alert]')];
    expect(alerts.map((a) => a.textContent?.trim())).toEqual([message]);
    expect(alerts[0].closest('app-assignee-picker')).not.toBeNull();
    expect(assigneeField(element).value).toBe('qits-12');
  });

  it('is filled from an idea, names it, and sends it as the inspiration', async () => {
    const query = new URLSearchParams({
      archetype: 'EPIC',
      title: 'Faster builds',
      description: 'Cache the dependencies between runs.',
      inspiredBy: ideaId,
    });
    const { element, field, button, harness, project } = await shown(`?${query}`);
    http.expectOne(`/projects/api/ideas/${ideaId}`).flush(goldenMaster(IDEAS, 'getIdea'));
    await ticked();
    harness.fixture.detectChanges();
    expect(element.querySelector('[data-inspired-by] a')?.textContent?.trim()).toBe(
      'Faster builds',
    );
    expect(field<HTMLSelectElement>('Archetype').value).toBe('EPIC');
    expect(field<HTMLInputElement>('Title').value).toBe('Faster builds');
    expect(field<HTMLTextAreaElement>('Description').value).toBe(
      'Cache the dependencies between runs.',
    );
    expect(field('Impetus')).toBeNull();
    button('Create').click();
    await settle();
    const create = http.expectOne('/projects/api/work');
    expect(create.request.body).toEqual({
      archetype: 'EPIC',
      project: project.slug,
      title: 'Faster builds',
      description: 'Cache the dependencies between runs.',
      inspiredBy: ideaId,
    });
    const created = goldenMaster(NO_WORK, 'createWork');
    create.flush(created, { status: 201, statusText: 'Created' });
    await ticked();
    expect(TestBed.inject(Router).url).toBe(`/work/detail/${created.qualifiedId}`);
  });

  it('asks a ticket for its kind and impetus, and shows a refusal in the service’s words', async () => {
    const { element, field, type, button, harness, project } = await shown('?archetype=TICKET');
    expect(field<HTMLSelectElement>('Kind').value).toBe('IMPROVEMENT');
    type('Title', 'Export fails for an empty quarter');
    type('Impetus', 'The CSV export answers 500.');
    await assigned(harness, element, 'dana.weber');
    button('Create').click();
    await settle();
    const create = http.expectOne('/projects/api/work');
    expect(create.request.body).toEqual({
      archetype: 'TICKET',
      project: project.slug,
      title: 'Export fails for an empty quarter',
      ticketType: 'IMPROVEMENT',
      impetus: 'The CSV export answers 500.',
      assigneeType: 'USER',
      assigneeId: 'u-1',
    });
    // An error answer is a status and anything.
    create.flush({ message: 'title is taken' }, { status: 409, statusText: 'Conflict' });
    await ticked();
    harness.fixture.detectChanges();
    expect(element.querySelector('[role=alert]')?.textContent?.trim()).toBe('title is taken');
  });

  it('is made from an error issue: a bug naming the issue, linked, sent as its errorIssue', async () => {
    const fingerprint = '0123456789abcdef0123456789abcdef';
    const query = new URLSearchParams({
      archetype: 'TICKET',
      errorIssue: fingerprint,
      title: 'IllegalStateException: invoice store unreachable',
      description: 'Made from error issue.',
    });
    const { element, field, type, button, project } = await shown(`?${query}`);
    const made = element.querySelector('[data-error-issue]');
    expect(made?.textContent).toContain(`Made from error issue ${fingerprint}`);
    expect(made?.querySelector('a')?.getAttribute('href')).toBe(
      `/projects/${project.slug}/observability/errors/${fingerprint}`,
    );
    expect(field<HTMLSelectElement>('Kind').value).toBe('BUG');
    type('Impetus', 'It fails three times an hour.');
    button('Create').click();
    await settle();
    const create = http.expectOne('/projects/api/work');
    expect(create.request.body).toEqual({
      archetype: 'TICKET',
      project: project.slug,
      title: 'IllegalStateException: invoice store unreachable',
      description: 'Made from error issue.',
      ticketType: 'BUG',
      impetus: 'It fails three times an hour.',
      errorIssue: fingerprint,
    });
    create.flush({ message: 'nope' }, { status: 400, statusText: 'Bad Request' });
    await ticked();
  });

  it('takes a ticket’s kind from the query', async () => {
    const { field } = await shown('?archetype=TICKET&ticketType=bug');
    expect(field<HTMLSelectElement>('Kind').value).toBe('BUG');
  });

  it('creates the item and then a new worker together with it when New agent is chosen (qits-5414)', async () => {
    const { element, type, button, harness, project } = await shown('?archetype=EPIC');
    type('Title', 'Faster builds');
    await assigned(harness, element, 'New agent');
    button('Create').click();
    await settle();
    const create = http.expectOne('/projects/api/work');
    expect(create.request.body).toEqual({
      archetype: 'EPIC',
      project: project.slug,
      title: 'Faster builds',
    });
    const created = goldenMaster(NO_WORK, 'createWork');
    create.flush(created, { status: 201, statusText: 'Created' });
    await settle();
    const worker = http.expectOne('/projects/api/workers');
    expect(worker.request.method).toBe('POST');
    expect(worker.request.body).toMatchObject({
      item: created.qualifiedId,
      expectedAssigneeId: null,
    });
    worker.flush({ name: 'worker-5' }, { status: 201, statusText: 'Created' });
    await ticked();
    expect(TestBed.inject(Router).url).toBe(`/work/detail/${created.qualifiedId}`);
  });

  it('starts no worker when New agent is chosen and Cancel is pressed (qits-5414)', async () => {
    const { element, type, button, harness } = await shown('?archetype=EPIC');
    type('Title', 'Faster builds');
    await assigned(harness, element, 'New agent');
    button('Cancel').click();
    await ticked();
    http.expectNone('/projects/api/workers');
  });

  it('stays with a refusal when room is gone on Create, and retries worker without duplicating the item (qits-5414)', async () => {
    const { element, type, button, harness } = await shown('?archetype=EPIC');
    type('Title', 'Faster builds');
    await assigned(harness, element, 'New agent');
    button('Create').click();
    await settle();
    const created = goldenMaster(NO_WORK, 'createWork');
    http.expectOne('/projects/api/work').flush(created, { status: 201, statusText: 'Created' });
    await settle();
    http
      .expectOne('/projects/api/workers')
      .flush(
        { error: 'NO_SPACE_AVAILABLE', message: 'No node has room.' },
        { status: 409, statusText: 'Conflict' },
      );
    await ticked();
    harness.fixture.detectChanges();
    expect(element.querySelector('app-assignee-picker [role=alert]')?.textContent).toContain(
      'No node has room',
    );
    // Retrying Create does not create a second item.
    button('Create').click();
    await settle();
    http.expectNone('/projects/api/work');
    const retry = http.expectOne('/projects/api/workers');
    expect(retry.request.body).toMatchObject({ item: created.qualifiedId });
    retry.flush({ name: 'worker-6' }, { status: 201, statusText: 'Created' });
    await ticked();
    expect(TestBed.inject(Router).url).toBe(`/work/detail/${created.qualifiedId}`);
  });
});
