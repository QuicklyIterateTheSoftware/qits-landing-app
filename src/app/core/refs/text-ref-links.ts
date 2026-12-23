import { InjectionToken, type FactoryProvider } from '@angular/core';
import { exit, outcomes, type ExitOutcome, type PathParams } from '@qits/angular';
import type { ScannedRef } from './scan-refs';

/** Where a reference in a text leads: a declared exit with its params, or a plain address. */
export type TextRefLink =
  | { readonly href: string }
  | { readonly exit: ExitOutcome<string>; readonly params: PathParams<string> };

/** Maps a reference in a text of `project` (a slug) to its link; none for one that leads nowhere. */
export type TextRefLinkFactory = (
  project: string,
  ref: Pick<ScannedRef, 'kind' | 'value'>,
) => TextRefLink | undefined;

/** The mention that leads somewhere: the project's Desk. */
const DESK = 'desk';

/**
 * Where `<qits-text-ref>` links to. Default returns the bare paths; `app.config.ts` installs
 * {@link textRefLink} via `provideWorkReferences()`.
 */
export const QITS_TEXT_REF_LINK = new InjectionToken<TextRefLinkFactory>('QITS_TEXT_REF_LINK', {
  providedIn: 'root',
  factory: () => (project, ref) => {
    const base = `/projects/${encodeURIComponent(project)}`;
    const value = encodeURIComponent(ref.value);
    if (ref.kind === 'release-request') return { href: `${base}/releases/requests/${value}` };
    if (ref.kind === 'idea') return { href: `${base}/ideas/detail/${value}` };
    if (ref.kind === 'mention' && ref.value === DESK) return { href: `${base}/desk` };
    return undefined;
  },
});

/**
 * A release request, an idea and `@desk` lead to their pages in this app, as the exits of
 * `open-text-ref` (qits-3668).
 */
export const textRefLink: FactoryProvider = {
  provide: QITS_TEXT_REF_LINK,
  useFactory: (): TextRefLinkFactory => {
    const refs = outcomes('open-text-ref', {
      releaseRequest: exit('projects/:slug/releases/requests/:requestId'),
      idea: exit('projects/:slug/ideas/detail/:ideaId'),
      desk: exit('projects/:slug/desk'),
    });
    return (slug, ref) => {
      if (ref.kind === 'release-request') {
        return { exit: refs.releaseRequest, params: { slug, requestId: ref.value } };
      }
      if (ref.kind === 'idea') return { exit: refs.idea, params: { slug, ideaId: ref.value } };
      if (ref.kind === 'mention' && ref.value === DESK) {
        return { exit: refs.desk, params: { slug } };
      }
      return undefined;
    };
  },
};
