import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client as idpClient } from '../../../../api/idp/client.gen';
import { client as workspacesClient } from '../../../../api/workspaces/client.gen';
import { client as projectsClient } from '../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../api/projects/client/client.gen';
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
} from '../../../../../testing/assignee-picker';
import type { EditFields } from '$core/work/work-edits';
import { WorkEdit } from './work-edit';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const BEFORE: EditFields = {
  title: 'Export fails',
  description: '',
  impetus: 'A customer said so.',
  ticketType: 'BUG',
  assignee: { type: 'AGENT', id: 'a-9', name: 'qits-9' },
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
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The form over `before`, `name` chosen as the assignee, and Save pressed. */
  async function saved(before: EditFields, name: string) {
    const fixture = TestBed.createComponent(WorkEdit);
    fixture.componentRef.setInput('qualifiedId', 'qits-1');
    fixture.componentRef.setInput('project', 'qits');
    fixture.componentRef.setInput('archetype', 'TICKET');
    fixture.componentRef.setInput('before', before);
    const element = fixture.nativeElement as HTMLElement;
    const ticked = async () => {
      fixture.detectChanges();
      await settle();
      TestBed.tick();
      await settle();
      answerAgents(http);
      answerLoads(http);
      answerCapacity(http);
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

  it.each([
    [400, 'assigneeId names no agent of qits that still exists. Live agents of qits: scout'],
    [503, 'qits-idp does not answer, so the assignee could not be checked. Nothing was written.'],
  ])('shows a %i of the assignee next to its field, until another is chosen', async (status, m) => {
    const { element, call, ticked } = await saved(BEFORE, 'qits-12 2');
    call.flush({ message: m }, { status, statusText: 'Refused' });
    await ticked();
    const alerts = () => [...element.querySelectorAll('[role=alert]')];
    expect(alerts().map((a) => a.textContent?.trim())).toEqual([m]);
    expect(alerts()[0].closest('app-assignee-picker')).not.toBeNull();
    // The choice stays, to be sent again.
    expect(assigneeField(element).value).toBe('qits-12');
    openAssignees(element);
    await ticked();
    chooseAssignee(element, 'scout 0');
    await ticked();
    expect(alerts()).toEqual([]);
  });

  it('shows any other refusal below the buttons', async () => {
    const { element, call, ticked } = await saved(BEFORE, 'scout 0');
    call.flush({ message: 'title is taken' }, { status: 400, statusText: 'Bad Request' });
    await ticked();
    const alert = element.querySelector('[role=alert]')!;
    expect(alert.textContent?.trim()).toBe('Could not save it — title is taken');
    expect(alert.closest('app-assignee-picker')).toBeNull();
  });

  describe('New agent (qits-5414)', () => {
    async function pickNewAgent(before: EditFields = BEFORE) {
      const fixture = TestBed.createComponent(WorkEdit);
      fixture.componentRef.setInput('qualifiedId', 'qits-1');
      fixture.componentRef.setInput('project', 'qits');
      fixture.componentRef.setInput('archetype', 'TICKET');
      fixture.componentRef.setInput('before', before);
      const element = fixture.nativeElement as HTMLElement;
      const ticked = async () => {
        fixture.detectChanges();
        await settle();
        TestBed.tick();
        await settle();
        answerAgents(http);
        answerLoads(http);
        answerCapacity(http);
        await settle();
        fixture.detectChanges();
      };
      const button = (label: string) =>
        [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
      await ticked();
      openAssignees(element);
      await ticked();
      http.expectOne(USERS_URL).flush(USERS);
      await ticked();
      chooseAssignee(element, 'New agent');
      await ticked();
      return { fixture, element, ticked, button };
    }

    it('creates a worker together with the item on Save', async () => {
      const { fixture, ticked, button } = await pickNewAgent();
      const onSaved = vi.fn();
      fixture.componentInstance.saved.subscribe(onSaved);
      button('Save').click();
      await settle();
      const create = http.expectOne('/projects/api/workers');
      expect(create.request.method).toBe('POST');
      expect(create.request.body).toMatchObject({
        item: 'qits-1',
        expectedAssigneeId: 'a-9',
        overwriteAssignee: true,
      });
      expect(create.request.body.requestKey).toBeTruthy();
      create.flush({ name: 'worker-5' }, { status: 201, statusText: 'Created' });
      await ticked();
      expect(onSaved).toHaveBeenCalledOnce();
    });

    it('starts no worker when the form is cancelled', async () => {
      const { fixture, ticked, button } = await pickNewAgent();
      const onCancelled = vi.fn();
      fixture.componentInstance.cancelled.subscribe(onCancelled);
      button('Cancel').click();
      await ticked();
      http.expectNone('/projects/api/workers');
      expect(onCancelled).toHaveBeenCalledOnce();
    });

    it('says so and stays when room is gone on Save', async () => {
      const { fixture, element, ticked, button } = await pickNewAgent();
      const onSaved = vi.fn();
      fixture.componentInstance.saved.subscribe(onSaved);
      button('Save').click();
      await settle();
      const create = http.expectOne('/projects/api/workers');
      create.flush(
        { error: 'NO_SPACE_AVAILABLE', message: 'No node has room.' },
        { status: 409, statusText: 'Conflict' },
      );
      await ticked();
      expect(onSaved).not.toHaveBeenCalled();
      expect(element.querySelector('app-assignee-picker [role=alert]')?.textContent).toContain(
        'No node has room',
      );
      expect(assigneeField(element).value).toBe('New agent');
    });
  });
});
