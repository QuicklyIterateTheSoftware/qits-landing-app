import { qitsOperation } from '@qits/angular';
import { getBlob } from '../../api/artifacts';
import { GET_BASELINE_BLOB } from './baseline-blobs.consumes';

/** The store repository that holds the screenshot baselines' bytes (qits-3013). */
export const BASELINE_REPOSITORY = 'ci-baselines';

/**
 * qits-artifacts' blob read (`GET /artifacts/api/repositories/{repo}/blobs/{id}`, `getBlob`,
 * qits-3013): one stored file's bytes by its sha256, typed as uploaded; 404 when the repository
 * holds no record of it. `RawImages` reads a baseline reference's image through it, after reading
 * the reference itself from qits-githost (`RAW_FILE`). The bytes come through the generated client
 * as a Blob, so they carry the bearer (`qitsBearerInterceptor`) or the cookie like every other call;
 * a bare `<img src>` at the door would be a 401. `baseline-blobs.operations.pact.spec.ts` binds it.
 */
export const BASELINE_BLOB = qitsOperation({
  provider: 'qits-artifacts-goservice',
  operationId: 'getBlob',
  method: 'GET',
  call: getBlob,
  consumes: GET_BASELINE_BLOB,
});

/**
 * The params of a read of the baseline blob `sha256`, its body a Blob. The generated options do not
 * name `responseType`, but the client hands every option to the request's init, which reads it.
 */
export const baselineBlobParams = (sha256: string, repo: string = BASELINE_REPOSITORY) => ({
  path: { repo, id: sha256 },
  responseType: 'blob' as const,
});
