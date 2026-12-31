import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  QITS_ELEMENT_SHARE,
  type QitsElementShareHandler,
  type QitsElementShareTarget,
} from '@qits/angular';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';
import {
  ActiveAgentContext,
  ELEMENT_SHARE_TARGET_KEY,
  NATIVE_VOICE_AGENT_EVENT,
  NATIVE_VOICE_AGENT_WINDOW_KEY,
  provideElementShare,
} from './element-share';

const TARGETS: readonly QitsElementShareTarget[] = [
  { id: 'agent-1', label: 'Agent 1' },
  { id: 'agent-desk', label: 'Desktop agent' },
  { id: 'native-voice-1', label: 'Native Voice 1' },
  { id: 'native-voice-2', label: 'Native Voice 2' },
  { id: 'browser-voice', label: 'Browser Voice' },
];

type NativeVoiceWindow = Window & { [NATIVE_VOICE_AGENT_WINDOW_KEY]?: unknown };

/**
 * Real-browser (Chromium) verification for semi-persistent element-share target routing (qits-6092):
 * zero HTTP requests and zero screenshots — exercises real `window.localStorage` across handler
 * recreation and real `qits:native-voice-agent` `CustomEvent` priority.
 */
describe('element-share browser persistence & native voice hint (qits-6092)', () => {
  function configureHandler(): QitsElementShareHandler {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideRouter([]),
        provideTestPlatformOrigins({ workspaces: 'https://workspaces.qits.example' }),
        provideElementShare(),
      ],
    });
    return TestBed.inject(QITS_ELEMENT_SHARE) as QitsElementShareHandler;
  }

  function clearBrowserState(): void {
    window.localStorage.removeItem(ELEMENT_SHARE_TARGET_KEY);
    delete (window as NativeVoiceWindow)[NATIVE_VOICE_AGENT_WINDOW_KEY];
  }

  beforeEach(() => {
    clearBrowserState();
  });

  afterEach(() => {
    clearBrowserState();
    TestBed.resetTestingModule();
  });

  it('persists target agent in real browser localStorage across handler recreation, clears, and prunes stale IDs', () => {
    const first = configureHandler();
    expect(first.persistedTargetId?.()).toBeNull();

    first.setPersistedTargetId?.('agent-desk');
    expect(window.localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBe('agent-desk');
    expect(first.preferredTargetId?.(TARGETS)).toBe('agent-desk');

    // Recreate TestBed + handler to simulate a full browser reload.
    TestBed.resetTestingModule();
    const reloaded = configureHandler();
    expect(reloaded.persistedTargetId?.()).toBe('agent-desk');
    expect(reloaded.preferredTargetId?.(TARGETS)).toBe('agent-desk');

    // Stale persisted target (absent from active targets) is pruned from real localStorage.
    expect(reloaded.preferredTargetId?.([{ id: 'agent-1', label: 'Agent 1' }])).toBeNull();
    expect(reloaded.persistedTargetId?.()).toBeNull();
    expect(window.localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBeNull();

    // Explicit clear removes the key from real localStorage.
    reloaded.setPersistedTargetId?.('agent-1');
    expect(window.localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBe('agent-1');
    reloaded.setPersistedTargetId?.(null);
    expect(window.localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBeNull();
    expect(reloaded.persistedTargetId?.()).toBeNull();
  });

  it('prioritizes initial window.__qitsNativeVoiceAgentId and live qits:native-voice-agent CustomEvents in Chromium', () => {
    (window as NativeVoiceWindow)[NATIVE_VOICE_AGENT_WINDOW_KEY] = 'native-voice-1';
    const handler = configureHandler();
    const ctx = TestBed.inject(ActiveAgentContext);

    handler.setPersistedTargetId?.('agent-desk');
    expect(ctx.liveAgentId()).toBe('native-voice-1');
    expect(handler.preferredTargetId?.(TARGETS)).toBe('native-voice-1');

    // Live CustomEvent updates the native hint without touching persisted target.
    window.dispatchEvent(
      new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: 'native-voice-2' } }),
    );
    expect(ctx.liveAgentId()).toBe('native-voice-2');
    expect(handler.preferredTargetId?.(TARGETS)).toBe('native-voice-2');
    expect(handler.persistedTargetId?.()).toBe('agent-desk');

    // In-browser Voice Live beats native hint; clearing in-browser restores native hint.
    ctx.setLiveAgent('browser-voice');
    expect(handler.preferredTargetId?.(TARGETS)).toBe('browser-voice');
    ctx.clearLiveAgent('browser-voice');
    expect(handler.preferredTargetId?.(TARGETS)).toBe('native-voice-2');

    // Malformed payload is ignored.
    window.dispatchEvent(new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: 99 } }));
    expect(ctx.liveAgentId()).toBe('native-voice-2');

    // Clearing native hint falls back to the persisted target.
    window.dispatchEvent(new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: null } }));
    expect(ctx.liveAgentId()).toBeNull();
    expect(handler.preferredTargetId?.(TARGETS)).toBe('agent-desk');

    // Destroying the injector removes the window event listener.
    TestBed.resetTestingModule();
    window.dispatchEvent(
      new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: 'native-voice-1' } }),
    );
    expect(ctx.liveAgentId()).toBeNull();
  });
});
