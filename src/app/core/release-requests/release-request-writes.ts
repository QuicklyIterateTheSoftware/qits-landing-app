import { QitsApiError, type QitsMutation } from '@qits/angular';
import type { ApprovalKind } from '../../api/release';
import type { ReleaseRequest } from './release-request.consumes';

/**
 * The requests of the changes a person makes on a release request (qits-2146), built here for the
 * patterns that send them through `qitsMutation` and for `release-request.operations.pact.spec.ts`
 * alike, as `ReleaseRequestStore` built them; and what a change came to.
 */

/**
 * How a call names a release request: by its qualified id and its project's slug. In the place of
 * the repository stands {@link ITS_REPOSITORY}, which qits-release reads as "the repository of the
 * request": the `repoName` of a request is the one its repository had when it was opened, so after a
 * rename it would find nothing.
 */
export interface ReleaseAddress {
  readonly path: { readonly repoId: string; readonly requestId: string };
  readonly query: { readonly project?: string };
}

/** qits-release's word for "the repository of the request that is named". */
const ITS_REPOSITORY = '-';

/** A trimmed note, or none when it is blank. */
const noted = (note: string | undefined) => {
  const trimmed = note?.trim();
  return trimmed ? { note: trimmed } : {};
};

/** Approve or Decline: the fold the reader saw travels with the decision; a blank note sends none. */
export const decisionParams = (address: ReleaseAddress, mergedSha: string, note?: string) => ({
  ...address,
  body: { mergedSha, ...noted(note) },
});

/**
 * Approve, with what the approval holds for (qits-4032, qits-6100): `kind` is sent whenever named
 * (`SHA` for this fold only, `REQUEST` for every later fold too); leaving it out defaults to `SHA`
 * on the service. A decline is always SHA, so it is {@link decisionParams} alone.
 */
export const approveParams = (
  address: ReleaseAddress,
  mergedSha: string,
  note?: string,
  kind?: ApprovalKind,
) => {
  const params = decisionParams(address, mergedSha, note);
  return kind ? { ...params, body: { ...params.body, kind } } : params;
};

/** Revoke standing approval(s) on the request (qits-6100): addressed only, no body. */
export const revokeApprovalParams = (address: ReleaseAddress): ReleaseAddress => address;

/** Withdraw: a blank reason leaves the service to name the caller. */
export const withdrawParams = (address: ReleaseAddress, reason?: string) => {
  const trimmed = reason?.trim();
  return { ...address, body: trimmed ? { reason: trimmed } : {} };
};

/**
 * Switch the deploy hold on or off (qits-2268), with an optional reason (qits-2806): a blank reason
 * sends none.
 */
export const deployHoldParams = (address: ReleaseAddress, hold: boolean, reason?: string) => {
  const trimmed = reason?.trim();
  return { ...address, body: trimmed ? { hold, reason: trimmed } : { hold } };
};

/** Override one upstream (epic qits-897): a blank note sends none. */
export const overrideParams = (
  address: ReleaseAddress,
  upstreamRequestId: string,
  note?: string,
) => ({
  ...address,
  body: { upstreamRequestId, ...noted(note) },
});

/** Run a pipeline phase again. */
export const rerunPhaseParams = (address: ReleaseAddress, phase: string) => ({
  ...address,
  path: { ...address.path, phase },
});

/** Set a source branch's priority. */
export const priorityParams = (address: ReleaseAddress, branch: string, priority: string) => ({
  ...address,
  body: { branch, priority },
});

/** Move a source to the next request (qits-1665); the reason is required, trimmed. */
export const moveParams = (address: ReleaseAddress, branch: string, reason: string) => ({
  ...address,
  body: { branch, reason: reason.trim() },
});

/** Waive the automations gate for the fold. */
export const waiveParams = (address: ReleaseAddress, foldSha: string, reason: string) => ({
  ...address,
  body: { foldSha, reason },
});

/** Dispatch a run of one automation. */
export const rerunAutomationParams = (address: ReleaseAddress, kind: string) => ({
  ...address,
  path: { ...address.path, kind },
});

/**
 * Move the request to another node (qits-3964): a blank target leaves the service to pick the node
 * with the most room; `force` is sent only when set.
 */
