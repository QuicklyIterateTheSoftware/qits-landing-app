import { payloadField, type WithPayload } from '$core/events/refresh-on';

/**
 * qits-orchestrator's event about its process runs on qits-events (qits-2472): a run opened
 * (`ProcessRunChanged`, `RUNNING`) or ended (`SUCCEEDED`, `FAILED`, `INTERRUPTED`). Its payload
 * names the process (`kind`) and the run (`runId`). Its `runId` is an orchestrator run, not the CI
 * run `PayloadIds.runId` stands for, so each field is read by name (`payloadField`).
 *
 * No event tells of a step (qits-5566): steps are progress, read from qits-orchestrator while a
 * person watches the run ({@link PROCESS_RUN_POLL_MS}).
 */
export const PROCESS_RUN_EVENTS = ['ProcessRunChanged'] as const;

/** How often the process page reads the run it shows again while that run is `RUNNING`. */
export const PROCESS_RUN_POLL_MS = 5_000;

/** Whether a process run event is about a run of the process `kind` (its payload's `kind`). */
export function ofProcess(event: WithPayload, kind: string | undefined): boolean {
  const named = payloadField(event, 'kind');
  return !!named && named === kind;
}

/** Whether a process run event is about the run `runId` (its payload's `runId`). */
export function ofRun(event: WithPayload, runId: string | undefined): boolean {
  const named = payloadField(event, 'runId');
  return !!named && named === runId;
}
