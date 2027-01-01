import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { client as eventsClient } from '../../../api/events/client.gen';
import { provideHeyApiClient } from '../../../api/events/client/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { eventsGoldenMaster } from '../../../../testing/golden-masters';
import { EventsList } from './events-list';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const SLUG = 'contract-00000005';

/** A frame that names its project by a UUID alone (qits-4958). */
const untold = (id: string): DomainEvent => ({
  id,
  name: 'UntoldEvent',
  payload: '{"projectId":"00000000-0000-4000-8000-000000000005"}',
});

describe('EventsList, live', () => {
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(eventsClient),
        { provide: DomainEvents, useValue: { on: () => events.asObservable() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  const reads = () =>
    http.match((request) => request.urlWithParams.split('?')[0] === '/events/api/events');

  /** The project's list, loaded with none. */
  async function render() {
    const fixture = TestBed.createComponent(EventsList);
    fixture.componentRef.setInput('scope', SLUG);
    const turn = async () => {
      fixture.detectChanges();
      await settle();
      fixture.detectChanges();
    };
    await turn();
    const [first] = reads();
    first.flush(eventsGoldenMaster('no events', 'listEvents'));
    await turn();
    const element = fixture.nativeElement as HTMLElement;
    return { element, turn, text: () => element.textContent ?? '' };
  }

  it('puts a frame naming the project at the top, and none naming another', async () => {
    const { turn, text } = await render();
    events.next({ id: 'own', name: 'OwnEvent', payload: `{"projectId":"${SLUG}"}` });
    events.next({ id: 'other', name: 'OtherEvent', payload: '{"projectId":"other"}' });
    await turn();
    expect(text()).toContain('OwnEvent');
    expect(text()).not.toContain('OtherEvent');
    expect(reads()).toHaveLength(0);
  });

  it('reads the list again when it cannot ask whose a frame is (qits-5567)', async () => {
    const { turn, text } = await render();
    events.next(untold('e-1'));
    await turn();
    reads()[0].flush({}, { status: 503, statusText: 'Service Unavailable' });
    await turn();
    await turn();
    const [again, ...rest] = reads();
    expect(rest).toHaveLength(0);
    again.flush({ events: [untold('e-1')], nextCursor: null });
    await turn();
    expect(text()).toContain('UntoldEvent');
  });

  it('asks qits-events whose a frame is that names a UUID alone, and shows it when listed', async () => {
    const { turn, text } = await render();
    events.next(untold('e-1'));
    await turn();
    expect(text()).not.toContain('UntoldEvent');
    const [asked, ...rest] = reads();
    expect(rest).toHaveLength(0);
    expect(new URL(asked.request.urlWithParams, 'http://x').searchParams.getAll('attr')).toEqual([
      `projectid=${SLUG}`,
    ]);
    asked.flush({ events: [untold('e-1')], nextCursor: null });
    await turn();
    expect(text()).toContain('UntoldEvent');
  });

  it('drops such a frame when the project’s list does not hold it', async () => {
    const { turn, text } = await render();
    events.next(untold('e-2'));
    await turn();
    reads()[0].flush(eventsGoldenMaster('no events', 'listEvents'));
    await turn();
    expect(text()).not.toContain('UntoldEvent');
  });

  it('renders an agent event subject with <app-agent-name [lazy]="true"> and zero eager agent HTTP calls (qits-6103)', async () => {
    const agentId = '01a254c6-4744-7643-8573-8c7c75f826d5';
    const { element, turn } = await render();
    events.next({
      id: 'e-agent',
      name: 'AgentActivityChanged',
      payload: JSON.stringify({ projectId: SLUG, agentName: 'worker-40', agentId }),
    });
    await turn();
    const trigger = element.querySelector<HTMLButtonElement>(
      'app-agent-name button.app-agent-trigger',
    );
    expect(trigger?.textContent?.trim()).toBe('worker-40');
    http.expectNone(`/workspaces/api/agents/${agentId}`);
  });
});
