import { inject, Injectable, Injector, signal, untracked } from '@angular/core';
import { QitsApiError } from '@qits/angular';
import { BASELINE_BLOB, baselineBlobParams } from '$core/artifacts/baseline-blobs.operations';
import { askedKey, type AskedRepository } from '$core/repositories/repository-ref';
import { ResourceFamily } from '$core/resources/resource-family';
import {
  BASELINE_MESSAGES,
  baselineImagePath,
  parseBaselineRef,
  type BaselineRef,
} from './baseline-ref';
import {
  imageSideOf,
  NO_IMAGE,
  type ImageRead,
  type ImageSide,
  type RawImage,
  type RawImageFailure,
} from './raw-image';
import { RAW_FILE, rawImageParams } from './raw-images.operations';

/** The key a raw read is held under: the repository, the commit and the path at it. */
export const rawImageKey = (repository: AskedRepository, sha: string, path: string) =>
  `${askedKey(repository)}@${sha}#${path}`;

/**
 * Images at a revision, from qits-githost's raw read (`RAW_FILE`, qits-734): the Changes tab and a
 * commit's changeset show a changed image as the image, before and after. The bytes come through
 * the generated client as a Blob, so they carry the bearer (`qitsBearerInterceptor`) like every
 * other call; a bare `<img src>` cannot send it.
 *
 * A root service holding one `qitsResource` per image (a `ResourceFamily`, qits-2146; it was
 * `RawImagesStore`): each read is a fact about a commit, so it is read once per key and kept, and
 * read again when asked again after it failed. `image(...)` starts the read if it is not held and
 * answers its key; `read(key)` gives what is held, and `side(read)` the same as `ui-image-diff`
 * draws it (a side no commit holds says so). A failure says why: past the size cap (`too-large`,
 * with the blob's size), not at that revision (`missing`, a 404), or anything else (`failed`).
 *
 * A screenshot baseline held as a store reference (`.baselines/<image>.ref`, qits-3013) is read in
 * two steps: the reference's own text through the same raw read (about 80 bytes, held under its
 * key like any file), parsed strictly (`parseBaselineRef`), then the image it names from
 * qits-artifacts' `ci-baselines` repository by its sha256 (`BASELINE_BLOB`, one read per digest,
 * also through the generated client, so it carries the bearer too). `side(read)` draws such a read
 * as the image; a malformed reference, a blob the store does not hold (a 404) or one whose size
 * differs from the reference says so instead. Any other path, a real PNG in older history
 * included, is read as before.
 *
 * Staleness (qits-1270): no event can change an answer: each is keyed by a full commit sha, and a
 * re-fold is a new sha, so a new key; a blob is keyed by its content digest.
 */
@Injectable({ providedIn: 'root' })
export class RawImages {
  private readonly reads = new ResourceFamily(RAW_FILE, inject(Injector));

  /** A 413's blob size, by key, once its body is read; `null` when it names none. */
  private readonly sizes = signal<ReadonlyMap<string, number | null>>(new Map());
  private readonly sizing = new Set<string>();

  /** Each baseline blob read, by its sha256 (qits-3013). */
  private readonly blobs = new ResourceFamily(BASELINE_BLOB, inject(Injector));
  /** Each baseline reference read, parsed, by its raw key; `null` when it is malformed. */
  private readonly refs = signal<ReadonlyMap<string, BaselineRef | null>>(new Map());
  private readonly parsing = new Set<string>();

  /**
   * Starts reading `path` at commit `sha` of `repository`, unless held; answers the read's key. For a
   * baseline reference this reads the reference, and again the image it names when that failed.
   */
  image(repository: AskedRepository, sha: string, path: string): string {
    const key = rawImageKey(repository, sha, path);
    this.reads.read(key, rawImageParams(repository, sha, path), true);
    const ref = untracked(() => this.refs().get(key));
    if (ref) this.blobs.read(ref.sha256, baselineBlobParams(ref.sha256));
    return key;
  }

