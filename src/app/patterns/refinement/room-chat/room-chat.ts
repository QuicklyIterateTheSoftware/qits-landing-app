import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import {
  QitsEntity,
  QitsEntityList,
  QitsField,
  qitsMutation,
  qitsResource,
  sourceMark,
  type QitsResourceRef,
} from '@qits/angular';
import { readAsDataUrl } from '$core/images/image-paste';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { WEB_SOCKET } from '$core/platform/web-socket';
import type {
  RefinementRoom,
  RoomAttachment,
  RoomImages,
} from '$core/refinement/refinement.consumes';
import {
  ADD_REFINEMENT_ATTACHMENT,
  DELETE_REFINEMENT_ATTACHMENT,
  DELETE_REFINEMENT_PROMPT_DRAFT,
  REFINEMENT_PROMPT_DRAFT,
  SAVE_REFINEMENT_PROMPT_DRAFT,
} from '$core/refinement/refinement.operations';
import {
  attachmentSrc,
  base64Of,
  draftBody,
  draftText,
  lacksAgent,
  roomSocket,
  type RoomSocket,
} from '$core/refinement/refinement-room';
import { readSettled } from '$core/events/live-changes';
import { roomRefresh } from '$core/refinement/room-events';
import { followRoomChanges, ROOM_LIVE } from '$core/refinement/room-live';
import { loadState } from '$core/resources/load-state';
import { workWriteRunRefusal } from '$core/work/work-writes';
import { buildConversation } from '$core/workspaces/chat-model';
import { ChatSocket, type ChatLink } from '$core/workspaces/chat-socket';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Conversation } from '$patterns/workspaces/conversation/conversation';
import { EmptyText } from '$ui/components/spinner/empty-text';
import type { LoadState } from '$ui/components/spinner/spinner';

/** How long typing must pause before the draft is saved. */
export const ROOM_DRAFT_DEBOUNCE_MS = 750;

/** Where the draft stands against what is saved. */
type SaveState = 'clean' | 'pending' | 'saving' | 'dirty';

/** What the line above the conversation says about the chat socket. */
const LINK_LABELS: Readonly<Record<ChatLink, string>> = {
  connecting: 'Attaching…',
  open: 'Attached',
  reconnecting: 'Closed. Attaching again…',
  disconnected: 'The conversation has ended.',
  lost: 'Closed: could not attach.',
};

/**
 * A refinement room's Chat tab (qits-3086, ported from qits-projects-frontend's Chat tab and prompt
 * panel): the session's conversation and the room's prompt.
 *
 * - **The conversation**: while the session runs on a command, its agent's chat socket at
 *   qits-workspaces (`roomSocket(…, 'chat')`, `ChatSocket`: it replays the whole conversation on
 *   open), drawn by `app-conversation` (`buildConversation`). Leaving only detaches. While the
 *   session does not run, or names no agent (`lacksAgent`), the tab says so.
 * - **The prompt** is the room's draft on qits-projects (`REFINEMENT_PROMPT_DRAFT`, restored on
 *   entering the room and again on a change of the room's `DRAFT` (`ROOM_LIVE`) while nothing typed here is
 *   unsaved, qits-3088; a 404 is no draft), saved `ROOM_DRAFT_DEBOUNCE_MS` after typing stops
 *   (`SAVE_REFINEMENT_PROMPT_DRAFT`, `{"text": …}` as its `content`) and thrown away by Discard
 *   (`DELETE_REFINEMENT_PROMPT_DRAFT`). Send hands it to the session over the chat socket
 *   (`{"type":"user","text":…}`), then deletes the draft. A draft the old room wrote (its editor's
 *   document) is restored from its `serializedPrompt`.
 * - **Images** (`images`, the page's read of the room's images): pasted into the prompt box or chosen
 *   with Add image, each is added (`ADD_REFINEMENT_ATTACHMENT`, `source: PASTE`, its bytes as
 *   base64) and shown with its label; Delete removes one (`DELETE_REFINEMENT_ATTACHMENT`). The list
 *   is read again after each write, and on `IMAGES` (the page's). The session reads them by their room; they ride no message.
 *
 * Not ported: the old panel's speech input (this app has none) and "Refine into prompt" (the
 * rewrite is a workspace daemon's; a room has none, qits-3089).
 */
