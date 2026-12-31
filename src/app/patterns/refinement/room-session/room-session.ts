import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import { QitsEntity, QitsField, qitsMutation } from '@qits/angular';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { WEB_SOCKET } from '$core/platform/web-socket';
import type { RefinementRoom } from '$core/refinement/refinement.consumes';
import {
  DISCARD_ROOM,
  ENSURE_REFINEMENT,
  STOP_REFINEMENT,
} from '$core/refinement/refinement.operations';
import {
  activityLabel,
  lacksAgent,
  roomSocket,
  type RoomSocket,
  sessionChip,
  wantsSession,
} from '$core/refinement/refinement-room';
import { workWriteRunRefusal } from '$core/work/work-writes';
import { useAgentHarness } from '$core/workspaces/agent-harnesses';
import { useAgentTui } from '$core/workspaces/agent-tui';
import {
  EMPTY_TERMINAL_FRAMES,
  TerminalSocket,
  type TerminalLink,
} from '$core/workspaces/terminal-socket';
import { AgentImageDialog } from '$patterns/agents/agent-image-dialog/agent-image-dialog';
import { VoiceLiveButton } from '$patterns/agents/voice-live-button/voice-live-button';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { TerminalScreen } from '$ui/components/terminal-screen/terminal-screen';

/** What the line beside the terminal says about its socket. */
const LINK_LABELS: Readonly<Record<TerminalLink, string>> = {
  connecting: 'Attaching…',
  open: 'Attached',
  reconnecting: 'Closed. Attaching again…',
  disconnected: 'Closed: the session has ended.',
  lost: 'Closed: could not attach.',
};

/** The write in flight. */
type SessionWrite = 'start' | 'stop' | 'discard';

/**
 * A refinement room's session (qits-3086, ported from qits-projects-frontend's status strip and
 * Agents tab): the session's state (`runtimeStatus`), what its agent does (`agentActivity`) and
 * why it failed (`runtimeError`); then the session's live terminal and the room's verbs.
 *
 * - **Start** (`ENSURE_REFINEMENT`) asks the desk for the session, while it is not running
 *   and not on its way; **Stop** (`STOP_REFINEMENT`) ends it, keeping the room, its draft, images
 *   and designs. Each answers the room, which `changed` hands the page.
 * - **Discard** (`DISCARD_ROOM`) asks twice, then tears the room down: session, draft, images and
 *   designs. The item stays where it is, and the page offers to open a fresh room (`discarded`).
 * - While the session runs on a command, its terminal attaches to its agent at qits-workspaces
 *   (`roomSocket(…, 'terminal')`, through `WEB_SOCKET`; `TerminalSocket`, typed into directly).
 *   Leaving only detaches: the session keeps running. A session that names no agent (`lacksAgent`)
 *   has no terminal, and its place says how to get one.
 * - The page follows the session live (its changes of `SESSION` and `CHAT`), so
 *   the strip and the terminal follow it without a press.
 *
 * A refusal is said in the service's words (`workWriteRunRefusal`), under the verbs. It marks what
 * it shows: the strip is the room (`qitsEntity`, by `id`), each value its field or the fields its
 * words come from. In the browser only, it connects.
 */
