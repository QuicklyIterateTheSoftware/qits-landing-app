export {
  agentTerminalSocketUrl,
  EMPTY_TERMINAL_FRAMES,
  TERMINAL_BACKOFF_MS,
  TerminalSocket,
  type TerminalFrames,
  type TerminalLink,
} from '@qits/angular/terminal';

/**
 * Landing app's Tailwind pane classes passed via `[screenClass]` to `QitsTerminalScreen` so every
 * terminal box keeps the app's semantic light/dark theme tokens (qits-2086, qits-6201). The `!`
 * modifier lifts Tailwind's `@layer utilities` rules above `QitsTerminalScreen`'s unlayered
 * `:where(...)` fallback stylesheet, without `!`-marking height so `relayout()` inline height
 * continues to win.
 */
export const TERMINAL_SCREEN_CLASS =
  'box-border h-[min(32rem,70vh)] font-mono! max-h-[95vh] min-h-48 overflow-hidden rounded-md border border-surface-inverse! bg-surface-inverse! px-2 text-fg-on-inverse! md:h-[min(40rem,70vh)] dark:border-line! dark:bg-surface-subtle! dark:text-fg! focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-focus-ring!';
