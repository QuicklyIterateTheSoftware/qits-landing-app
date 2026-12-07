/**
 * What the app reads from qits-artifacts' blob read (qits-3013): `BASELINE_BLOB`
 * (`baseline-blobs.operations.ts`) declares it as `consumes`, and its pact spec binds the same.
 */

/**
 * `RawImages`' read of a baseline reference's image: the blob's bytes, read whole as a Blob, so the
 * pact binds its status and media type (an image), never a field.
 */
export const GET_BASELINE_BLOB = [] as const;
