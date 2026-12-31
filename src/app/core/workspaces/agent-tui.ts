import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  assertInInjectionContext,
  computed,
  DestroyRef,
  effect,
  inject,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { QITS_SIGN_IN, QitsTokens } from '@qits/angular';
import { bracketedPaste } from '$core/named-agents/named-agents';
import { HOST_LABELS, PlatformOrigins } from '$core/platform/platform-origins';
import { agentImageUploadUrl } from './agent-proxy';
import { sentence } from './refusals';
import type { TerminalSocket } from './terminal-socket';

/**
 * Shared client-side wiring for agent web terminals running `qits agents open --web` (qits-6045):
 *
 * - Token refresh forwarding: pushes `{"type":"token","token":"..."}` whenever `QitsTokens.renewals()`
 *   advances, keeping multi-hour TUI sessions authenticated without reconnecting.
 * - Private `OSC 5113` handling: validates `open;<url>` against the platform's own `https:` domain
 *   before calling `window.open(url, '_blank', 'noopener,noreferrer')`, tracks `agent;<agentId>`
 *   across `F3`/`F4` switches, and opens the `F7` image preview dialog on `images;<agentId>`
 *   (qits-6094).
 * - Clipboard image paste: converts non-PNG/JPEG blobs to PNG, uploads via
 *   `POST /workspaces/agent/{activeAgentId}/images`, and sends the returned path as a bracketed paste
 *   (`\x1b[200~<path>\x1b[201~`) to the TUI socket.
 */

export interface AgentTui {
  /** Active agent id from `OSC 5113;agent;<id>`, falling back to the initial agent id. */
  readonly activeAgentId: Signal<string | null>;
  /** Agent id whose submitted-image preview dialog is open; null when closed. */
  readonly imagePreviewAgentId: Signal<string | null>;
  /** Error from the most recent failed clipboard image paste; null when none. */
  readonly pasteError: Signal<string | null>;
  /** True while one or more pasted images are uploading. */
  readonly pasting: Signal<boolean>;
  /** Handles `OSC 5113;open;<url>`; returns whether a validated platform URL was opened. */
  openLink(url: string): boolean;
  /** Handles `OSC 5113;agent;<agentId>`. */
  setActiveAgent(agentId: string): void;
  /** Opens the submitted-image preview dialog for `agentId`, falling back to `activeAgentId`. */
  openImagePreview(agentId?: string): void;
  /** Closes the submitted-image preview dialog. */
  closeImagePreview(): void;
  /** Uploads pasted images to the active agent and pastes their container paths into the TUI. */
  pasteImages(files: readonly File[]): Promise<void>;
}

/**
 * The platform's domain (`qits.<domain>`, with at least two labels), derived from the configured
 * `PlatformOrigins` (stripping the application host label) or, failing that, an `https:` page
 * hostname. Single-label hostnames are never treated as a platform domain.
 */
export function platformDomainOf(origins: PlatformOrigins, document: Document): string | null {
  for (const app of ['workspaces', 'projects'] as const) {
    const origin = origins.api(app) || origins.page(app);
    if (!origin) continue;
    try {
      const { protocol, hostname } = new URL(origin);
      if (protocol !== 'https:') continue;
      const lower = hostname.toLowerCase();
      const prefix = `${HOST_LABELS[app]}.`;
      if (lower.startsWith(prefix)) {
        const domain = lower.slice(prefix.length);
        if (domain.includes('.')) return domain;
      }
    } catch {
      // Ignore malformed origin strings.
    }
  }
  const location = document.location;
  if (location?.protocol === 'https:' && location.hostname.includes('.')) {
    return location.hostname.toLowerCase();
  }
  return null;
}

/**
 * Whether `raw` is an `https:` URL on the platform's own domain/origin (rejecting `http:`,
 * `javascript:`, `data:`, credentials, and external hosts).
 */
export function isPlatformUrl(
  raw: string,
  platformDomain: string | null,
  pageOrigin?: string | null,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname.endsWith('.')) return false;

  const domain =
    platformDomain
      ?.trim()
      .toLowerCase()
      .replace(/^\.+|\.+$/g, '') ?? '';
  if (domain && domain.includes('.') && (hostname === domain || hostname.endsWith(`.${domain}`))) {
    return true;
  }
  if (pageOrigin) {
    try {
      const page = new URL(pageOrigin);
      if (page.protocol === 'https:') {
        const pageHost = page.hostname.toLowerCase();
        if (pageHost && (hostname === pageHost || hostname.endsWith(`.${pageHost}`))) {
          return true;
        }
      }
    } catch {
      // Ignore invalid page origins.
    }
  }
  return false;
}

/** Converts a non-PNG/JPEG image blob to PNG via canvas; PNG and JPEG pass through unchanged. */
export async function normalizePastedImage(
  file: Blob,
): Promise<{ readonly blob: Blob; readonly contentType: 'image/png' | 'image/jpeg' }> {
  if (file.type === 'image/png') return { blob: file, contentType: 'image/png' };
  if (file.type === 'image/jpeg') return { blob: file, contentType: 'image/jpeg' };
  const blob = await convertBlobToPng(file);
  return { blob, contentType: 'image/png' };
}

async function convertBlobToPng(file: Blob): Promise<Blob> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    throw new Error('Only PNG and JPEG images can be pasted.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not convert the image to PNG.');
    context.drawImage(bitmap, 0, 0);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('Could not convert the image to PNG.');
    return png;
  } finally {
    bitmap.close();
  }
}