  /** What is held under `key`; undefined before `image` asked for it. */
  read(key: string): RawImage | undefined {
    const read = this.reads.get(key);
    if (!read) return undefined;
    if (read.status() === 'error') return { status: 'error', ...this.failure(key, read.error()) };
    const blob = read.hasValue() ? read.value() : undefined;
    return blob instanceof Blob ? { status: 'loaded', blob } : { status: 'loading' };
  }

  /** What is held for `read`, as the side it draws; a side with nothing to read says so. */
  side(read: ImageRead | null): ImageSide {
    if (!read) return NO_IMAGE;
    const key = rawImageKey(read.repository, read.rev, read.path);
    return baselineImagePath(read.path) ? this.baselineSide(key) : imageSideOf(this.read(key));
  }

  /**
   * A baseline reference's side: the reference's own read while it loads or when it failed, then
   * the image it names from the store (qits-3013).
   */
  private baselineSide(key: string): ImageSide {
    const read = this.read(key);
    if (!read || read.status !== 'loaded') return imageSideOf(read);
    const ref = this.refs().get(key);
    if (ref === undefined) {
      this.parse(key, read.blob);
      return LOADING;
    }
    if (ref === null) return { status: 'error', message: BASELINE_MESSAGES.malformed };
    const blob = this.blobs.get(ref.sha256);
    if (!blob || blob.isLoading()) return LOADING;
    if (blob.status() === 'error') {
      const error = blob.error();
      const status = error instanceof QitsApiError ? error.status : undefined;
      return status === 404
        ? { status: 'error', message: BASELINE_MESSAGES.missing }
        : imageSideOf({ status: 'error', reason: 'failed' });
    }
    const bytes = blob.hasValue() ? blob.value() : undefined;
    if (!(bytes instanceof Blob)) return LOADING;
    return bytes.size === ref.size
      ? { status: 'loaded', blob: bytes }
      : { status: 'error', message: BASELINE_MESSAGES.mismatch };
  }

  /**
   * Reads a reference's text once, outside the reactive read that found it loaded, and starts the
   * read of the image it names; a malformed one is held as `null`.
   */
  private parse(key: string, blob: Blob): void {
    if (this.parsing.has(key)) return;
    this.parsing.add(key);
    void textOf(blob).then((text) => {
      const ref = text === undefined ? null : parseBaselineRef(text);
      if (ref) this.blobs.read(ref.sha256, baselineBlobParams(ref.sha256));
      this.refs.update((refs) => new Map(refs).set(key, ref));
    });
  }

  /** Why a read failed, from its status; a 413 names the blob's size in its body. */
  private failure(key: string, error: unknown): RawImageFailure {
    const status = error instanceof QitsApiError ? error.status : undefined;
    if (status === 404) return { reason: 'missing' };
    if (status !== 413) return { reason: 'failed' };
    const size = this.sizes().get(key);
    if (size === undefined && !this.sizing.has(key)) {
      this.sizing.add(key);
      void sizeOf((error as QitsApiError).error).then((found) =>
        this.sizes.update((sizes) => new Map(sizes).set(key, found ?? null)),
      );
    }
    return { reason: 'too-large', size: size ?? undefined };
  }
}

const LOADING: ImageSide = { status: 'loading' };

/** A Blob's text; undefined when it cannot be read. */
async function textOf(blob: Blob): Promise<string | undefined> {
  try {
    return await blob.text();
  } catch {
    return undefined;
  }
}

/**
 * The `size` of a 413's body, `{"error":"too-large","size":N}`. The call asks for a Blob, so the
 * error body arrives as one too, and the operation's typing cannot reach into it; no recording
 * holds a 413, so the pact binds no refusal either.
 */
async function sizeOf(error: unknown): Promise<number | undefined> {
  try {
    const body: unknown = error instanceof Blob ? JSON.parse(await error.text()) : error;
    const size = (body as { size?: unknown } | null)?.size;
    return typeof size === 'number' ? size : undefined;
  } catch {
    return undefined;
  }
}
