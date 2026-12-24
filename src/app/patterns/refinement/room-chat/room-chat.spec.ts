import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { qitsResource } from '@qits/angular';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { WEB_SOCKET, WEB_SOCKET_OPEN, type WebSocketLike } from '$core/platform/web-socket';
import type { RefinementRoom } from '$core/refinement/refinement.consumes';
import { REFINEMENT_ATTACHMENTS } from '$core/refinement/refinement.operations';
import { goldenMaster } from '../../../../testing/golden-masters';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { fakeRoomEvents, pastDebounce } from '../../../../testing/room-events';
import { RoomChat, ROOM_DRAFT_DEBOUNCE_MS } from './room-chat';

/**
 * The room's Chat tab over qits-projects' recordings: the room of "a ticket with a design" (row 1,
 * STARTING), the draft of "a refinement room with a prompt draft" (the old editor's document) and
 * the images of "an epic with a sketch to inline" (one sketch), each room row 1. A running
 * session on a command is derived from the recorded room (RUNNING, `desk-command-1`): no recording
 * holds one. The chat socket is a fake (`WEB_SOCKET`). A draft written in another tab is the
 * recorded draft with another `content` (no recording holds two versions of one draft); the
 * `RefinementRoomChanged` events come from `fakeRoomEvents` (qits-3088).
 */
const ROOM_STATE = 'a ticket with a design';
const DRAFT_STATE = 'a refinement room with a prompt draft';
const IMAGES_STATE = 'an epic with a sketch to inline';
const ROOM = '/projects/api/refinements/1';

const room = (): RefinementRoom =>
  goldenMaster<{ refinement: RefinementRoom }>(ROOM_STATE, 'getRefinement').refinement;
const running = (): RefinementRoom => ({
  ...room(),
  runtimeStatus: 'RUNNING',
  commandId: 'desk-command-1',
  agentId: 'agent-1',
});

class FakeSocket implements WebSocketLike {
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = 0;
  closed = false;
  readonly sent: string[] = [];
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  open() {
    this.readyState = WEB_SOCKET_OPEN;
    this.onopen?.(new Event('open'));
  }
}

@Component({
  imports: [RoomChat],
  template: `<app-room-chat [room]="room()" [images]="images" />`,
})
class Host {
  readonly room = signal<RefinementRoom>(room());
  readonly images = qitsResource(REFINEMENT_ATTACHMENTS, () => ({ path: { id: '1' } }));
}

