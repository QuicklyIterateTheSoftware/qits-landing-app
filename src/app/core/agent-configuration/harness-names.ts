/**
 * A harness's display name, by its upper-case wire value (`AgentType`, `SurfaceEntry.harness`,
 * `HarnessCapability.harness`): Claude Code, Kimi Code, Antigravity (qits-5160).
 */
export const HARNESS_NAMES: Readonly<Record<string, string>> = {
  CLAUDE: 'Claude Code',
  KIMI: 'Kimi Code',
  AGY: 'Antigravity',
};

/**
 * The harness's display name. Case-insensitive; none is Claude Code, the harness a surface or an
 * agent runs when it names none, and one this app does not know is shown as written.
 */
export function harnessName(harness: string | null | undefined): string {
  const wanted = (harness ?? '').trim().toUpperCase();
  if (!wanted) return HARNESS_NAMES['CLAUDE'];
  return HARNESS_NAMES[wanted] ?? harness!.trim();
}
