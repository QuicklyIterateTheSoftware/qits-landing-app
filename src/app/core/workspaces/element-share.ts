import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  computed,
  DestroyRef,
  effect,
  inject,
  Injectable,
  Injector,
  makeEnvironmentProviders,
  PLATFORM_ID,
  signal,
  type EnvironmentProviders,
} from '@angular/core';
import { Router } from '@angular/router';
import {
  QITS_DOMAIN_EVENTS,
  QITS_ELEMENT_SHARE,
  QitsAgentVoiceService,
  type QitsElementScreenshot,
  type QitsElementShareHandler,
  type QitsElementShareRequest,
  type QitsElementShareResult,
  type QitsElementShareTarget,
} from '@qits/angular';
import { firstValueFrom } from 'rxjs';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { ActiveAgents } from './active-agents';
import { adhocAsleep } from './adhoc';
import { activityLabel, agentTitle } from './agent-labels';
import { projectOfAgent } from './agent-lists';
import { AGENT_PROMPT } from './agent-prompt.operations';
import {
  agentImageHtmlUrl,
  agentImageUploadUrl,
  type AgentImageHtmlPut,
  type AgentImageHtmlStored,
} from './agent-proxy';
import { agentImagePasteRefusal } from './agent-tui';
import type { ListedAgent } from './agents.consumes';
import { ACTIVE_AGENTS } from './agents.operations';
import { promptParams } from './prompt-drafts';
import { describeRefusal, refusalOf, sentence } from './refusals';

const NON_AGENT_SEGMENTS: ReadonlySet<string> = new Set(['archive', 'workers']);

/** The `localStorage` key holding the last chosen element-screenshot target agent (qits-6092). */
export const ELEMENT_SHARE_TARGET_KEY = 'qits.elementShare.targetAgentId';

/** Window property set by Android's trusted WebView to hint the active native Voice Live agent. */
export const NATIVE_VOICE_AGENT_WINDOW_KEY = '__qitsNativeVoiceAgentId';

/** Window `CustomEvent` dispatched by Android's trusted WebView when native Voice Live changes. */
export const NATIVE_VOICE_AGENT_EVENT = 'qits:native-voice-agent';

type NativeVoiceWindow = Window & { [NATIVE_VOICE_AGENT_WINDOW_KEY]?: unknown };

function normalizeAgentId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function browserStorage(document: Document): Storage | undefined {
  try {
    return document.defaultView?.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Tracks the currently active live agent session (in-browser Voice Live from the shared root
 * {@link QitsAgentVoiceService} or Android native Voice Live hint) across the application so
 * element-screenshot sharing pre-selects that agent first (qits-6088, qits-6092, qits-6140).
 */
@Injectable({ providedIn: 'root' })
export class ActiveAgentContext {
  private readonly voice = inject(QitsAgentVoiceService);
  private readonly browserLiveId = signal<string | null>(null);
  private readonly nativeLiveId = signal<string | null>(null);

  /**
   * Agent id currently hosting an active live session (in-browser Voice Live taking precedence
   * over Android native Voice Live hint), or null.
   */
  readonly liveAgentId = computed(() => {
    const voiceLiveId = this.voice.live() ? normalizeAgentId(this.voice.activeAgentId()) : null;
    return voiceLiveId ?? this.browserLiveId() ?? this.nativeLiveId();
  });

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    const win = inject(DOCUMENT).defaultView as NativeVoiceWindow | null;
    if (!win) return;

    this.nativeLiveId.set(normalizeAgentId(win[NATIVE_VOICE_AGENT_WINDOW_KEY]));

    const onNativeVoiceAgent = (event: Event): void => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (
        typeof detail !== 'object' ||
        detail === null ||
        Array.isArray(detail) ||
        !('agentId' in detail)
      ) {
        return;
      }
      const raw = (detail as { agentId?: unknown }).agentId;
      if (raw === null) {
        this.nativeLiveId.set(null);
        return;
      }
      if (typeof raw === 'string') {
        this.nativeLiveId.set(normalizeAgentId(raw));
      }
    };

    win.addEventListener(NATIVE_VOICE_AGENT_EVENT, onNativeVoiceAgent);
    inject(DestroyRef).onDestroy(() => {
      win.removeEventListener(NATIVE_VOICE_AGENT_EVENT, onNativeVoiceAgent);
    });
  }

  setLiveAgent(agentId: string | null): void {
    this.browserLiveId.set(normalizeAgentId(agentId));
  }

  clearLiveAgent(agentId?: string | null): void {
    const expected = normalizeAgentId(agentId);
    if (!expected || this.browserLiveId() === expected) {
      this.browserLiveId.set(null);
    }
  }
}