const settle = () => new Promise((resolve) => setTimeout(resolve));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('RoomChat', () => {
  let http: HttpTestingController;
  let sockets: FakeSocket[];
  let fixture: ComponentFixture<Host>;
  let events: ReturnType<typeof fakeRoomEvents>;

  beforeEach(async () => {
    sockets = [];
    events = fakeRoomEvents();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideTestPlatformOrigins({
          projects: 'https://projects.qits.example',
          workspaces: 'https://workspaces.qits.example',
        }),
        events.provider,
        {
          provide: WEB_SOCKET,
          useValue: (url: string) => {
            const socket = new FakeSocket(url);
            sockets.push(socket);
            return socket;
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await settle();
    http
      .expectOne(`${ROOM}/prompt-attachments`)
      .flush(goldenMaster(IMAGES_STATE, 'listRefinementPromptAttachments'));
    http
      .expectOne(`${ROOM}/prompt-draft`)
      .flush(goldenMaster(DRAFT_STATE, 'getRefinementPromptDraft'));
    await settle();
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const box = () => element().querySelector('textarea') as HTMLTextAreaElement;
  const button = (label: string) =>
    [...element().querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as
      HTMLButtonElement | undefined;
  /** The images are read again after a write (the resource's reload runs on the next tick). */
  const reread = async () => {
    await settle();
    TestBed.tick();
    await settle();
    http
      .expectOne(`${ROOM}/prompt-attachments`)
      .flush(goldenMaster(IMAGES_STATE, 'listRefinementPromptAttachments'));
    await settle();
  };
  const type = (value: string) => {
    box().value = value;
    box().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  it('restores the saved draft and shows the room’s images', () => {
    expect(box().value).toBe('Add the CSV export.');
    expect(element().textContent).toContain('Export data flow');
    expect(element().querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
    expect(element().textContent).toContain('The session is not running.');
    expect(sockets).toHaveLength(0);
  });

  /** The recorded draft, as another tab saved it with `text`. */
  const draftElsewhere = (text: string) => {
    const body = structuredClone(goldenMaster(DRAFT_STATE, 'getRefinementPromptDraft'));
    body.draft.content = JSON.stringify({ text });
    return body;
  };

  it('shows the draft another tab saved (DRAFT), unless something typed here is unsaved', async () => {
    events.emit('DRAFT', 1);
    await pastDebounce();
    http.expectOne(`${ROOM}/prompt-draft`).flush(draftElsewhere('Written elsewhere.'));
    await settle();
    fixture.detectChanges();
    expect(box().value).toBe('Written elsewhere.');

    // Typed here: its save is still on its way when the other tab's draft arrives.
    type('Mine, not saved yet');
    events.emit('DRAFT', 1);
    await pastDebounce();
    const url = `${ROOM}/prompt-draft`;
    http.expectOne({ url, method: 'GET' }).flush(draftElsewhere('Written again.'));
    await settle();
    fixture.detectChanges();
    expect(box().value).toBe('Mine, not saved yet');
    http
      .expectOne({ url, method: 'PUT' })
      .flush(goldenMaster(ROOM_STATE, 'saveRefinementPromptDraft'));
    await settle();
  });

  it('empties the box when the draft was sent or discarded elsewhere', async () => {
    events.emit('DRAFT', 1);
    await pastDebounce();
    http.expectOne(`${ROOM}/prompt-draft`).flush(null, { status: 404, statusText: 'Not Found' });
    await settle();
    fixture.detectChanges();
    expect(box().value).toBe('');
  });

  it('reads nothing for another room’s draft, or another part of this room', async () => {
    events.emit('DRAFT', 2);
    events.emit('DESIGNS', 1);
    await pastDebounce();
    http.expectNone(`${ROOM}/prompt-draft`);
  });

  it('saves the draft once typing stops', async () => {
    type('Write the CSV');
    await wait(ROOM_DRAFT_DEBOUNCE_MS + 50);
    const save = http.expectOne(`${ROOM}/prompt-draft`);
    expect(save.request.method).toBe('PUT');
    expect(save.request.body).toEqual({
      content: '{"text":"Write the CSV"}',
      serializedPrompt: 'Write the CSV',
    });
    save.flush(goldenMaster(ROOM_STATE, 'saveRefinementPromptDraft'));
    await settle();
  });

  it('Discard throws the draft away', async () => {
    button('Discard')!.click();
    await settle();
    const drop = http.expectOne(`${ROOM}/prompt-draft`);
    expect(drop.request.method).toBe('DELETE');
    drop.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    fixture.detectChanges();
    expect(box().value).toBe('');
  });

  it('says the session has said nothing only once the socket is attached (qits-5076)', () => {
    const said = () =>
      [...element().querySelectorAll('p')].find((p) => p.textContent.includes('has said nothing'));
    fixture.componentInstance.room.set(running());
    fixture.detectChanges();
    expect(said()?.classList).toContain('invisible');
    sockets[0].open();
    fixture.detectChanges();
    expect(said()?.classList).not.toContain('invisible');
  });

  it('sends the prompt to a running session over its chat socket, then deletes the draft', async () => {
    fixture.componentInstance.room.set(running());
    fixture.detectChanges();
    expect(sockets.map((s) => s.url)).toEqual([
      'wss://workspaces.qits.example/workspaces/agent/agent-1/chat',
    ]);
    sockets[0].open();
    sockets[0].onmessage?.(
      new MessageEvent('message', {
        data: '{"type":"assistant","message":{"content":[{"type":"text","text":"Ready."}]}}\n',
      }),
    );
    fixture.detectChanges();
    expect(element().textContent).toContain('Ready.');
    button('Send to the session')!.click();
    await settle();
    expect(sockets[0].sent).toEqual(['{"type":"user","text":"Add the CSV export."}']);
    const drop = http.expectOne(`${ROOM}/prompt-draft`);
    expect(drop.request.method).toBe('DELETE');
    drop.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    fixture.detectChanges();
    expect(box().value).toBe('');
  });

  it('deletes an image, then reads the images again', async () => {
    button('Delete')!.click();
    await settle();
    const drop = http.expectOne(`${ROOM}/prompt-attachments/00000000-0000-4000-8000-000000000003`);
    expect(drop.request.method).toBe('DELETE');
    drop.flush(null, { status: 204, statusText: 'No Content' });
    await reread();
  });

  it('adds a pasted image to the room', async () => {
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'shot.png', { type: 'image/png' });
    const paste = new Event('paste', { cancelable: true }) as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', { value: { files: [file] } });
    box().dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    // The image is read with a FileReader first, which takes longer on a busy CI node: wait for the
    // request, up to two seconds, rather than for a fixed time.
    let sent: TestRequest[] = [];
    for (let waited = 0; sent.length === 0 && waited < 2000; waited += 10) {
      await wait(10);
      sent = http.match(`${ROOM}/prompt-attachments`);
    }
    expect(sent).toHaveLength(1);
    const [add] = sent;
    expect(add.request.method).toBe('POST');
    expect(add.request.body).toEqual({
      label: 'Pasted screenshot',
      source: 'PASTE',
      dataBase64: 'iVBORw==',
      mimeType: 'image/png',
    });
    add.flush(goldenMaster(ROOM_STATE, 'addRefinementPromptAttachment'), {
      status: 201,
      statusText: 'Created',
    });
    await reread();
  });

  it('says how to get a conversation when the running session names no agent', () => {
    fixture.componentInstance.room.set({ ...running(), agentId: undefined });
    fixture.detectChanges();
    expect(sockets).toHaveLength(0);
    expect(element().textContent).toContain('The session names no agent');
    // The prompt stays: it can be written and saved, not sent.
    expect(box().value).toBe('Add the CSV export.');
    expect(button('Send to the session')?.disabled).toBe(true);
  });

  it('attaches to the recorded room’s agent', () => {
    const { refinement } = goldenMaster(
      'a project whose agents qits-workspaces runs',
      'getRefinement',
    );
    fixture.componentInstance.room.set(refinement);
    fixture.detectChanges();
    expect(sockets.map((s) => s.url)).toEqual([
      `wss://workspaces.qits.example/workspaces/agent/${refinement.agentId}/chat`,
    ]);
  });
});
