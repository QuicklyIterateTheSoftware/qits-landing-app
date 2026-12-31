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
import { PlatformOrigins } from '$core/platform/platform-origins';
import { AGENT_AUDIO_ENGINE_FACTORY } from '$core/workspaces/agent-audio-engine';
import {
  AgentVoiceBridge,
  isVoiceLiveHarness,
  type VoiceLiveHarness,
} from '$core/workspaces/agent-voice-bridge';
import { AUDIO_WEB_SOCKET } from '$core/workspaces/audio-socket';
import { ActiveAgentContext } from '$core/workspaces/element-share';
import type { TerminalSocket } from '$core/workspaces/terminal-socket';

/**
 * Shared **Voice Live** toggle button for Antigravity (`AGY`) and Claude (`CLAUDE`) agent web
 * terminals (qits-6046, qits-6089): bridges browser microphone capture and speaker playback to
 * `WS /workspaces/agent/{agentId}/audio` and sends `/voice live\r` / `/voice stop\r` (for `AGY`)
 * or `/voice call\r` / `/voice hangup\r` (for `CLAUDE`) over the attached terminal socket.
 *
 * - Renders **only** when `harness` is `'AGY'` or `'CLAUDE'` and an `agentId` is active; renders
 *   nothing for unknown harnesses or non-agent terminals.
 * - Disabled while `attached` is false (`link() !== 'open'`).
 * - Automatically tears down the voice session (closing the audio WS, stopping mic tracks, and
 *   closing `AudioContext`) on terminal detach, active-agent switch (`OSC 5113;agent;<id>`),
 *   harness change, socket replacement, or component destruction.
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
        [class.border-line]="!bridge.live()"
        [class.bg-surface]="!bridge.live()"
        [class.text-fg]="!bridge.live()"
        [class.hover:bg-surface-subtle]="!bridge.live()"
        [class.border-danger-line]="bridge.live()"
        [class.bg-danger-soft]="bridge.live()"
        [class.text-danger-strong]="bridge.live()"
        [class.hover:bg-surface-muted]="bridge.live()"
        [attr.aria-pressed]="bridge.live()"
        [attr.aria-busy]="busy() ? 'true' : null"
        [disabled]="disabled()"
        (click)="toggle()"
      >
        @if (bridge.live()) {
          <span class="voice-live-dot h-2 w-2 rounded-full bg-danger" aria-hidden="true"></span>
        }
        <span>{{ label() }}</span>
      </button>
      @if (bridge.error(); as failure) {
        <span class="voice-error text-xs text-danger" role="alert">{{ failure }}</span>
      }
      @if (bridge.hint(); as hint) {
        <span class="voice-hint text-xs text-fg-muted" role="status">{{ hint }}</span>
      }
    }
  `,
})
export class VoiceLiveButton {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly origins = inject(PlatformOrigins);
  private readonly activeAgentContext = inject(ActiveAgentContext);

  /** Active agent id (from `useAgentTui().activeAgentId()`). */
  readonly agentId = input<string | null>(null);
  /** Resolved harness of the active agent (`'AGY'` or `'CLAUDE'` enables the button; all others hide it). */
  readonly harness = input<string | null>(null);
  /** Attached terminal socket used to send harness voice start/stop commands. */
  readonly socket = input<TerminalSocket | null>(null);
  /** Whether the terminal socket is currently attached (`link() === 'open'`). */
  readonly attached = input(false);
  /** Emitted after clicking the button so the host returns focus to xterm's textarea. */
  readonly focusTerminal = output<void>();

  protected readonly bridge = new AgentVoiceBridge(
    inject(AUDIO_WEB_SOCKET),
    inject(AGENT_AUDIO_ENGINE_FACTORY),
  );

  protected readonly visible = computed(
    () => this.browser && isVoiceLiveHarness(this.harness()) && Boolean(this.agentId()),
  );

  protected readonly busy = computed(
    () => this.bridge.state() === 'requesting-mic' || this.bridge.state() === 'connecting',
  );

  protected readonly disabled = computed(() => !this.attached() && !this.bridge.active());

  protected readonly label = computed(() => {
    switch (this.bridge.state()) {
      case 'requesting-mic':
        return 'Starting mic…';
      case 'connecting':
        return 'Connecting…';
      case 'live':
        return 'Stop Voice';
      case 'idle':
      case 'error':
        return 'Voice Live';
    }
  });

  private startedAgentId: string | null = null;
  private startedHarness: VoiceLiveHarness | null = null;
  private startedSocket: TerminalSocket | null = null;
  private liveContextAgentId: string | null = null;

  constructor() {
    // Keep ActiveAgentContext aligned with whether this Voice Live session is currently live.
    effect(() => {
      const live = this.bridge.live();
      const id = live ? this.startedAgentId : null;
      untracked(() => this.syncLiveContext(id));
    });

    // Tear down any active voice session if the terminal detaches, switches agent, changes or loses
    // a supported voice harness, or swaps terminal socket.
    effect(() => {
      const attached = this.attached();
      const agentId = this.agentId();
      const harness = this.harness();
      const socket = this.socket();
      const active = untracked(() => this.bridge.active());
      if (!active) return;
      if (
        !attached ||
        !isVoiceLiveHarness(harness) ||
        harness !== this.startedHarness ||
        agentId !== this.startedAgentId ||
        socket !== this.startedSocket
      ) {
        untracked(() => this.stopWithoutCommand());
      }
    });

    inject(DestroyRef).onDestroy(() => this.stopWithoutCommand());
  }

  protected toggle(): void {
    if (!this.visible()) return;

    if (this.bridge.active()) {
      const canSendStop = this.attached() && this.bridge.live();
      this.startedAgentId = null;
      this.startedHarness = null;
      this.startedSocket = null;
      this.syncLiveContext(null);
      this.bridge.stop({ sendStopCommand: canSendStop });
      this.focusTerminal.emit();
      return;
    }

    const agentId = this.agentId();
    const harness = this.harness();
    const socket = this.socket();
    if (!this.attached() || !agentId || !isVoiceLiveHarness(harness) || !socket) return;

    this.startedAgentId = agentId;
    this.startedHarness = harness;
    this.startedSocket = socket;
    // Start synchronously from the click gesture so AudioContext unlocks immediately.
    void this.bridge.start({
      workspacesOrigin: this.origins.api('workspaces'),
      agentId,
      harness,
      sendTerminalInput: (data) => socket.send(data),
    });
    this.focusTerminal.emit();
  }

  private stopWithoutCommand(): void {
    this.startedAgentId = null;
    this.startedHarness = null;
    this.startedSocket = null;
    this.syncLiveContext(null);
    if (this.bridge.active() || this.bridge.state() !== 'idle') {
      this.bridge.stop({ sendStopCommand: false });
    }
  }

  private syncLiveContext(agentId: string | null): void {
    if (agentId) {
      if (this.liveContextAgentId && this.liveContextAgentId !== agentId) {
        this.activeAgentContext.clearLiveAgent(this.liveContextAgentId);
      }
      this.liveContextAgentId = agentId;
      this.activeAgentContext.setLiveAgent(agentId);
    } else if (this.liveContextAgentId) {
      this.activeAgentContext.clearLiveAgent(this.liveContextAgentId);
      this.liveContextAgentId = null;
    }
  }
}