@Component({
  selector: 'app-room-chat',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, Conversation, EmptyText, QitsEntity, QitsEntityList, QitsField],
  host: { class: 'block' },
  template: `
    <section class="flex flex-col gap-4" aria-label="Chat">
      <div class="flex flex-col gap-2">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 class="m-0 text-sm font-semibold text-fg">Conversation</h3>
          @if (socket()) {
            <span class="text-sm text-fg-soft" role="status">{{ linkLabel() }}</span>
            @if (socket()?.queued(); as queued) {
              <span class="text-sm text-fg-soft" role="status">{{ queued }} waiting to send</span>
            }
          }
        </div>
        <div class="max-h-[32rem] min-h-32 overflow-y-auto rounded-md border border-line p-3">
          @if (!socket()) {
            <p class="no-session m-0 text-sm text-fg-soft">
              @if (lacksAgent()) {
                The session names no agent, so there is no conversation to show. Stop it on the
                Session tab, then start it again.
              } @else {
                The session is not running. Start it on the Session tab to talk to its agent.
              }
            </p>
          } @else if (items().length === 0) {
            <p [uiEmptyText]="saidState()" class="m-0 text-sm text-fg-soft">
              The session has said nothing yet.
            </p>
          } @else {
            <app-conversation [items]="items()" />
          }
        </div>
      </div>

      <div class="flex flex-col gap-2">
        <label class="flex flex-col gap-1 text-sm font-semibold text-fg" for="room-prompt"
          >Prompt</label
        >
        <textarea
          id="room-prompt"
          class="min-h-28 rounded-md border border-line bg-surface p-2 font-sans text-sm text-fg"
          placeholder="Say the next thing. Paste a screenshot to add it to the room."
          [attr.data-qits-source]="draftSource"
          data-qits-derived="draft.content draft.serializedPrompt"
          [value]="text()"
          (input)="onType($any($event.target).value)"
          (paste)="onPaste($event)"
        ></textarea>
        <div class="flex flex-wrap items-center gap-2">
          <ui-action-button [action]="sendAction()" />
          <ui-action-button [action]="discardAction()" />
          <label
            class="cursor-pointer rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-fg hover:bg-surface-subtle"
          >
            Add image
            <input
              class="sr-only"
              type="file"
              accept="image/png,image/jpeg"
              (change)="onChoose($event)"
            />
          </label>
          @if (saveLabel(); as label) {
            <span class="text-sm text-fg-soft" role="status">{{ label }}</span>
          }
        </div>
        @if (problem(); as problem) {
          <p class="m-0 text-sm text-danger" role="alert">{{ problem }}</p>
        }
      </div>

      <div class="flex flex-col gap-2" [qitsEntityList]="images()">
        <h3 class="m-0 text-sm font-semibold text-fg">Images</h3>
        @if (attachments().length === 0) {
          <p [uiEmptyText]="imagesState()" class="m-0 text-sm text-fg-soft">No images yet.</p>
        }
        <ul class="m-0 flex list-none flex-wrap gap-3 p-0">
          @for (image of attachments(); track image.id) {
            <li
              class="flex w-40 flex-col gap-1 rounded-md border border-line p-2"
              [qitsEntity]="image"
              entityKey="id"
            >
              <img
                class="h-24 w-full rounded-sm object-contain"
                alt=""
                [src]="srcOf(image)"
                [fieldOf]="image"
                [qitsField]="{ derived: ['mimeType', 'dataBase64'] }"
              />
              <span class="truncate text-xs text-fg" [fieldOf]="image" qitsField="label">{{
                image.label
              }}</span>
              <span class="text-xs text-fg-muted" [fieldOf]="image" qitsField="source">{{
                image.source
              }}</span>
              <button
                type="button"
                class="delete-image cursor-pointer self-start border-0 bg-transparent p-0 text-xs text-danger underline disabled:opacity-50"
                [disabled]="busy()"
                (click)="remove(image)"
              >
                Delete
              </button>
            </li>
          }
        </ul>
      </div>
    </section>
  `,
})
export class RoomChat {
  private readonly origins = inject(PlatformOrigins);
  private readonly openSocket = inject(WEB_SOCKET);
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly saving = qitsMutation(SAVE_REFINEMENT_PROMPT_DRAFT);
  private readonly discarding = qitsMutation(DELETE_REFINEMENT_PROMPT_DRAFT);
  private readonly adding = qitsMutation(ADD_REFINEMENT_ATTACHMENT);
  private readonly deleting = qitsMutation(DELETE_REFINEMENT_ATTACHMENT);

