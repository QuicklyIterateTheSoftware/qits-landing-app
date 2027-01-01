import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  PLATFORM_ID,
  untracked,
} from '@angular/core';
import {
  isVoiceLiveHarness,
  QitsAgentVoiceService,
  type VoiceBridgeState,
  type VoiceLiveHarness,
} from '@qits/angular';
import { PlatformOrigins } from '$core/platform/platform-origins';
import type { TerminalSocket } from '$core/workspaces/terminal-socket';

/**
 * Shared **Voice Live** toggle button for Antigravity (`AGY`) and Claude (`CLAUDE`) agent web
 * terminals (qits-6046, qits-6089, qits-6140): delegates to `@qits/angular`'s shared root
 * {@link QitsAgentVoiceService} so terminal views and the bottom-left Agents dock stay in sync
 * without opening competing `/audio` sockets or triggering `1000 superseded`.
 *
 * - Renders **only** when `harness` is `'AGY'` or `'CLAUDE'` and an `agentId` is active; renders
 *   nothing for unknown harnesses or non-agent terminals.
 * - Disabled while `attached` is false (`link() !== 'open'`) unless this agent already has an
 *   active Voice Live session (e.g. started from the bottom-left Agents dock), in which case
 *   clicking stops the shared session cleanly.
 * - Preserves automatic teardown (closing the audio WS, stopping mic tracks, and closing
 *   `AudioContext` without sending a stop command) on terminal detach, active-agent switch
 *   (`OSC 5113;agent;<id>`), harness change, socket replacement, or component destruction for
 *   terminal-started sessions (`sessionOrigin === 'terminal'`), while leaving dock-started
 *   sessions (`sessionOrigin === 'dock'`) running across route changes and dialog closures.
 * - Emits `focusTerminal` after clicks so keyboard input returns to xterm's textarea.
 */
