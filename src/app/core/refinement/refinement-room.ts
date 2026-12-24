/**
 * Pure helpers of the refinement room (qits-3086): its tabs, the session's state in words, the
 * sockets of the session on the desk's container proxy, and the prompt draft's content.
 */

import { agentSocketUrl } from '$core/workspaces/agent-proxy';

/** One tab of the room, carried in `?tab=`. */
export interface RoomTab {
  readonly slug: RoomTabSlug;
  readonly label: string;
}

/** The room's tabs, in order; the first is the default (no `?tab=`). */
export const ROOM_TABS = [
  { slug: 'item', label: 'Item' },
  { slug: 'session', label: 'Session' },
  { slug: 'chat', label: 'Chat' },
  { slug: 'dossier', label: 'Dossier' },
  { slug: 'sketch', label: 'Sketch' },
  { slug: 'designs', label: 'Designs' },
] as const;

export type RoomTabSlug = (typeof ROOM_TABS)[number]['slug'];

/** The tab `?tab=` names; an unknown or missing slug is the first tab. */
export function roomTab(slug: string | null | undefined): RoomTabSlug {
  return ROOM_TABS.find((tab) => tab.slug === slug)?.slug ?? 'item';
}

/** Statuses in which a session is on its way or there: entering the room asks for nothing then. */
const UNDER_WAY: ReadonlySet<string> = new Set(['RUNNING', 'STARTING', 'PROVISIONING']);

/**
 * Whether entering the room asks for its session (`ENSURE_REFINEMENT`), as the old room did: only
 * when the session is not running and not on its way.
 */
export function wantsSession(room: { readonly runtimeStatus?: string | null }): boolean {
  return !UNDER_WAY.has(room.runtimeStatus ?? '');
}

/** The command the session runs as, while it runs; null otherwise. */
export function liveCommand(room: {
  readonly runtimeStatus?: string | null;
  readonly commandId?: string | null;
}): string | null {
  return room.runtimeStatus === 'RUNNING' && room.commandId ? room.commandId : null;
}

/** A chip's tone (`ui-chip`'s `ChipTone`). */
export type SessionTone = 'ok' | 'waiting' | 'failed' | 'neutral';

/** The session's state as a chip: the room's `runtimeStatus`. */
export function sessionChip(status: string | null | undefined): {
  readonly label: string;
  readonly tone: SessionTone;
} {
  switch (status) {
    case 'RUNNING':
      return { label: 'Running', tone: 'ok' };
    case 'STARTING':
    case 'PROVISIONING':
      return { label: 'Starting', tone: 'waiting' };
    case 'FAILED':
      return { label: 'Failed', tone: 'failed' };
    case 'STOPPED':
      return { label: 'Stopped', tone: 'neutral' };
    default:
      return { label: 'Not started', tone: 'neutral' };
  }
}

/** What the agent in the session is doing, in words; null for nothing known. */
export function activityLabel(activity: string | null | undefined): string | null {
  switch (activity) {
    case 'BUSY':
      return 'The agent is working';
    case 'WAITING':
      return 'The agent waits for you';
    case 'IDLE':
      return 'The agent is idle';
    case 'ENDED':
      return 'The agent has ended';
    default:
      return null;
  }
}

/**
 * The desk's word for the room's session (`deskStatus`, such as QUEUED), and its detail when it
 * gives one: "Desk: queued — <detail>".
 */
export function deskLine(
  status: string | null | undefined,
  detail: string | null | undefined,
): string | null {
  if (!status) return null;
  const word = status.toLowerCase().replace(/_/g, ' ');
  return detail?.trim() ? `Desk: ${word} — ${detail.trim()}` : `Desk: ${word}`;
}

/**
 * A socket of the session on the desk's container proxy: `deskBase` (`/projects/container/<project
 * id>/`, as the room names it) on qits-projects' origin, then `chat` or `terminal` and
 * `commands/<command id>`; `ws:` for an `http:` origin. The bearer rides as a subprotocol
 * (`WEB_SOCKET`).
 */
export function roomSocketUrl(
  origin: string,
  deskBase: string,
  kind: 'chat' | 'terminal',
  commandId: string,
): string {
  const base = origin.replace(/\/+$/, '').replace(/^http(s?):/, 'ws$1:');
  const path = `/${deskBase.replace(/^\/+/, '').replace(/\/+$/, '')}`;
  return `${base}${path}/${kind}/commands/${encodeURIComponent(commandId)}`;
}

