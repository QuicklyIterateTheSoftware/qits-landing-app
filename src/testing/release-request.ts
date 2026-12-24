import type { ReleaseRequestEntry } from '$core/projects/projects.consumes';
import type {
  ReleaseAutomation,
  ReleaseAutomationsAnswer,
  ReleaseRequest,
} from '$core/release-requests/release-request.consumes';
import { releaseGoldenMasters } from './golden-masters';

/**
 * Release requests and their automations for the unit specs, from qits-release's own recordings and
 * in the generated types (qits-5158): a case changes the fields it needs, and one that names a field
 * the contract does not have does not compile.
 */

/** The request `getReleaseRequest` recorded in `state`. */
export const recordedRequest = (state: string): ReleaseRequest =>
  releaseGoldenMasters.body<{ request: ReleaseRequest }>(state, 'getReleaseRequest').request;

/**
 * A request with `overrides`: the recorded one with a green build (READY, folded, `main` and
 * `ticket/qits-12`, no approval required, nothing released).
 */
export const releaseRequest = (overrides: Partial<ReleaseRequest> = {}): ReleaseRequest => ({
  ...recordedRequest('a mirrored release request with a green build'),
  ...overrides,
});

/**
 * A row of a project's list with `overrides`: the recorded one, FOLDED, which carries `main`,
 * `ticket/qits-12` and `ticket/qits-13`.
 */
export const listedRequest = (
  overrides: Partial<ReleaseRequestEntry> = {},
): ReleaseRequestEntry => ({
  ...releaseGoldenMasters.body<{ requests: ReleaseRequestEntry[] }>(
    'a release request named by its readable ids',
    'listProjectReleaseRequests',
  ).requests[0],
  ...overrides,
});

/** The recorded answer of `listReleaseRequestAutomations`: one row, `CLI tapes`, FAILED. */
export const recordedAutomations = (): ReleaseAutomationsAnswer =>
  releaseGoldenMasters.body<ReleaseAutomationsAnswer>(
    'a release request carrying a dependency bump',
    'listReleaseRequestAutomations',
  );

/** An automation's row with `overrides`: the recorded one, without its detail. */
export const automation = (overrides: Partial<ReleaseAutomation> = {}): ReleaseAutomation => ({
  ...recordedAutomations().automations[0],
  detail: null,
  ...overrides,
});
