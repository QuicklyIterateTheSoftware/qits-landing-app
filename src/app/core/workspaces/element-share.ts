import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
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
import { agentImageUploadUrl } from './agent-proxy';
import { agentImagePasteRefusal } from './agent-tui';
import type { ListedAgent } from './agents.consumes';
import { ACTIVE_AGENTS } from './agents.operations';
import { promptParams } from './prompt-drafts';
import { describeRefusal, refusalOf, sentence } from './refusals';

const NON_AGENT_SEGMENTS: ReadonlySet<string> = new Set(['archive', 'workers']);

/**
 * Tracks the currently active live agent session (e.g. Voice Live) across the application so
 * element-screenshot sharing pre-selects that agent first (qits-6088).
 */
@Injectable({ providedIn: 'root' })
export class ActiveAgentContext {
  private readonly liveId = signal<string | null>(null);

  /** Agent id currently hosting an active live session (such as Voice Live), or null. */
  readonly liveAgentId = this.liveId.asReadonly();

  setLiveAgent(agentId: string | null): void {
    const trimmed = agentId?.trim() ?? '';
    this.liveId.set(trimmed || null);
  }

  clearLiveAgent(agentId?: string | null): void {
    const expected = agentId?.trim();
    if (!expected || this.liveId() === expected) {
      this.liveId.set(null);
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

/** Formats the prompt sent to the chosen agent referencing the uploaded PNG path in its container. */
export function formatElementSharePrompt(
  screenshot: Pick<QitsElementScreenshot, 'url' | 'tag' | 'width' | 'height'>,
  path: string,
  note: string,
): string {
  const pathname = pathnameOf(screenshot.url);
  const base =
    `UI element screenshot from ${pathname} ` +
    `(${screenshot.tag}, ${screenshot.width}x${screenshot.height}px): ${path}\n` +
    'Please inspect this image.';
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
  return new Promise<readonly ListedAgent[]>((resolve) => {
    let settled = false;
    const finish = (agents: readonly ListedAgent[]) => {
      if (settled) return;
      settled = true;
      ref.destroy();
      resolve(agents);
    };
    const ref = effect(
      () => {
        if (activeAgents.resource.hasValue()) {
          finish(activeAgents.agents());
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
  const injector = inject(Injector);
  const http = inject(HttpClient);
  const origins = inject(PlatformOrigins);
  const activeAgentContext = inject(ActiveAgentContext);
  const router = inject(Router, { optional: true });
  const targetLabels = new Map<string, string>();

  const labelFor = (targetId: string): string => targetLabels.get(targetId) ?? targetId;

  return {
    async listTargets(): Promise<readonly QitsElementShareTarget[]> {
      if (!browser) return [];
      const agents = await readActiveAgents(injector);
      const targets = agents.filter(isShareableAgent).map(toShareTarget);
      targetLabels.clear();
      for (const target of targets) targetLabels.set(target.id, target.label);
      return targets;
    },

    preferredTargetId(): string | null {
      const live = activeAgentContext.liveAgentId();
      if (live) return live;
      return router ? agentIdFromRouteUrl(router.url) : null;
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

      const text = formatElementSharePrompt(screenshot, uploadedPath, note);
      const { data, error, response } = await AGENT_PROMPT.fetch(promptParams(targetId, text));
      if (error !== undefined || !data) {
        const refusal = refusalOf(error, response);
        throw new Error(`Could not send prompt to agent: ${sentence(describeRefusal(refusal))}`);
      }

      return { summary: `Sent screenshot to ${labelFor(targetId)}` };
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
