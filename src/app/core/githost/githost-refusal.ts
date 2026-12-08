import { QitsApiError } from '@qits/angular';

/**
 * Why the githost refused a read (qits-3387), in a person's words; undefined when the read did not
 * fail with an answer. Its error body is `{ error, detail }`: `error` a code (`no-such-repository`,
 * `no-such-rev`, …) and `detail`, when there, a sentence. A known code is said in words, an
 * unknown one as it is, and the detail follows. A failure without a body says its status.
 */
export function githostRefusal(error: unknown): string | undefined {
  if (!(error instanceof QitsApiError)) return undefined;
  const body =
    error.error !== null && typeof error.error === 'object'
      ? (error.error as Record<string, unknown>)
      : {};
  const code = text(body['error']);
  const detail = text(body['detail']);
  const said = code ? (CODES[code] ?? sentence(code)) : undefined;
  const parts = [said, detail && sentence(detail)].filter((part): part is string => !!part);
  if (parts.length) return parts.join(' ');
  return error.status ? `The git host answered ${error.status}.` : undefined;
}

/** `text` as a sentence: a capital first letter and a full stop at the end. */
const sentence = (text: string): string =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}`;

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

/** The githost's history refusal codes, in the page's words. */
const CODES: Readonly<Record<string, string>> = {
  'no-such-repository': 'The git host has no such repository.',
  'no-such-rev': 'The git host has no such branch, tag or commit.',
};
