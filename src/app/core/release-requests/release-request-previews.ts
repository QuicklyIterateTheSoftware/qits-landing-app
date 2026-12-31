import { isPlatformBrowser } from '@angular/common';
import {
  computed,
  inject,
  Injectable,
  Injector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
  type Signal,
  type WritableSignal,
} from '@angular/core';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import type { ReleaseRequestEntry } from '$core/projects/projects.consumes';
import { RELEASE_REQUEST } from './release-request.operations';

/**
 * The fields `<qits-rr-ref>` reads to render a release request InfoCard popover (qits-6104):
 * satisfied structurally by both `ReleaseRequestEntry` (`ProjectReleaseRequests`) and
 * `ProjectReleaseRequest` (`RELEASE_REQUEST` / `getReleaseRequestByRef`).
 */
export type ReleaseRequestPreview = Pick<
  ReleaseRequestEntry,
  | 'qualifiedId'
  | 'projectSlug'
  | 'repoName'
  | 'state'
  | 'approvalRequired'
  | 'approvalState'
  | 'approvedBy'
  | 'approvedByAgentId'
  | 'approvedAt'
  | 'approvalNote'
  | 'version'
  | 'detail'
  | 'updatedAt'
  | 'mergedToMainAt'
  | 'backingBranch'
  | 'mergedSha'
  | 'releasedSha'
  | 'sources'
  | 'participantDetails'
  | 'conflict'
  | 'pipeline'
  | 'qualityGates'
  | 'placement'
  | 'queue'
>;

/** How a release request's preview read stands. */
export type ReleaseRequestPreviewState =
  | 'idle'
  | 'loading'
  | { readonly status: 'loaded'; readonly request: ReleaseRequestPreview }
  | 'not-found'
  | { readonly status: 'error'; readonly message: string };

const DEFAULT_ERROR_MESSAGE = 'Could not load release request.';

function normalizeId(qualifiedId: string): string {
  return qualifiedId.trim().toLowerCase();
}

/**
 * Resolves compact release request previews for `<qits-rr-ref>` popovers (qits-6104):
 *
 * 1. **Fast path (zero extra HTTP calls)**: looks up `qualifiedId` case-insensitively in the root
 *    `ProjectReleaseRequests` cache (when running in the browser with `QITS_DOMAIN_EVENTS`),
 *    returning live reactive state automatically kept fresh by `followProjects` / `followPlaces`.
 * 2. **Lazy fallback (strictly on popover open)**: when `load(qualifiedId)` is called for an ID
 *    not in `ProjectReleaseRequests`, fetches `RELEASE_REQUEST` (`getReleaseRequestByRef`) once,
 *    deduplicating in-flight and settled reads (`loading`, `loaded`, `not-found`). Failed reads
 *    keep `{ status: 'error', message }` until `retry(qualifiedId)` is called.
 *
 * On the server (`!browser`), reads are no-ops and initial render never issues any HTTP calls.
 */
@Injectable({ providedIn: 'root' })
export class ReleaseRequestPreviews {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly injector = inject(Injector);
  private readonly listed =
    this.browser && inject(QITS_DOMAIN_EVENTS, { optional: true })
      ? inject(ProjectReleaseRequests)
      : null;
  private readonly cache = new Map<string, WritableSignal<ReleaseRequestPreviewState>>();

  /** Reads the preview state reactively (safe inside `computed()`), triggering no HTTP call. */
  stateOf(qualifiedId: string): ReleaseRequestPreviewState {
    const key = normalizeId(qualifiedId);
    if (!key) return 'idle';
    const live = this.findListed(key);
    if (live) return { status: 'loaded', request: live };
    return this.entryOf(key)();
  }

  /** Signal view of {@link stateOf}. */
  of(qualifiedId: string): Signal<ReleaseRequestPreviewState> {
    return computed(() => this.stateOf(qualifiedId));
  }

  /**
   * Starts a lazy fetch for `qualifiedId` if it is not already in `ProjectReleaseRequests`,
   * in flight, loaded, not-found, or errored. No-op on the server.
   */
  load(qualifiedId: string): void {
    if (!this.browser) return;
    const ref = qualifiedId.trim();
    const key = ref.toLowerCase();
    if (!key || this.findListed(key)) return;
    const entry = this.entryOf(key);
    if (entry() !== 'idle') return;
    void this.fetchPreview(ref, entry);
  }

  /** Re-fetches `qualifiedId` on demand after an error (no-op if already loading or live-cached). */
  retry(qualifiedId: string): void {
    if (!this.browser) return;
    const ref = qualifiedId.trim();
    const key = ref.toLowerCase();
    if (!key || this.findListed(key)) return;
    const entry = this.entryOf(key);
    if (entry() === 'loading') return;
    void this.fetchPreview(ref, entry);
  }

  private findListed(key: string): ReleaseRequestPreview | undefined {
    return this.listed?.requests().find((entry) => entry.qualifiedId?.trim().toLowerCase() === key);
  }

  private entryOf(key: string): WritableSignal<ReleaseRequestPreviewState> {
    let entry = this.cache.get(key);
    if (!entry) {
      entry = signal<ReleaseRequestPreviewState>('idle');
      this.cache.set(key, entry);
    }
    return entry;
  }

  private async fetchPreview(
    ref: string,
    entry: WritableSignal<ReleaseRequestPreviewState>,
  ): Promise<void> {
    entry.set('loading');
    try {
      const { data, error, response } = await runInInjectionContext(this.injector, () =>
        RELEASE_REQUEST.fetch({ path: { ref } }),
      );
      if (!error && data?.request) {
        entry.set({ status: 'loaded', request: data.request });
        return;
      }
      if (response?.status === 404) {
        entry.set('not-found');
        return;
      }
      entry.set({ status: 'error', message: errorMessage(error) });
    } catch (error) {
      entry.set({ status: 'error', message: errorMessage(error) });
    }
  }
}

function errorMessage(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string' &&
    error.message.trim()
  ) {
    return error.message.trim();
  }
  return DEFAULT_ERROR_MESSAGE;
}