  /** The room, as the page read it. */
  readonly room = input.required<RefinementRoom>();
  /** The page's read of the room's images. */
  readonly images = input.required<QitsResourceRef<RoomImages>>();

  /** The room's row id. */
  private readonly roomId = computed(() => this.room().id);

  /** The room's live stream, from the page. */
  private readonly live = inject(ROOM_LIVE);

  /**
   * The saved draft, in the browser only; read again when the room's draft changes (`DRAFT`,
   * qits-3088: written in another tab, or sent and deleted there).
   */
  private readonly draft = qitsResource(
    readSettled(REFINEMENT_PROMPT_DRAFT, () => this.live()),
    () => {
      const id = this.roomId();
      return this.browser && id != null ? { path: { id: `${id}` } } : undefined;
    },
    { refreshOn: roomRefresh(['DRAFT'], () => this.roomId(), this.live) },
  );
  protected readonly draftSource = sourceMark(REFINEMENT_PROMPT_DRAFT);

  /** The prompt box. */
  protected readonly text = signal('');
  protected readonly save = signal<SaveState>('clean');
  protected readonly problem = signal<string | null>(null);
  protected readonly busy = signal(false);
  private readonly sending = signal(false);

  protected readonly imagesState = computed(() => loadState(this.images()));

  protected readonly attachments = computed(() => {
    const images = this.images();
    return (images.hasValue() ? images.value()?.attachments : undefined) ?? [];
  });

  protected readonly saveLabel = computed(() => {
    switch (this.save()) {
      case 'pending':
        return 'Not saved yet';
      case 'saving':
        return 'Saving…';
      case 'dirty':
        return 'Not saved: the next edit retries';
      default:
        return '';
    }
  });

  protected readonly lacksAgent = computed(() => lacksAgent(this.room()));
  protected readonly socket = signal<ChatSocket | null>(null);
  protected readonly items = computed(() => buildConversation(this.socket()?.lines() ?? []).items);
  /** Whether what was said is there: the socket replays it once it is attached. */
  protected readonly saidState = computed((): LoadState => {
    const link = this.socket()?.status();
    if (link === 'lost') return 'error';
    return link === 'open' || link === 'disconnected' ? 'loaded' : 'loading';
  });
  protected readonly linkLabel = computed(
    () => LINK_LABELS[this.socket()?.status() ?? 'connecting'],
  );

  protected readonly sendAction = computed((): Action => ({
    label: this.sending() ? 'Sending…' : 'Send to the session',
    variant: 'success',
    disabled: !this.text().trim() || !this.socket() || this.sending(),
    callback: () => void this.send(),
  }));

  protected readonly discardAction = computed((): Action => ({
    label: 'Discard',
    variant: 'muted',
    disabled: !this.text() && this.save() === 'clean',
    callback: () => void this.discard(),
  }));

  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The room whose draft was restored. */
  private restoredFor: number | null = null;
  /** The key of the socket on hand (`roomSocket`). */
  private socketFor: string | null = null;

  constructor() {
    if (!this.browser) return;
    followRoomChanges(this.live, this.draft, ['DRAFT'], () => this.roomId());
    effect(() => {
      const status = this.draft.status();
      if (status !== 'resolved' && status !== 'error' && status !== 'local') return;
      untracked(() => this.restore());
    });
    effect(() => {
      const at = roomSocket(this.origins.api('workspaces'), this.room(), 'chat');
      untracked(() => this.attach(at));
    });
    inject(DestroyRef).onDestroy(() => {
      this.clearTimer();
      this.detach();
    });
  }

  protected srcOf(image: RoomAttachment): string {
    return attachmentSrc(image);
  }

  protected onType(value: string): void {
    this.text.set(value);
    this.save.set('pending');
    this.clearTimer();
    this.timer = setTimeout(() => void this.write(), ROOM_DRAFT_DEBOUNCE_MS);
  }