@Component({
  selector: 'app-voice-live-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (visible()) {
      <button
        type="button"
        class="voice-live inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold disabled:cursor-default disabled:opacity-50"
        [class.border-line]="!thisLive()"
        [class.bg-surface]="!thisLive()"
        [class.text-fg]="!thisLive()"
        [class.hover:bg-surface-subtle]="!thisLive()"
        [class.border-danger-line]="thisLive() && !thisMuted()"
        [class.bg-danger-soft]="thisLive() && !thisMuted()"
        [class.text-danger-strong]="thisLive() && !thisMuted()"
        [class.border-warning-line]="thisMuted()"
        [class.bg-warning-soft]="thisMuted()"
        [class.text-warning-strong]="thisMuted()"
        [class.hover:bg-surface-muted]="thisLive()"
        [attr.aria-pressed]="thisLive()"
        [attr.aria-busy]="busy() ? 'true' : null"
        [attr.data-voice-muted]="thisMuted() ? 'true' : null"
        [disabled]="disabled()"
        (click)="toggle()"
      >
        @if (thisLive()) {
          <span
            class="voice-live-dot h-2 w-2 rounded-full"
            [class.bg-danger]="!thisMuted()"
            [class.bg-warning]="thisMuted()"
            aria-hidden="true"
          ></span>
        }
        <span>{{ label() }}</span>
      </button>
      @if (error(); as failure) {
        <span class="voice-error text-xs text-danger" role="alert">{{ failure }}</span>
      }
      @if (hint(); as hint) {
        <span class="voice-hint text-xs text-fg-muted" role="status">{{ hint }}</span>
      }
    }
  `,
})
export class VoiceLiveButton {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly origins = inject(PlatformOrigins);
  private readonly voice = inject(QitsAgentVoiceService);

  /** Active agent id (from `useAgentTui().activeAgentId()`). */
  readonly agentId = input<string | null>(null);
  /** Optional readable agent label displayed in the shared Agents dock while active. */
  readonly agentLabel = input<string | null>(null);
  /** Resolved harness of the active agent (`'AGY'` or `'CLAUDE'` enables the button; all others hide it). */
  readonly harness = input<string | null>(null);
  /** Attached terminal socket used to send harness voice start/stop commands. */
  readonly socket = input<TerminalSocket | null>(null);
  /** Whether the terminal socket is currently attached (`link() === 'open'`). */
  readonly attached = input(false);
  /** Emitted after clicking the button so the host returns focus to xterm's textarea. */
  readonly focusTerminal = output<void>();

  protected readonly visible = computed(
    () => this.browser && isVoiceLiveHarness(this.harness()) && Boolean(this.agentId()),
  );

  protected readonly thisActive = computed(() => {
    const id = this.agentId();
    return Boolean(id) && this.voice.active() && this.voice.activeAgentId() === id;
  });

  protected readonly thisLive = computed(() => {
    const id = this.agentId();
    return Boolean(id) && this.voice.live() && this.voice.activeAgentId() === id;
  });

  protected readonly thisMuted = computed(() => this.thisLive() && this.voice.muted());

  protected readonly thisState = computed<VoiceBridgeState>(() => {
    if (this.thisActive()) return this.voice.state();
    const id = this.agentId();
    if (id && this.voice.state() === 'error' && this.voice.lastAgentId() === id) {
      return 'error';
    }
    return 'idle';
  });

  protected readonly busy = computed(
    () => this.thisState() === 'requesting-mic' || this.thisState() === 'connecting',
  );

  protected readonly disabled = computed(() => !this.attached() && !this.thisActive());

  protected readonly error = computed(() =>
    this.thisState() === 'error' ? this.voice.error() : null,
  );

  protected readonly hint = computed(() => (this.thisActive() ? this.voice.hint() : null));

  protected readonly label = computed(() => {
    switch (this.thisState()) {
      case 'requesting-mic':
        return 'Starting mic…';
      case 'connecting':
        return 'Connecting…';
      case 'live':
        return this.thisMuted() ? 'Stop Voice (Muted)' : 'Stop Voice';
      case 'idle':
      case 'error':
        return 'Voice Live';
    }
  });

  /**
   * Tracks a session started by *this* terminal button (`sessionOrigin === 'terminal'`), so
   * terminal-owned sessions preserve teardown on detach / agent switch / harness change / socket
   * swap / destroy, whereas dock-started sessions (`sessionOrigin === 'dock'`) persist untouched.
   */
  private ownedAgentId: string | null = null;
  private ownedHarness: VoiceLiveHarness | null = null;
  private ownedSocket: TerminalSocket | null = null;

  constructor() {
    // Release local ownership if the shared session was stopped or taken over externally (e.g.
    // from the bottom-left Agents dock).
    effect(() => {
      const lastId = this.voice.lastAgentId();
      const active = this.voice.active();
      const origin = this.voice.sessionOrigin();
      untracked(() => {
        if (
          this.ownedAgentId !== null &&
          (lastId !== this.ownedAgentId || (active && origin !== 'terminal'))
        ) {
          this.clearOwnership();
        }
      });
    });

    // Tear down any terminal-started session owned by this button if the terminal detaches,
    // switches agent, changes or loses a supported voice harness, or swaps terminal socket.
    effect(() => {
      const attached = this.attached();
      const agentId = this.agentId();
      const harness = this.harness();
      const socket = this.socket();
      untracked(() => {
        if (!this.ownsActiveSession()) return;
        if (
          !attached ||
          !isVoiceLiveHarness(harness) ||
          harness !== this.ownedHarness ||
          agentId !== this.ownedAgentId ||
          socket !== this.ownedSocket
        ) {
          this.stopOwnedWithoutCommand();
        }
      });
    });

    inject(DestroyRef).onDestroy(() => this.teardownOnDestroy());
  }

  protected toggle(): void {
    if (!this.visible()) return;

    if (this.thisActive()) {
      const canSendStop =
        this.thisLive() && (this.voice.sessionOrigin() === 'dock' || this.attached());
      this.clearOwnership();
      this.voice.stop({ sendStopCommand: canSendStop });
      this.focusTerminal.emit();
      return;
    }

    const agentId = this.agentId();
    const harness = this.harness();
    const socket = this.socket();
    if (!this.attached() || !agentId || !isVoiceLiveHarness(harness) || !socket) return;

    this.ownedAgentId = agentId;
    this.ownedHarness = harness;
    this.ownedSocket = socket;
    // Start synchronously from the click gesture so AudioContext unlocks immediately. If another
    // agent is active (for example from the dock), QitsAgentVoiceService cleanly stops it first.
    void this.voice.start({
      workspacesOrigin: this.origins.api('workspaces'),
      agentId,
      agentLabel: this.agentLabel(),
      harness,
      sessionOrigin: 'terminal',
      sendTerminalInput: (data) => socket.send(data),
      isTerminalInputAttached: () => this.attached() && this.socket() === socket,
    });
    this.focusTerminal.emit();
  }

  private ownsActiveSession(): boolean {
    return (
      this.ownedAgentId !== null &&
      this.voice.active() &&
      this.voice.sessionOrigin() === 'terminal' &&
      this.voice.activeAgentId() === this.ownedAgentId
    );
  }

  private clearOwnership(): void {
    this.ownedAgentId = null;
    this.ownedHarness = null;
    this.ownedSocket = null;
  }

  private stopOwnedWithoutCommand(): void {
    this.clearOwnership();
    this.voice.stop({ sendStopCommand: false });
  }

  private teardownOnDestroy(): void {
    const ownedError =
      this.ownedAgentId !== null &&
      this.voice.state() === 'error' &&
      this.voice.lastAgentId() === this.ownedAgentId;
    if (this.ownsActiveSession() || ownedError) {
      this.stopOwnedWithoutCommand();
    } else {
      this.clearOwnership();
    }
  }
}