/** One-line status message for a failed agent clipboard image upload. */
export function agentImagePasteRefusal(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const body =
      error.error !== null && typeof error.error === 'object'
        ? (error.error as Record<string, unknown>)
        : {};
    const message = typeof body['message'] === 'string' ? body['message'].trim() : '';
    if (error.status === 404 && message.includes('No such ')) {
      return 'Could not paste image: the agent’s workspace does not accept images yet.';
    }
    if (message) return `Could not paste image: ${sentence(message)}`;
    if (error.status) return `Could not paste image (${error.status}).`;
    return 'Could not paste image: the service is unreachable.';
  }
  if (error instanceof Error && error.message.trim()) {
    return `Could not paste image: ${sentence(error.message.trim())}`;
  }
  return 'Could not paste image.';
}

/**
 * Watches `QitsTokens.renewals()` and forwards refreshed bearer tokens to the active TUI
 * `TerminalSocket` via `{"type":"token","token":"..."}` whenever the socket is open (or once it
 * opens after a renewal). No-op outside a browser or without bearer sign-in.
 */
export function forwardTokenRenewals(socket: () => TerminalSocket | null): void {
  assertInInjectionContext(forwardTokenRenewals);
  if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
  const tokens = inject(QITS_SIGN_IN, { optional: true })
    ? inject(QitsTokens, { optional: true })
    : null;
  if (!tokens) return;

  let seenRenewal = untracked(() => tokens.renewals());
  let forwardedRenewal = seenRenewal;
  let generation = 0;

  effect((onCleanup) => {
    const count = tokens.renewals();
    const currentSocket = socket();
    const status = currentSocket?.status();
    if (count > seenRenewal) seenRenewal = count;
    if (!currentSocket || status !== 'open' || forwardedRenewal >= seenRenewal) return;

    const targetRenewal = seenRenewal;
    const current = ++generation;
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });
    void tokens.accessToken().then(
      (token) => {
        if (
          !cancelled &&
          current === generation &&
          token &&
          untracked(socket) === currentSocket &&
          untracked(() => currentSocket.status()) === 'open'
        ) {
          currentSocket.sendToken(token);
          forwardedRenewal = targetRenewal;
        }
      },
      () => undefined,
    );
  });
}

/**
 * Wires token refresh forwarding, `OSC 5113` link/agent handling, and clipboard image paste for an
 * agent web terminal component. Must be called in an injection context (constructor).
 */
export function useAgentTui(options: {
  readonly socket: () => TerminalSocket | null;
  readonly initialAgentId: () => string | null;
}): AgentTui {
  assertInInjectionContext(useAgentTui);
  const document = inject(DOCUMENT);
  const origins = inject(PlatformOrigins);
  const http = inject(HttpClient);
  const destroyRef = inject(DestroyRef);

  forwardTokenRenewals(options.socket);

  const reportedAgentId = signal<string | null>(null);
  const imagePreviewAgentId = signal<string | null>(null);
  const pasteError = signal<string | null>(null);
  const uploads = signal(0);

  // Reset per-session state whenever a new socket attaches (or detaches).
  effect(() => {
    void options.socket();
    untracked(() => {
      reportedAgentId.set(null);
      imagePreviewAgentId.set(null);
      pasteError.set(null);
    });
  });

  const activeAgentId = computed(() => reportedAgentId() || options.initialAgentId());
  const pasting = computed(() => uploads() > 0);

  const openLink = (url: string): boolean => {
    const domain = platformDomainOf(origins, document);
    if (!isPlatformUrl(url, domain, document.location?.origin)) return false;
    document.defaultView?.open(url, '_blank', 'noopener,noreferrer');
    return true;
  };

  const setActiveAgent = (agentId: string): void => {
    const trimmed = agentId.trim();
    if (trimmed) reportedAgentId.set(trimmed);
  };

  const openImagePreview = (agentId?: string): void => {
    const target = (agentId ?? '').trim() || untracked(activeAgentId);
    if (target) imagePreviewAgentId.set(target);
  };

  const closeImagePreview = (): void => {
    imagePreviewAgentId.set(null);
  };

  const pasteImages = async (files: readonly File[]): Promise<void> => {
    if (!files.length) return;
    const socket = untracked(options.socket);
    const agentId = untracked(activeAgentId);
    if (!socket || !agentId || untracked(() => socket.status()) !== 'open') return;

    pasteError.set(null);
    uploads.update((n) => n + files.length);
    try {
      for (const file of files) {
        try {
          const { blob, contentType } = await normalizePastedImage(file);
          const answer = await firstValueFrom(
            http.post<{ path?: string }>(
              agentImageUploadUrl(origins.api('workspaces'), agentId),
              blob,
              { headers: { 'Content-Type': contentType } },
            ),
          );
          if (destroyRef.destroyed || untracked(options.socket) !== socket) return;
          const path = typeof answer?.path === 'string' ? answer.path.trim() : '';
          if (!path) {
            pasteError.set('Could not paste image: the service returned no path.');
            continue;
          }
          socket.send(bracketedPaste(path));
        } catch (error) {
          if (!destroyRef.destroyed && untracked(options.socket) === socket) {
            pasteError.set(agentImagePasteRefusal(error));
          }
        } finally {
          if (!destroyRef.destroyed) {
            uploads.update((n) => Math.max(0, n - 1));
          }
        }
      }
    } catch {
      // Errors for individual files are handled inside the loop.
    }
  };

  return {
    activeAgentId,
    imagePreviewAgentId: imagePreviewAgentId.asReadonly(),
    pasteError: pasteError.asReadonly(),
    pasting,
    openLink,
    setActiveAgent,
    openImagePreview,
    closeImagePreview,
    pasteImages,
  };
}
