import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as idpClient } from '../../../../api/idp/client.gen';
import { client as workspacesClient } from '../../../../api/workspaces/client.gen';
import { client as projectsClient } from '../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../api/projects/client/client.gen';
import {
  answerAgents,
  assigneeField,
  chooseAssignee,
  openAssignees,
  SILENT_EVENTS,
  USERS,
  USERS_URL,
} from '../../../../../testing/assignee-picker';
import { SelectedProject } from '$core/projects/selected-project';
import type { EditBefore } from '$core/work/work-edits';
import { WorkEdit } from './work-edit';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const BEFORE: EditBefore = {
  title: 'Export fails',
  description: '',
  impetus: 'A customer said so.',
  ticketType: 'BUG',
  assignee: { type: 'AGENT', id: 'a-9', name: 'qits-9' },
  assigneeById: true,
};

/** Edit's assignee (qits-5034); its other fields are the work item page's spec's. */
describe('WorkEdit', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(idpClient),
        provideHeyApiClient(workspacesClient),
        SILENT_EVENTS,
        {
          provide: SelectedProject,
          useValue: { project: signal({ slug: 'qits' }), slug: signal('qits') },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The form over `before`, `name` chosen as the assignee, and Save pressed. */
  async function saved(before: EditBefore, name: string) {
    const fixture = TestBed.createComponent(WorkEdit);
    fixture.componentRef.setInput('qualifiedId', 'qits-1');
    fixture.componentRef.setInput('archetype', 'TICKET');
    fixture.componentRef.setInput('before', before);
    const element = fixture.nativeElement as HTMLElement;
    const ticked = async () => {
      fixture.detectChanges();
      await settle();
      TestBed.tick();
      await settle();
      answerAgents(http);
      await settle();
      fixture.detectChanges();
    };
    const button = () =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Save')!;
    await ticked();
    expect(assigneeField(element).value).toBe(before.assignee?.name ?? '');
    expect(button().disabled).toBe(true);
    openAssignees(element);
    await ticked();
    http.expectOne(USERS_URL).flush(USERS);
    await ticked();
    chooseAssignee(element, name);
    await ticked();
    button().click();
    await settle();
    const call = http.expectOne(({ url }) => url.startsWith('/projects/api/work/qits-1'));
    return { element, fixture, call, ticked, button };
  }

  it('sends the chosen holder’s type and id', async () => {
    const { call } = await saved(BEFORE, 'dana.weber');
    expect(call.request.body).toEqual({
      assigneeType: 'USER',
      assigneeId: 'u-1',
      expectedAssigneeId: 'a-9',
    });
    call.flush({ qualifiedId: 'qits-1' });
  });

  it('states the holder it showed when it was opened, and says when another has it', async () => {
    const { element, fixture, call, ticked, button } = await saved(BEFORE, 'dana.weber');
    const outdated = vi.fn();
    fixture.componentInstance.outdated.subscribe(outdated);
    const changed = { message: 'qits-1 is assigned to scout now', error: 'ASSIGNEE_CHANGED' };
    call.flush(changed, { status: 409, statusText: 'Conflict' });
    await ticked();
    expect(element.querySelector('app-assignee-picker [role=alert]')?.textContent).toContain(
      'The assignee was changed meanwhile, so nothing was saved.',
    );
    expect(outdated).toHaveBeenCalledOnce();
    // The page read the item again: the form keeps what the person chose and what they saw.
    fixture.componentRef.setInput('before', { ...BEFORE, assignee: { name: 'scout' } });
    await ticked();
    expect(assigneeField(element).value).toBe('dana.weber');
    button().click();
    await settle();
    const again = http.expectOne('/projects/api/work/qits-1?overwriteAssignee=true');
    expect(again.request.body).toMatchObject({ expectedAssigneeId: 'a-9' });
    again.flush(changed, { status: 409, statusText: 'Conflict' });
  });

  it('sends null for nobody', async () => {
    const { call } = await saved(BEFORE, 'Nobody');
    expect(call.request.body).toEqual({ assignee: null, expectedAssigneeId: 'a-9' });
    expect(call.request.url).toBe('/projects/api/work/qits-1?overwriteAssignee=true');
    call.flush({ qualifiedId: 'qits-1' });
  });

  it('sends the name to a service from before the ids', async () => {
    const before = { ...BEFORE, assignee: { name: 'nora.lind' }, assigneeById: false };
    const { call } = await saved(before, 'qits-12');
    expect(call.request.body).toEqual({ assignee: 'qits-12' });
    call.flush({ qualifiedId: 'qits-1' });
  });

  it.each([
    [400, 'assigneeId names no agent of qits that still exists. Live agents of qits: scout'],
    [503, 'qits-idp does not answer, so the assignee could not be checked. Nothing was written.'],
  ])('shows a %i of the assignee next to its field, until another is chosen', async (status, m) => {
    const { element, call, ticked } = await saved(BEFORE, 'qits-12');
    call.flush({ message: m }, { status, statusText: 'Refused' });
    await ticked();
    const alerts = () => [...element.querySelectorAll('[role=alert]')];
    expect(alerts().map((a) => a.textContent?.trim())).toEqual([m]);
    expect(alerts()[0].closest('app-assignee-picker')).not.toBeNull();
    // The choice stays, to be sent again.
    expect(assigneeField(element).value).toBe('qits-12');
    openAssignees(element);
    await ticked();
    chooseAssignee(element, 'scout');
    await ticked();
    expect(alerts()).toEqual([]);
  });

  it('shows any other refusal below the buttons', async () => {
    const { element, call, ticked } = await saved(BEFORE, 'scout');
    call.flush({ message: 'title is taken' }, { status: 400, statusText: 'Bad Request' });
    await ticked();
    const alert = element.querySelector('[role=alert]')!;
    expect(alert.textContent?.trim()).toBe('Could not save it — title is taken');
    expect(alert.closest('app-assignee-picker')).toBeNull();
  });
});
