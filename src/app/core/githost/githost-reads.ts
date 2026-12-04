import type { HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { from, switchMap } from 'rxjs';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { TOGGLE_ANSWER_READ } from '$core/toggles/toggles.operations';

/**
 * TEMPORARY (epic qits-3133, removal ticket qits-3168): the toggle that moves githost's REST reads
 * to the Go githost.
 */
export const GITHOST_GO_API_READS = 'githost-go-api-reads';

/** How long one toggle answer is used: short, so a flip back is seen at once. */
export const TOGGLE_ANSWER_MS = 3_000;

/** The toggle read gives up after this long and the reads stay on today's githost. */
export const TOGGLE_TIMEOUT_MS = 2_000;

/** A failed toggle read warns at most this often. */
const WARN_EVERY_MS = 60_000;

/**
 * Which githost answers the app's githost reads (the Code, raw and lines-of-code pages): the Go
 * githost (`githost-go`) while `githost-go-api-reads` answers `true` for the signed-in user, else
 * today's (`githost`). The toggle is read with the user's own bearer, and an answer is used for
 * {@link TOGGLE_ANSWER_MS}. A failed, slow or unconfigured read means today's githost.
 * TEMPORARY: removal ticket qits-3168.
 */
@Injectable({ providedIn: 'root' })
export class GithostReadOrigin {
  private readonly origins = inject(PlatformOrigins);
  private answer: { at: number; on: Promise<boolean> } | undefined;
  private warnedAt = -Infinity;

  /** Today's githost origin; `''` when the app does not know it (the server). */
  get today(): string {
    return this.origins.api('githost');
  }

  /** The origin to read githost from now. */
  async origin(): Promise<string> {
    const today = this.today;
    if (!today) return today;
    return (await this.toggleOn()) ? this.origins.api('githost-go') : today;
  }

  private toggleOn(): Promise<boolean> {
    const now = Date.now();
    if (!this.answer || now - this.answer.at >= TOGGLE_ANSWER_MS) {
      this.answer = { at: now, on: this.readToggle() };
    }
    return this.answer.on;
  }

  private async readToggle(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), TOGGLE_TIMEOUT_MS);
    });
    try {
      const answer = await Promise.race([
        TOGGLE_ANSWER_READ.fetch({ path: { slug: GITHOST_GO_API_READS } }),
        late,
      ]);
      if (answer === 'late') return this.failed('no answer in time');
      if (answer.data === true) return true;
      if (answer.data === false) return false;
      return this.failed(`status ${answer.response?.status ?? 'none'}`);
    } catch (error) {
      return this.failed(String(error));
    } finally {
      clearTimeout(timer);
    }
  }

  private failed(why: string): false {
    const now = Date.now();
    if (now - this.warnedAt >= WARN_EVERY_MS) {
      this.warnedAt = now;
      console.warn(`${GITHOST_GO_API_READS}: toggle read failed (${why}); reading today's githost`);
    }
    return false;
  }
}

/**
 * Sends each read of today's githost to the origin {@link GithostReadOrigin} names. Every githost
 * call the app makes is a read (`code.operations.ts`, `raw-images.operations.ts`,
 * `loc.operations.ts`); a write, should one come, stays on today's githost. Placed before
 * `qitsBearerInterceptor`, which then sees the final URL. TEMPORARY: removal ticket qits-3168.
 */
export const githostReadsInterceptor: HttpInterceptorFn = (request, next) => {
  const reads = inject(GithostReadOrigin);
  const today = reads.today;
  if (!today || request.method !== 'GET' || !request.url.startsWith(`${today}/`)) {
    return next(request);
  }
  return from(reads.origin()).pipe(
    switchMap((origin) =>
      next(
        origin === today
          ? request
          : request.clone({ url: origin + request.url.slice(today.length) }),
      ),
    ),
  );
};