/** Whether an active agent is currently running in a workspace container and can receive images. */
export function isShareableAgent(agent: ListedAgent): boolean {
  return Boolean(
    agent.agentId &&
    agent.workspaceRowId != null &&
    agent.runState === 'RUNNING' &&
    !adhocAsleep(agent),
  );
}

/** Concise secondary label (`harness · project · activity`) for the target agent dropdown. */
export function formatAgentShareDetail(agent: ListedAgent): string | undefined {
  const parts = [
    agent.harness?.trim(),
    projectOfAgent(agent),
    activityLabel(agent.activity, agent.waitingOn, agent.entityStatus),
  ].filter((part): part is string => Boolean(part));
  return parts.length ? parts.join(' · ') : undefined;
}

/** Extracts `:agentId` from `/agents/:agentId/...`, excluding `/agents/archive` and `/agents/workers`. */
export function agentIdFromRouteUrl(url: string): string | null {
  const path = url.split(/[?#]/, 1)[0] ?? '';
  const match = /^\/agents\/([^/]+)(?:\/|$)/.exec(path);
  if (!match) return null;
  let segment: string;
  try {
    segment = decodeURIComponent(match[1]).trim();
  } catch {
    segment = match[1].trim();
  }
  if (!segment || NON_AGENT_SEGMENTS.has(segment)) return null;
  return segment;
}

/** Extracts the `<uuidv7>.(png|jpg)` basename from a container image path. */
export function imageIdFromPath(path: string): string {
  const segments = path.trim().split('/').filter(Boolean);
  return segments.at(-1) ?? '';
}

/**
 * Formats the prompt sent to the chosen agent referencing the uploaded PNG path in its container
 * and, when capture HTML was also stored (qits-6095), the frozen HTML path and pitch CLI hint.
 */
export function formatElementSharePrompt(
  screenshot: Pick<QitsElementScreenshot, 'url' | 'tag' | 'width' | 'height' | 'scope'>,
  path: string,
  note: string,
  htmlPath?: string,
): string {
  const pathname = pathnameOf(screenshot.url);
  const trimmedHtmlPath = htmlPath?.trim();
  const imageId = imageIdFromPath(path);
  const header =
    screenshot.scope === 'page'
      ? `Whole-page screenshot from ${pathname} ` +
        `(${screenshot.width}x${screenshot.height}px): ${path}`
      : `UI element screenshot from ${pathname} ` +
        `(${screenshot.tag}, ${screenshot.width}x${screenshot.height}px): ${path}`;
  const base = trimmedHtmlPath
    ? `${header}\n` +
      `Frozen HTML snapshot: ${trimmedHtmlPath}\n` +
      `Please inspect this image. To pitch a modified revision in F7, run: ` +
      `qits agents images pitch --image ${imageId || path} --html <file> --note "..."`
    : `${header}\nPlease inspect this image.`;
  const trimmedNote = note.trim();
  return trimmedNote ? `${trimmedNote}\n\n${base}` : base;
}

function pathnameOf(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '/';
  try {
    return new URL(trimmed).pathname || '/';
  } catch {
    return trimmed;
  }
}

function toShareTarget(agent: ListedAgent): QitsElementShareTarget {
  const detail = formatAgentShareDetail(agent);
  return detail
    ? { id: agent.agentId!, label: agentTitle(agent), detail }
    : { id: agent.agentId!, label: agentTitle(agent) };
}

async function readActiveAgents(injector: Injector): Promise<readonly ListedAgent[]> {
  const activeAgents = injector.get(QITS_DOMAIN_EVENTS, null) ? injector.get(ActiveAgents) : null;
  if (!activeAgents) {
    const { data, error } = await ACTIVE_AGENTS.fetch({ query: { state: 'ACTIVE' } });
    if (error !== undefined) throw new Error('Could not load active agents.');
    return data?.agents ?? [];
  }
  if (activeAgents.resource.hasValue()) {
    return activeAgents.agents();
  }
  if (activeAgents.resource.status() === 'error') {
    activeAgents.resource.reload();
  }
  return new Promise<readonly ListedAgent[]>((resolve, reject) => {
    let settled = false;
    const finish = (agents: readonly ListedAgent[]) => {
      if (settled) return;
      settled = true;
      ref.destroy();
      resolve(agents);
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      ref.destroy();
      reject(error);
    };
    const ref = effect(
      () => {
        if (activeAgents.resource.hasValue()) {
          finish(activeAgents.agents());
          return;
        }
        if (activeAgents.resource.status() === 'error') {
          fail(new Error('Could not load active agents.'));
          return;
        }
        if (!activeAgents.resource.isLoading() && activeAgents.resource.status() !== 'idle') {
          finish([]);
        }
      },
      { injector },
    );
    injector.get(DestroyRef).onDestroy(() => finish([]));
  });
}

function createElementShareHandler(): QitsElementShareHandler {
  const browser = isPlatformBrowser(inject(PLATFORM_ID));
  const document = inject(DOCUMENT);
  const injector = inject(Injector);
  const http = inject(HttpClient);
  const origins = inject(PlatformOrigins);
  const activeAgentContext = inject(ActiveAgentContext);
  const router = inject(Router, { optional: true });
  const targetLabels = new Map<string, string>();
  const fallbackPersistedId = signal<string | null>(null);
  let usingFallback = false;

  const labelFor = (targetId: string): string => targetLabels.get(targetId) ?? targetId;

  const readPersistedTargetId = (): string | null => {
    if (!browser) return null;
    if (usingFallback) return fallbackPersistedId();
    try {
      const store = browserStorage(document);
      if (!store) return fallbackPersistedId();
      const raw = store.getItem(ELEMENT_SHARE_TARGET_KEY);
      if (raw === null) return null;
      const trimmed = raw.trim();
      if (!trimmed) {
        try {
          store.removeItem(ELEMENT_SHARE_TARGET_KEY);
        } catch {
          // Ignore cleanup errors for blank stored values.
        }
        return null;
      }
      return trimmed;
    } catch {
      return fallbackPersistedId();
    }
  };

  const writePersistedTargetId = (targetId: string | null): void => {
    if (!browser) return;
    const normalized = normalizeAgentId(targetId);
    fallbackPersistedId.set(normalized);
    try {
      const store = browserStorage(document);
      if (!store) {
        usingFallback = true;
        return;
      }
      if (normalized) {
        store.setItem(ELEMENT_SHARE_TARGET_KEY, normalized);
      } else {
        store.removeItem(ELEMENT_SHARE_TARGET_KEY);
      }
      usingFallback = false;
    } catch {
      usingFallback = true;
    }
  };

  return {
    async listTargets(): Promise<readonly QitsElementShareTarget[]> {
      if (!browser) return [];
      const agents = await readActiveAgents(injector);
      const targets = agents.filter(isShareableAgent).map(toShareTarget);
      targetLabels.clear();
      for (const target of targets) targetLabels.set(target.id, target.label);
      return targets;
    },

    persistedTargetId(): string | null {
      return readPersistedTargetId();
    },

    setPersistedTargetId(targetId: string | null): void {
      writePersistedTargetId(targetId);
    },

    preferredTargetId(targets?: readonly QitsElementShareTarget[]): string | null {
      const activeIds = targets ? new Set(targets.map((target) => target.id)) : null;

      let saved = readPersistedTargetId();
      if (saved && activeIds && !activeIds.has(saved)) {
        writePersistedTargetId(null);
        saved = null;
      }

      const live = activeAgentContext.liveAgentId();
      if (live && (!activeIds || activeIds.has(live))) {
        return live;
      }

      if (saved) {
        return saved;
      }

      const routeAgent = router ? agentIdFromRouteUrl(router.url) : null;
      if (routeAgent && (!activeIds || activeIds.has(routeAgent))) {
        return routeAgent;
      }

      return null;
    },

    async send(request: QitsElementShareRequest): Promise<QitsElementShareResult> {
      const { targetId, screenshot, note } = request;
      let uploadedPath: string;
      try {
        const answer = await firstValueFrom(
          http.post<{ path?: string }>(
            agentImageUploadUrl(origins.api('workspaces'), targetId),
            screenshot.blob,
            { headers: { 'Content-Type': screenshot.mimeType } },
          ),
        );
        uploadedPath = typeof answer?.path === 'string' ? answer.path.trim() : '';
      } catch (error) {
        throw new Error(agentImagePasteRefusal(error));
      }
      if (!uploadedPath) {
        throw new Error('Could not paste image: the service returned no path.');
      }

      const imageId = imageIdFromPath(uploadedPath);
      let uploadedHtmlPath: string | undefined;
      if (screenshot.html?.trim() && imageId) {
        const htmlBody: AgentImageHtmlPut = {
          html: screenshot.html,
          ...(screenshot.width > 0 ? { width: Math.round(screenshot.width) } : {}),
          ...(screenshot.height > 0 ? { height: Math.round(screenshot.height) } : {}),
          ...(screenshot.backdropColor?.trim()
            ? { backdropColor: screenshot.backdropColor.trim() }
            : {}),
          ...(screenshot.colorScheme ? { colorScheme: screenshot.colorScheme } : {}),
        };
        try {
          const stored = await firstValueFrom(
            http.put<AgentImageHtmlStored>(
              agentImageHtmlUrl(origins.api('workspaces'), targetId, imageId),
              htmlBody,
            ),
          );
          const candidate = typeof stored?.htmlPath === 'string' ? stored.htmlPath.trim() : '';
          if (candidate) uploadedHtmlPath = candidate;
        } catch {
          // Best-effort enrichment (qits-6095): older workspace daemons return 404/405 for `/html`
          // and oversized/rejected captures should still deliver the uploaded PNG cleanly.
        }
      }

      const text = formatElementSharePrompt(screenshot, uploadedPath, note, uploadedHtmlPath);
      const { data, error, response } = await AGENT_PROMPT.fetch(promptParams(targetId, text));
      if (error !== undefined || !data) {
        const refusal = refusalOf(error, response);
        throw new Error(`Could not send prompt to agent: ${sentence(describeRefusal(refusal))}`);
      }

      const agentLabel = labelFor(targetId);
      return {
        summary: `Sent screenshot to ${agentLabel}`,
        agentId: targetId,
        ...(imageId ? { imageId } : {}),
        agentLabel,
      };
    },
  };
}

/**
 * Provides `@qits/angular`'s opt-in `QITS_ELEMENT_SHARE` handler so `<qits-capture-button>` shows
 * the element-only screenshot button and delivers confirmed screenshots into active running agent
 * sessions without leaving the current page (qits-6088).
 */
export function provideElementShare(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: QITS_ELEMENT_SHARE, useFactory: createElementShareHandler },
  ]);
}