export const relocateParams = (address: ReleaseAddress, target?: string, force?: boolean) => {
  const trimmed = target?.trim();
  return {
    ...address,
    body: { ...(trimmed ? { target: trimmed } : {}), ...(force ? { force: true } : {}) },
  };
};

/** A request as far as its address needs it; an old one may not know its project's slug. */
export interface AddressedRequest {
  readonly qualifiedId?: string | null;
  readonly projectSlug?: string | null;
}

/** The address of `request`; without the project's slug the qualified id alone names it. */
export function addressOf(request: AddressedRequest): ReleaseAddress {
  return {
    path: { repoId: ITS_REPOSITORY, requestId: request.qualifiedId ?? '' },
    query: request.projectSlug ? { project: request.projectSlug } : {},
  };
}

/** {@link addressOf} for a read's params: undefined, so nothing is read, while no request is known. */
export function readAddressOf(
  request: AddressedRequest | null | undefined,
): ReleaseAddress | undefined {
  return request?.qualifiedId ? addressOf(request) : undefined;
}

/** Whether two addresses are the same one: the reads of a request run again only when it moves. */
export function sameAddress(
  one: ReleaseAddress | undefined,
  other: ReleaseAddress | undefined,
): boolean {
  return (
    one?.path.requestId === other?.path.requestId && one?.query.project === other?.query.project
  );
}

/** Why a change was refused: the HTTP status (0: no answer) and the service's message, if any. */
export interface Refused {
  readonly status: number;
  readonly message?: string;
}

/**
 * What a change answered: the request as it is now, or why it was refused — the HTTP status
 * (0: no answer) and the service's message, when it sent one.
 */
export type ChangeOutcome =
  | { readonly request: ReleaseRequest; readonly status?: undefined; readonly message?: undefined }
  | ({ readonly request?: undefined } & Refused);

/**
 * What a source move answered (qits-1665): both requests as they are now, `from` (the one the
 * branch left) and `to` (the one queued after it), or why it was refused, as {@link ChangeOutcome}.
 */
export type MoveOutcome =
  | {
      readonly from: ReleaseRequest;
      readonly to: ReleaseRequest;
      readonly status?: undefined;
      readonly message?: undefined;
    }
  | ({ readonly from?: undefined; readonly to?: undefined } & Refused);

/** The service's `message` on a refusal, if it sent one; the OpenAPI document gives it no body. */
export function messageOf(error: unknown): string | undefined {
  const message =
    error !== null && typeof error === 'object' && 'message' in error ? error.message : undefined;
  return typeof message === 'string' && message.trim() ? message : undefined;
}

/** The refusal a mutation's failed run threw: a `QitsApiError`'s status and message, else none. */
export function refusedBy(error: unknown): Refused {
  return error instanceof QitsApiError
    ? { status: error.status ?? 0, message: messageOf(error.error) }
    : { status: 0 };
}

/**
 * Runs a change that answers the request and says what it came to: the request, or the refusal.
 * An answer without a request is no answer.
 */
export async function changeOutcome<Params>(
  mutation: QitsMutation<Params, { readonly request?: ReleaseRequest } | undefined>,
  params: Params,
): Promise<ChangeOutcome> {
  try {
    const request = (await mutation.run(params))?.request;
    return request ? { request } : { status: 0 };
  } catch (error) {
    return refusedBy(error);
  }
}

/** Runs a source move and says what it came to: both requests, or the refusal. */
export async function moveOutcome<Params>(
  mutation: QitsMutation<
    Params,
    { readonly from?: ReleaseRequest; readonly to?: ReleaseRequest } | undefined
  >,
  params: Params,
): Promise<MoveOutcome> {
  try {
    const answer = await mutation.run(params);
    return answer?.from && answer.to ? { from: answer.from, to: answer.to } : { status: 0 };
  } catch (error) {
    return refusedBy(error);
  }
}

/**
 * Runs a change that answers no body (a re-run of an automation, 202) and says what it came to:
 * the status the service answered with, 202 when it took it, or the refusal.
 */
export async function acceptedOutcome<Params>(
  mutation: QitsMutation<Params, unknown>,
  params: Params,
): Promise<Refused> {
  try {
    await mutation.run(params);
    return { status: 202 };
  } catch (error) {
    return refusedBy(error);
  }
}