/** Where a room's running session answers: its socket's address, and what tells two apart. */
export interface RoomSocket {
  readonly url: string;
  readonly key: string;
}

/**
 * The socket of the room's running session, wherever it runs: at qits-workspaces as any agent's
 * (`agentSocketUrl`) when the room names its agent there (qits-4855), else on the desk's container
 * proxy (`roomSocketUrl`). Null while no session runs, or when the room says nowhere.
 */
export function roomSocket(
  origins: { readonly projects: string; readonly workspaces: string },
  room: {
    readonly runtimeStatus?: string | null;
    readonly commandId?: string | null;
    readonly deskBase?: string | null;
    readonly agentId?: string | null;
  },
  kind: 'chat' | 'terminal',
): RoomSocket | null {
  const command = liveCommand(room);
  if (!command) return null;
  if (room.agentId) {
    return {
      url: agentSocketUrl(origins.workspaces, room.agentId, kind),
      key: `${room.agentId}/${command}`,
    };
  }
  if (!room.deskBase) return null;
  return {
    url: roomSocketUrl(origins.projects, room.deskBase, kind, command),
    key: `${room.deskBase}/${command}`,
  };
}

/**
 * The prompt the saved draft holds: its `content`'s `text` (this app writes `{"text": …}`); else,
 * for the old room's editor document (`{"type":"doc","content":[…]}`), its `serializedPrompt`, or
 * the text of its blocks, one paragraph each; else nothing.
 */
export function draftText(
  content: string | null | undefined,
  serializedPrompt: string | null | undefined,
): string {
  let parsed: unknown = null;
  try {
    parsed = content ? JSON.parse(content) : null;
  } catch {
    // Not JSON: the serialized prompt says it.
  }
  if (parsed && typeof parsed === 'object') {
    const text = (parsed as { text?: unknown }).text;
    if (typeof text === 'string') return text;
    if (serializedPrompt) return serializedPrompt;
    if ((parsed as { type?: unknown }).type === 'doc') return blocksText(parsed);
  }
  return serializedPrompt ?? '';
}

/** An editor document's text: each top-level block's own text, blocks a blank line apart. */
function blocksText(doc: object): string {
  const blocks = (doc as { content?: unknown }).content;
  if (!Array.isArray(blocks)) return '';
  return blocks
    .map((block) => inlineText(block))
    .filter((text) => text.length > 0)
    .join('\n\n');
}

/** A node's text: its own `text`, then its children's, in order. */
function inlineText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const own = (node as { text?: unknown }).text;
  const children = (node as { content?: unknown }).content;
  return (
    (typeof own === 'string' ? own : '') +
    (Array.isArray(children) ? children.map((child) => inlineText(child)).join('') : '')
  );
}

/** A save's body: the text as the draft's `content`, and the prompt it sends. */
export function draftBody(text: string): { content: string; serializedPrompt: string } {
  return { content: JSON.stringify({ text }), serializedPrompt: text.trim() };
}

/** An image of the room as a `data:` URL, for an `<img>`; empty without bytes. */
export function attachmentSrc(attachment: {
  readonly mimeType?: string | null;
  readonly dataBase64?: string | null;
}): string {
  return attachment.dataBase64
    ? `data:${attachment.mimeType || 'image/png'};base64,${attachment.dataBase64}`
    : '';
}

/** The base64 part of a `data:` URL (what `FileReader` and a canvas give); empty for anything else. */
export function base64Of(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  return dataUrl.startsWith('data:') && comma > 0 ? dataUrl.slice(comma + 1) : '';
}

/**
 * Whether the room may edit the item's dossier, as the old room decided: a ticket's always, an
 * epic's only while it is REPORTED (the first status of its walk).
 */
export function dossierEditable(
  archetype: string | null | undefined,
  status: string | null | undefined,
): boolean {
  return archetype === 'TICKET' || (archetype === 'EPIC' && status === 'REPORTED');
}

/** A design's size in words: "88 B", "1.2 kB". */
export function sizeLabel(bytes: number | null | undefined): string {
  if (bytes == null) return '';
  return bytes < 1000 ? `${bytes} B` : `${(bytes / 1000).toFixed(1)} kB`;
}