  /** A pasted image is added to the room; pasted text goes into the box as usual. */
  protected onPaste(event: ClipboardEvent): void {
    const files = [...(event.clipboardData?.files ?? [])].filter((file) =>
      file.type.startsWith('image/'),
    );
    if (files.length === 0) return;
    event.preventDefault();
    for (const file of files) void this.addFile(file, 'Pasted screenshot');
  }

  protected onChoose(event: Event): void {
    const field = event.target as HTMLInputElement;
    const file = field.files?.[0];
    if (file) void this.addFile(file, file.name || 'Image');
    field.value = '';
  }

  protected async remove(image: RoomAttachment): Promise<void> {
    const id = this.roomId();
    if (id == null || !image.id || this.busy()) return;
    this.busy.set(true);
    this.problem.set(null);
    try {
      await this.deleting.run({ path: { id: `${id}`, attachmentId: image.id } });
      this.images().reload();
    } catch (error) {
      this.problem.set(`Could not delete the image — ${workWriteRunRefusal(error)}`);
    } finally {
      this.busy.set(false);
    }
  }

  private async addFile(file: File, label: string): Promise<void> {
    const id = this.roomId();
    if (id == null) return;
    this.busy.set(true);
    this.problem.set(null);
    try {
      const dataBase64 = base64Of(await readAsDataUrl(file));
      await this.adding.run({
        path: { id: `${id}` },
        body: { label, source: 'PASTE', dataBase64, mimeType: file.type || 'image/png' },
      });
      this.images().reload();
    } catch (error) {
      this.problem.set(`Could not add the image — ${workWriteRunRefusal(error)}`);
    } finally {
      this.busy.set(false);
    }
  }

  /** The first answer of the room's draft read fills the box; a 404 leaves it empty. */
  /**
   * Shows the saved draft: once per room, then each time it is read again after a `DRAFT` event,
   * but only while the prompt box holds nothing unsaved (typing here is never overwritten). A draft
   * gone after its first restore (sent or discarded elsewhere) empties the box.
   */
  private restore(): void {
    const id = this.roomId();
    if (id == null) return;
    const again = this.restoredFor === id;
    this.restoredFor = id;
    if (this.save() !== 'clean') return;
    if (!this.draft.hasValue()) {
      if (again) this.text.set('');
      return;
    }
    const draft = this.draft.value()?.draft;
    this.text.set(draftText(draft?.content, draft?.serializedPrompt));
  }

  private async write(): Promise<void> {
    this.clearTimer();
    const id = this.roomId();
    if (id == null) return;
    this.save.set('saving');
    try {
      await this.saving.run({ path: { id: `${id}` }, body: draftBody(this.text()) });
      if (this.save() === 'saving') this.save.set('clean');
      this.problem.set(null);
    } catch (error) {
      this.save.set('dirty');
      this.problem.set(`The draft is not saved — ${workWriteRunRefusal(error)}`);
    }
  }

  private async discard(): Promise<void> {
    this.clearTimer();
    this.text.set('');
    this.save.set('clean');
    await this.dropDraft('The draft could not be discarded');
  }

  private async send(): Promise<void> {
    const socket = this.socket();
    const prompt = this.text().trim();
    if (!socket || !prompt || this.sending()) return;
    this.sending.set(true);
    this.clearTimer();
    socket.send(prompt);
    this.text.set('');
    this.save.set('clean');
    await this.dropDraft('The prompt was sent, but its draft could not be deleted');
    this.sending.set(false);
  }

  private async dropDraft(failure: string): Promise<void> {
    const id = this.roomId();
    if (id == null) return;
    try {
      await this.discarding.run({ path: { id: `${id}` } });
      this.problem.set(null);
    } catch (error) {
      this.problem.set(`${failure} — ${workWriteRunRefusal(error)}`);
    }
  }

  private attach(at: RoomSocket | null): void {
    if ((at?.key ?? null) === this.socketFor) return;
    this.detach();
    if (!at) return;
    const socket = new ChatSocket(at.url, this.openSocket, this.document);
    this.socketFor = at.key;
    this.socket.set(socket);
    socket.connect();
  }

  private detach(): void {
    this.socket()?.close();
    this.socket.set(null);
    this.socketFor = null;
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