@Component({
  selector: 'app-room-session',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    AgentImageDialog,
    Chip,
    QitsEntity,
    QitsField,
    TerminalScreen,
    VoiceLiveButton,
  ],
  host: { class: 'block' },
  template: `
    <section class="flex flex-col gap-4" aria-label="Session">
      <dl
        class="m-0 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 rounded-md border border-line px-4 py-3 text-sm"
        [qitsEntity]="room()"
        entityKey="id"
      >
        <dt class="font-semibold text-fg-soft">Session</dt>
        <dd class="m-0 flex flex-wrap items-center gap-2 text-fg">
          <ui-chip
            [label]="chip().label"
            [tone]="chip().tone"
            [fieldOf]="room()"
            [qitsField]="{ derived: ['runtimeStatus'] }"
          />
          @if (room().runtimeError; as fault) {
            <span class="text-danger" role="alert" [fieldOf]="room()" qitsField="runtimeError">{{
              fault
            }}</span>
          }
        </dd>
        <dt class="font-semibold text-fg-soft">Agent</dt>
        <dd class="m-0 text-fg" [fieldOf]="room()" [qitsField]="{ derived: ['agentActivity'] }">
          {{ activity() }}
        </dd>
      </dl>

      <div class="flex flex-wrap items-center gap-2">
        @if (canStart()) {
          <ui-action-button [action]="start()" />
        }
        @if (canStop()) {
          <ui-action-button [action]="stop()" />
        }
        <ui-action-button [action]="discard()" />
        @if (confirming()) {
          <ui-action-button [action]="cancel()" />
        }
      </div>
      @if (refusal(); as refusal) {
        <p class="m-0 text-sm text-danger" role="alert">{{ refusal }}</p>
      }

      <div class="flex flex-col gap-2">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 class="m-0 text-sm font-semibold text-fg">Terminal</h3>
          @if (socket()) {
            <span
              class="text-sm"
              [class.text-fg-soft]="link() === 'open' || link() === 'connecting'"
              [class.text-danger]="link() !== 'open' && link() !== 'connecting'"
              role="status"
              >{{ linkLabel() }}</span
            >
            @if (link() === 'lost') {
              <button
                type="button"
                class="cursor-pointer border-0 bg-transparent p-0 text-sm text-accent underline"
                (click)="socket()?.rearm()"
              >
                Try to attach again
              </button>
            }
            <app-voice-live-button
              [agentId]="tui.activeAgentId()"
              [harness]="activeHarness()"
              [socket]="socket()"
              [attached]="link() === 'open'"
              (focusTerminal)="focusTerminal()"
            />
          }
          @if (tui.pasteError(); as failure) {
            <span class="paste-failure text-sm text-danger" role="status">{{ failure }}</span>
          }
        </div>
        <div class="h-[min(28rem,50dvh)] min-h-48 overflow-y-auto">
          @if (socket()) {
            <ui-terminal-screen
              [frames]="frames()"
              [attached]="link() === 'open'"
              [acceptImagePaste]="true"
              label="Refinement session terminal"
              (data)="socket()?.send($event)"
              (resized)="socket()?.resize($event.cols, $event.rows)"
              (openLink)="tui.openLink($event)"
              (activeAgentChange)="tui.setActiveAgent($event)"
              (openImages)="tui.openImagePreview($event)"
              (imagePaste)="tui.pasteImages($event)"
            />
          } @else {
            <p
              class="no-terminal m-0 flex h-full min-h-48 items-center justify-center rounded-md border border-dashed border-line px-4 text-center text-sm text-fg-soft"
            >
              @if (lacksAgent()) {
                The session names no agent, so there is no terminal to show. Stop it, then start it
                again.
              } @else {
                The session’s terminal shows here while it runs.
              }
            </p>
          }
        </div>
      </div>
    </section>
    @if (tui.imagePreviewAgentId(); as previewAgentId) {
      <app-agent-image-dialog [agentId]="previewAgentId" (closed)="closeImagePreview()" />
    }
  `,
})
export class RoomSession {
  private readonly origins = inject(PlatformOrigins);
  private readonly openSocket = inject(WEB_SOCKET);
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly ensuring = qitsMutation(ENSURE_REFINEMENT);
  private readonly stopping = qitsMutation(STOP_REFINEMENT);
  private readonly discarding = qitsMutation(DISCARD_ROOM);

  /** The room, as the page read it. */
  readonly room = input.required<RefinementRoom>();

  /** Start or Stop answered: the page reads the room again. */
  readonly changed = output<void>();
  /** The room was torn down. */
  readonly discarded = output<void>();

  protected readonly chip = computed(() => sessionChip(this.room().runtimeStatus));
  protected readonly activity = computed(
    () => activityLabel(this.room().agentActivity) ?? 'No agent activity reported.',
  );

  protected readonly canStart = computed(() => wantsSession(this.room()));
  protected readonly canStop = computed(() => {
    const status = this.room().runtimeStatus;
    return !!status && status !== 'STOPPED';
  });

  /** The write in flight; null for none. */
  private readonly busy = signal<SessionWrite | null>(null);
  /** Discard pressed once: the next press sends it. */
  protected readonly confirming = signal(false);
  /** Why the last write failed. */
  protected readonly refusal = signal<string | null>(null);

