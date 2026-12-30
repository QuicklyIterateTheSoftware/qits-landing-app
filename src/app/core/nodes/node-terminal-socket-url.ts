/**
 * A nodes-control terminal's socket (qits-5352, nodes-20):
 * `wss://nodes.<domain>/nodes/api/terminals/<id>` (`ws:` when nodes-control's origin is `http:`).
 * The wire is `TerminalSocket`'s: `{"type":"data"}` and `{"type":"resize"}` frames in, raw UTF-8
 * output out, 64 KiB scrollback replayed on every attach, and close code 1000 final.
 */
export function nodeTerminalSocketUrl(origin: string, id: string): string {
  const base = origin.replace(/\/+$/, '').replace(/^http(s?):/, 'ws$1:');
  return `${base}/nodes/api/terminals/${encodeURIComponent(id)}`;
}
