import { exit, outcomes } from '@qits/angular';

/**
 * A component's userflow traces page (qits-3318), `projects/:slug/components/:repo/userflows/traces`,
 * as the repository's Docs page (its Userflows section) and the UI builder link it: one
 * declaration for both (`open-userflow-traces` `traces`), so either place shows the trigger and its
 * spec follows it. Call it from a field initializer (an injection context).
 */
export function userflowTracesOutcomes() {
  return outcomes('open-userflow-traces', {
    traces: exit('projects/:slug/components/:repo/userflows/traces'),
  });
}