  protected readonly start = computed((): Action => ({
    label: this.busy() === 'start' ? 'Starting…' : 'Start',
    variant: 'success',
    disabled: this.busy() !== null,
    details: { items: ['Asks the desk for this room’s session.'] },
    callback: () => void this.write('start', 'start the session'),
  }));

  protected readonly stop = computed((): Action => ({
    label: this.busy() === 'stop' ? 'Stopping…' : 'Stop',
    variant: 'muted',
    disabled: this.busy() !== null,
    details: { items: ['Ends the session. The room, its draft, images and designs stay.'] },
    callback: () => void this.write('stop', 'stop the session'),
  }));

  protected readonly discard = computed((): Action => ({
    label:
      this.busy() === 'discard'
        ? 'Discarding…'
        : this.confirming()
          ? 'Confirm discard?'
          : 'Discard room',
    variant: this.confirming() ? 'danger' : 'muted',
    disabled: this.busy() !== null,
    details: this.confirming()
      ? undefined
      : {
          title: 'Discard the room',
          items: [
            'Stops the session and deletes the room with its draft, images and designs.',
            'The item stays where it is; a new room can be opened later.',
          ],
        },
    callback: () => void this.pressDiscard(),
  }));

  protected readonly cancel = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.busy() !== null,
    callback: () => this.confirming.set(false),
  }));

  protected readonly lacksAgent = computed(() => lacksAgent(this.room()));
  protected readonly socket = signal<TerminalSocket | null>(null);
  protected readonly tui = useAgentTui({
    socket: () => this.socket(),
    initialAgentId: () => this.room().agentId ?? null,
  });
  protected readonly activeHarness = useAgentHarness({
    activeAgentId: () => (this.socket() ? this.tui.activeAgentId() : null),
  });
  protected readonly frames = computed(() => this.socket()?.frames() ?? EMPTY_TERMINAL_FRAMES);
  protected readonly link = computed<TerminalLink>(() => this.socket()?.status() ?? 'connecting');
  protected readonly linkLabel = computed(() => LINK_LABELS[this.link()]);

  /** The key of the socket on hand (`roomSocket`). */
  private socketFor: string | null = null;

  constructor() {
    if (!this.browser) return;
    effect(() => {
      const at = roomSocket(this.origins.api('workspaces'), this.room(), 'terminal');
      untracked(() => this.attach(at));
    });
    inject(DestroyRef).onDestroy(() => this.detach());
  }

  protected focusTerminal(): void {
    this.host.nativeElement
      .querySelector<HTMLTextAreaElement>('ui-terminal-screen textarea')
      ?.focus();
  }

  protected closeImagePreview(): void {
    this.tui.closeImagePreview();
    this.focusTerminal();
  }

  private async pressDiscard(): Promise<void> {
    if (!this.confirming()) {
      this.confirming.set(true);
      this.refusal.set(null);
      return;
    }
    const gone = await this.write('discard', 'discard the room');
    this.confirming.set(false);
    if (gone) this.discarded.emit();
  }

  /** Runs one write; true when it went through. */
  private async write(which: SessionWrite, doing: string): Promise<boolean> {
    const id = this.room().id;
    if (this.busy() || id == null) return false;
    this.busy.set(which);
    this.refusal.set(null);
    try {
      const params = { path: { id: `${id}` } };
      if (which === 'start') await this.ensuring.run(params);
      else if (which === 'stop') await this.stopping.run(params);
      else await this.discarding.run(params);
      if (which !== 'discard') this.changed.emit();
      return true;
    } catch (error) {
      this.refusal.set(`Could not ${doing} — ${workWriteRunRefusal(error)}`);
      return false;
    } finally {
      this.busy.set(null);
    }
  }

  private attach(at: RoomSocket | null): void {
    if ((at?.key ?? null) === this.socketFor) return;
    this.detach();
    if (!at) return;
    const socket = new TerminalSocket(at.url, this.openSocket, this.document);
    this.socketFor = at.key;
    this.socket.set(socket);
    socket.connect();
  }

  private detach(): void {
    this.socket()?.close();
    this.socket.set(null);
    this.socketFor = null;
  }
}
