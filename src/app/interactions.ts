/**
 * The app's UI interactions: what a visitor does that makes this app call a backend, or that only
 * navigates (epic qits-2000).
 *
 * An interaction that only navigates names no pact: its slug is what the page's `outcomes()`
 * declare and what the trigger marks (`data-qits-outcome`) name, never a
 * `qits-trigger.interaction`.
 *
 * Each key is a stable slug, unique within the app. Pacts name the slug in
 * `comments.references.qits-trigger.interaction`, and diagrams name it too. Never reuse a slug for
 * a different interaction. If an interaction goes away, retire its slug with it.
 *
 * The value is a one-line title, for people.
 */
export const INTERACTIONS = {
  /**
   * `project-picker.page.ts` and `selected-project.ts` via `PROJECT_LIST` (qits-2146): the picker's
   * list, and the list `SelectedProject` finds the URL's project in.
   */
  'list-projects': 'The project picker lists every project',
  /**
   * `project.page.ts` and `project-setup.page.ts` via `PROJECT_DETAIL` (qits-2146): the open
   * project, by the id the list gives its slug.
   */
  'open-project': 'Opening a project fetches its detail',
  /**
   * `project-card.ts` via `PROJECT_CARD_REPOSITORIES` (qits-2146): each card counts the project's
   * components from its live repositories.
   */
  'show-project-repositories': 'A project card shows how many components the project has',
  /**
   * `project-repositories.page.ts` via `PROJECT_REPOSITORIES` (qits-2146): the Repositories page
   * lists the open project's repositories.
   */
  'show-project-repositories-tree':
    'The Repositories page shows the project’s repositories in the wrapper’s directory tree',
  /**
   * `project-repositories.page.ts` via `BACKUP_SYNC` (qits-2146): when the backup sign-in
   * terminal ends, the page nudges every repository's backup (qits-1268).
   */
  'sync-backups-after-sign-in':
    'Ending the backup sign-in on the Repositories page schedules every repository’s backup',
  /**
   * `project-setup.page.ts` via `BACKUP_SYNC` (qits-3087): Sync backups on Setup schedules every
   * repository's backup and says how many.
   */
  'sync-backups': 'Sync backups on Setup schedules every repository’s backup',
  /**
   * `backup-address.ts` via `BACKUP_ADDRESS` (qits-5776): Setup says where the project's wrapper is
   * backed up, and who decided that.
   */
  'show-backup-address': 'Setup says where the project’s wrapper is backed up',
  /**
   * `backup-address.ts` via `SET_BACKUP_ADDRESS` without `confirm` (qits-5776): Check lists what an
   * address would copy; nothing is changed.
   */
  'preview-backup-address': 'Check on a backup address lists the repositories it would copy',
  /** `backup-address.ts` via `SET_BACKUP_ADDRESS` with `confirm` (qits-5776). */
  'set-backup-address': 'Confirming a backup address sets it and copies the listed repositories',
  /** `backup-address.ts` via `REMOVE_BACKUP_ADDRESS` without `confirm` (qits-5776). */
  'preview-backup-removal': 'Stop the copies lists the repositories whose copies would end',
  /** `backup-address.ts` via `REMOVE_BACKUP_ADDRESS` with `confirm` (qits-5776). */
  'remove-backup-address': 'Confirming Stop the copies ends the project’s backups',
  /**
   * `project-setup.page.ts` via `SETUP_REPOSITORIES` (qits-3087): Setup lists the project's
   * repositories its wrapper does not name.
   */
  'show-undeclared-repositories': 'Setup lists the repositories the wrapper does not name',
  /**
   * `project-setup.page.ts` via `DELETE_REPOSITORY` (qits-3087): Delete, pressed twice, on a
   * repository the wrapper does not name deletes it, its bare repository on the git host too.
   */
  'delete-undeclared-repository':
    'Delete on a repository the wrapper does not name deletes it, on the git host too',
  /**
   * `project-card.ts` via `PROJECT_CARD_WORK` (qits-2146): each card counts the project's work
   * from its REFINED items (`status=REFINED`, qits-5108).
   */
  'show-project-work': 'A project card shows how much work the project has',
  /**
   * The work section's pages (`routes/work/`) via `SelectedWork` (`PROJECT_WORK`,
   * qits-2146): they lay the project's work out on the board, the backlog, Acceptance and the
   * archive, nested, each item with the needs it has not met yet (epic qits-1899). This is the whole
   * list, unfiltered: since qits-5108 only the Archive and a page of an item the open reads do not
   * hold (`show-open-work`) read it.
   */
  'show-project-work-board': 'The Work page shows the project’s work on a board, nested',
  /**
   * The work section's pages and the agent pages via `SelectedWork` (`PROJECT_WORK` narrowed by
   * `OPEN_WORK_QUERIES`, qits-5108): the project's work outside the Archive, read as four narrow
   * lists in place of the whole one: the items not yet VERIFIED (`active=true`), the VERIFIED ones,
   * and the DONE features and tasks an open epic still shows.
   */
  'show-open-work': 'The work pages show the project’s work that is not closed yet',
  /**
   * `shell.layout.ts` via `AllOpenIssues` (`OPEN_ISSUES` with `archetype=ISSUE&status=OPEN`,
   * qits-5417): the banner's desk icon counts the OPEN issues of all projects on its red badge
   * (qits-2976).
   */
  'show-open-issue-count': 'The desk icon counts the open issues of all projects',
  /**
   * `wrapper-closing.ts` via `WrapperClosings` (`WRAPPER_CLOSINGS`, qits-2146): a VERIFIED ticket's
   * line, in the lists and on its page, says how its wrapper closing stands (qits-1873).
   */
  'show-wrapper-closings': 'A verified ticket says how its wrapper release request will close it',
  /**
   * `epic-list-item.ts` via `WorkMoves` (`MOVE_WORK`, qits-2146): the finish button on a VERIFIED
   * epic in Acceptance moves it to DONE. A ticket has no such button: qits-projects-service refuses
   * any caller's move of a TICKET to DONE (qits-150), and the platform sets it itself.
   */
  'finish-epic': 'The finish button marks a verified epic done',
  /**
   * `work-item.page.ts` via `Archetypes` (`WORK_ARCHETYPES`, qits-2146): the work item page reads
   * the archetype registry, which says the moves its actions offer and the phases.
   */
  'show-work-item-actions': 'The work item page offers the moves and phases the registry serves',
  /**
   * `work-item.page.ts` via `WORK_DETAIL`, `WORK_COMMENTS`, `WORK_DOSSIER` and
   * `WORK_DOSSIER_ASSETS` (qits-2146): the work item page reads the item, its comments and its
   * dossier (an epic's pages and figures, a ticket's pages).
   */
  'show-work-item': 'The work item page shows the item’s description, dossier and comments',
  /**
   * `work-comments.ts` via `ADD_WORK_COMMENT` (qits-2146): Comment under the item's thread. The
   * Desk's open issues write the same comment through `ADD_WORK_COMMENT` (`open-issues.ts`,
   * qits-2146).
   */
  'comment-on-work-item': 'Comment on the work item page adds a comment to the item’s thread',
  /** `work-comments.ts` via `EDIT_WORK_COMMENT` (qits-2146): Save on a comment being edited. */
  'edit-comment': 'Save on an edited comment rewrites its text',
  /**
   * `image-paste.ts` (`uiImagePaste`) via `ADD_IMAGE` (qits-5210): an image pasted into a comment
   * box (a work item's comment or its edit, a release request thread's start, reply or edit) is
   * stored for the project, and its Markdown takes the place of the upload's placeholder.
   */
  'attach-pasted-image': 'Pasting an image into a comment box attaches it to the comment',
  /**
   * `work-item.page.ts` via `WORK_ATTACHMENTS` (qits-5882): the work item page lists the item's
   * file attachments (metadata only).
   */
  'show-work-attachments': 'The work item page lists the item’s file attachments',
  /**
   * `work-attachments.ts` via `ADD_WORK_ATTACHMENT` (qits-5882): picking a file on a work item's
   * page uploads it as an attachment.
   */
  'add-work-attachment': 'Adding a file on a work item’s page attaches it to the item',
  /**
   * `work-attachments.ts` via `DELETE_WORK_ATTACHMENT` (qits-5882): Delete, pressed twice, removes
   * an attachment from the work item.
   */
  'delete-work-attachment': 'Delete on a work item’s attachment removes it',
  /**
   * `work-item.page.ts` via `WorkMoves` (`MOVE_WORK`, qits-2146): a Status action (Mark …, Skip to
   * …, Back to …, Drop, Reopen). The Desk's Resolve sends the same move through `MOVE_WORK`
   * (`open-issues.ts`, qits-2146).
   */
  'move-work-item': 'A status action on the work item page moves the item',
  /**
   * `work-item.page.ts` via `app-work-drop` (`WorkMoves.drop`, `MOVE_WORK`): Confirm drop on the
   * Drop form sends the move with its outcome (and, where the outcome needs one, its reference) —
   * qits-248.
   */
  'drop-work-item': 'Confirm drop on the work item page moves the item to DROPPED with its outcome',
  /**
   * `work-block.ts` via `BLOCK_WORK` (qits-3087): Block on the work item page, with what is in the
   * way (required), or Unblock, with an optional note.
   */
  'block-work-item': 'Block or Unblock on the work item page says whether its phase can go on',
  /**
   * `work-edit.ts` via `EDIT_WORK` (qits-3087): Save on the Edit form sends the changed fields
   * (title, description, a ticket's impetus and type, an assignee) as a merge patch.
   */
  'edit-work-item': 'Save on the work item page’s Edit form changes the item’s fields',
  /**
   * `work-reshape.ts` via `RESHAPE_SOURCE` and `RESHAPE_WORK` (qits-3087): Reshape reads the item
   * whole, then restates it as another archetype or under another parent.
   */
  'reshape-work-item': 'Reshape on the work item page makes the item another archetype or moves it',
  /**
   * `work-item.page.ts` via `SUPERSEDE_WORK` (qits-3087): Supersede, pressed twice, drops an epic
   * and spawns its successor draft.
   */
  'supersede-work-item': 'Supersede on an epic drops it and spawns its successor draft',
  /**
   * `work-item.page.ts` via `RESERVE_WORK` (qits-3087): Reserve for a person, or Unreserve, tags
   * the item so no agent is dispatched onto it.
   */
  'reserve-work-item': 'Reserve for a person on the work item page keeps agents off the item',
  /**
   * `work-item.page.ts` via `DELETE_WORK` (qits-3087): Delete, pressed twice, removes a ticket.
   */
  'delete-work-item': 'Delete on a ticket’s page removes the ticket',
  /** `work-comments.ts` via `DELETE_WORK_COMMENT` (qits-3087): Delete, pressed twice, on a comment. */
  'delete-work-comment': 'Delete on a comment removes it from the item’s thread',
  /** `work-dossier.ts` via `ADD_DOSSIER_PAGE` (qits-3087): Add page on a ticket's dossier. */
  'add-dossier-page': 'Add page on a ticket’s dossier adds a page',
  /** `work-dossier.ts` via `EDIT_DOSSIER_PAGE` (qits-3087): Save on a dossier page being edited. */
  'edit-dossier-page': 'Save on a dossier page rewrites its title or body',
  /** `work-dossier.ts` via `MOVE_DOSSIER_PAGE` (qits-3087): Up or Down on a dossier page. */
  'move-dossier-page': 'Up or Down on a dossier page moves it in the dossier',
  /** `work-dossier.ts` via `DELETE_DOSSIER_PAGE` (qits-3087): Delete, pressed twice, on a page. */
  'delete-dossier-page': 'Delete on a dossier page removes it',
  /**
   * `work-schedule.page.ts` via `WorkCriteriaReads` (`WORK_CRITERIA`, qits-2146): the Schedule tab
   * reads each listed epic's and ticket's acceptance criteria.
   */
  'show-schedule-criteria': 'The Schedule tab shows each item’s acceptance criteria',
  /**
   * `work-schedule.page.ts` via `WorkMoves` (`MOVE_WORK`): "Schedule" moves the ticked REFINED
   * epics and tickets to READY_FOR_DEV, with the viewer's session (a person's approval).
   */
  'schedule-work': 'Schedule on the Schedule tab marks the ticked work ready for dev',
  /** `work-schedule.page.ts`: "Unschedule" moves a READY_FOR_DEV epic or ticket back to REFINED. */
  'unschedule-work': 'Unschedule on the Schedule tab takes scheduled work back to refined',
  /**
   * `work-orphaned.page.ts` via `ORPHANED_WORK` (qits-5036): the Orphaned tab lists the open
   * project's work whose holder is gone.
   */
  'show-orphaned-work': 'The Orphaned tab lists the work whose holder is gone',
  /**
   * `agents-workers.page.ts` via `WORK_QUEUE` (qits-5552): the queue's settings, and what its last pass
   * saw and did.
   */
  'show-work-queue': 'The Workers page shows the queue that gives work to the workers',
  /** `queue-settings.ts` via `WORK_QUEUE_SET` (qits-5552): Save sends what was changed. */
  'set-work-queue':
    'Saving the settings on the Workers page turns the queue off, on or to the trial, and chooses the harnesses of new workers',
  /** `agents-workers.page.ts` via `WORKER_LIST` (qits-5552): the workers with their open tickets. */
  'show-workers': 'The Workers page lists the platform’s workers and what each one holds',
  /** `agents-workers.page.ts` via `WORKER_CREATE` (qits-5552): one request key for each press. */
  'create-worker': 'New worker on the Workers page makes one, with the queue on or off',
  /** `worker-entry.ts` via `WORKER_END` (qits-5552): Decommission, or the end by force. */
  'end-worker': 'Decommission on the Workers tab ends a worker and frees its tickets',
  /** `worker-entry.ts` via `WORKER_TRANSITION` (qits-5993): Switch harness. */
  'transition-worker':
    'Switch harness on the Workers tab transitions a worker to another harness and moves its open tickets',
  /** `adhoc-actions.ts` (qits-5993): link from a transitioned ad-hoc agent to its replacement. */
  'open-replacement-agent': 'Replacement agent link opens the replacement ad-hoc agent',
  /**
   * `lines-of-code.ts` via `LOC_LIST` (qits-2146), once a card's languages first open: every
   * card's lines of code, one request.
   */
  'show-project-loc': 'The project cards show how many lines of code each project has',
  /**
   * `release-menu.ts`: the top bar's lightning menu, shown across root navigation (all projects,
   * qits-6087) and scoped on `/projects/:slug`, `/work`, and `/releases` (hidden only on an unknown
   * project slug) — read when the shell opens and again when the live stream or domain events say
   * its requests changed. The menu, the sidebar's Releases entry and the Release Requests page
   * share the one request, `ProjectReleaseRequests`' `PROJECT_RELEASE_REQUESTS` (qits-2146), whose
   * operations pact spec binds it.
   */
  'open-release-requests': 'Opening the release menu lists pending release requests',
  /**
   * `release-requests.page.ts` via `ProjectReleaseRequests` (`PROJECT_RELEASE_REQUESTS`,
   * qits-2146): the Release Requests page lists every request of the open project qits-projects
   * answers (the open ones and the last finalized ones).
   */
  'show-project-release-requests':
    'The Release Requests page lists the project’s open and recently finalized release requests',
  /**
   * `desk.page.ts` via `DESK_TRIGGER_MESSAGES` (qits-2146): the Desk page lists the delivery
   * desk's trigger messages, newest first.
   */
  'show-project-desk': 'The Desk page lists the delivery desk’s trigger messages, newest first',
  /**
   * `desk-conversation.ts` via `DESK_CONVERSATION` (qits-5859): the harness, the conversation and the
   * state of the desk, and what a new one waits for; read again every few seconds while one waits.
   */
  'show-desk-conversation': 'The Desk page shows what the desk runs and what a new desk waits for',
  /** `desk-conversation.ts` via `DESK_HARNESS_CHOOSE` (qits-5859): it ends nothing. */
  'choose-desk-harness': 'Choosing a harness on the Desk page sets what the next new desk runs',
  /** `desk-conversation.ts` via `DESK_CONVERSATION_NEW` (qits-5859): at once with `force`. */
  'start-new-desk':
    'New desk on the Desk page replaces the desk’s conversation once nothing is interrupted, New desk now at once',
  /** `desk-conversation.ts` via `DESK_CONVERSATION_KEEP` (qits-5859). */
  'keep-desk': 'Keep this desk on the Desk page takes the request for a new one back',
  /**
   * `observability-logs.page.ts` via `TELEMETRY_SOURCES` (qits-2313): the Observability section's
   * source picker lists the telemetry buffer's platform services, with counts and reach.
   */
  'show-telemetry-sources':
    'The Observability section lists the platform services the telemetry buffer holds records of',
  /**
   * `observability-logs.page.ts` via `TELEMETRY_LOGS` (qits-2313, qits-2534): the Logs page shows
   * the buffered log lines, every source merged unless an old link names one, narrowed by service,
   * level, body text, age and trace, newest first.
   */
  'show-telemetry-logs': 'The Logs page shows the buffered log lines, newest first',
  /**
   * `observability-errors.page.ts` via `LIST_ERROR_ISSUES` (qits-2538): the Errors page lists the
   * stored error issues, OPEN by default, DISMISSED or all, narrowed by service.
   */
  'show-telemetry-errors':
    'The Errors page lists the stored error issues, the open ones by default',
  /**
   * `observability-errors.page.ts` (qits-2538): a row of the Errors page opens its issue's page.
   * `observability-error.page.ts` reads it via `GET_ERROR_ISSUE`.
   */
  'open-error-issue': 'An error issue’s row on the Errors page opens the issue’s page',
  /**
   * `observability-error.page.ts` via `DISMISS_ERROR_ISSUE` (qits-2538): Dismiss on an OPEN
   * issue's page dismisses it; a later occurrence opens it again as a regression.
   */
  'dismiss-error-issue': 'Dismiss on an open error issue’s page dismisses the issue',
  /**
   * `observability-error.page.ts` (qits-2538, qits-2537): Show log lines opens the Logs page at
   * the issue's fingerprint from ERROR up, so occurrences with no trace still show. The Logs page
   * reads them via `TELEMETRY_LOGS` (`fingerprint`).
   */
  'open-error-issue-logs': 'Show log lines on an error issue opens the Logs page at its lines',
  /**
   * `observability-error.page.ts` (qits-2538): Open trace opens the trace page at the issue's
   * sample trace. Navigates only, and names no pact.
   */
  'open-error-issue-trace': 'Open trace on an error issue opens its sample trace’s page',
  /**
   * `observability-logs.page.ts` (qits-2538, qits-2537): a line's issue link (its
   * `qits.error.fingerprint` attribute) opens that error issue's page. Navigates only, and names
   * no pact.
   */
  'open-log-error-issue': 'The issue link on a log line opens that error issue’s page',
  /**
   * `observability-error.page.ts` via `ERROR_ISSUE_TICKETS` (qits-2538): an error issue's page
   * lists the tickets made from it, the open project's work filtered by the issue's fingerprint.
   */
  'show-error-issue-tickets': 'An error issue’s page lists the tickets made from it',
  /**
   * `observability-error.page.ts` (qits-2538): a ticket in an error issue's Tickets list opens the
   * ticket's page. Navigates only, and names no pact.
   */
  'open-error-issue-ticket': 'A ticket listed on an error issue’s page opens the ticket’s page',
  /**
   * `observability-error.page.ts` (qits-2538): Make ticket opens the work create form as a new bug
   * ticket, filled from the issue and naming it as the ticket's `errorIssue` (query params). The
   * form's Create sends it (`create-work-item`). Navigates only, and names no pact.
   */
  'make-ticket-from-error-issue':
    'Make ticket on an error issue opens the work form, filled from it',
  /**
   * `ticket-detail.ts` (qits-2538): a ticket's "Made from error issue" link opens the error issue's
   * page. Navigates only, and names no pact.
   */
  'open-ticket-error-issue': 'A ticket’s “Made from error issue” link opens the issue’s page',
  /**
   * `work-create.page.ts` (qits-2538): the "Made from error issue" link on the work create form
   * opens the issue's page. Navigates only, and names no pact.
   */
  'open-work-form-error-issue':
    'The work form’s “Made from error issue” link opens the issue’s page',
  /**
   * `observability-metrics.page.ts` via `TELEMETRY_METRICS` (qits-2340): the Metrics page shows the
   * chosen source's buffered metric series, the latest value of each, one card per metric name.
   */
  'show-telemetry-metrics':
    'The Metrics page shows the latest value of each of a source’s buffered metric series',
  /**
   * `observability-metrics.page.ts` via `TELEMETRY_METRIC_SERIES` (qits-3215): History on a metric's
   * card graphs each of its series over the points the buffer keeps, oldest first.
   */
  'show-metric-history': 'History on a metric’s card graphs its series over the buffered points',
  /**
   * `observability-metrics.page.ts` via `DEPLOYED_APPLICATIONS` and `PROJECT_REPOSITORY_NAMES`
   * (qits-4269): a pie whose series name an application finds the project's repository that builds
   * it, to link the slice's application.
   */
  'link-metric-application':
    'A metric pie whose series name an application finds the repository that builds it',
  /**
   * `metric-pie.ts` (qits-4269): a pie slice's application opens the page of the repository that
   * builds it. Navigates only, and names no pact.
   */
  'open-metric-application':
    'A metric pie slice’s application opens the page of the repository that builds it',
  /**
   * `observability-rules.page.ts` via `METRIC_RULES` (qits-3215): the Rules page, the Observability
   * section's landing, lists the project's metric rules with their states, what is not OK first.
   */
  'show-metric-rules': 'The Rules page lists the project’s metric rules, what is not OK first',
  /**
   * `observability-rules.page.ts` (qits-3215): a rule's row opens the rule's page.
   * `observability-rule.page.ts` reads it via `METRIC_RULE`: its definition, its value over time
   * and its transitions.
   */
  'open-metric-rule': 'A rule’s row on the Rules page opens the rule’s page',
  /**
   * `observability-rule.page.ts` (qits-3215): the rule's open issue (the ISSUE qits-observability
   * opened when it went CRIT) opens that work item's page. Navigates only, and names no pact.
   */
  'open-metric-rule-issue': 'The open issue on a rule’s page opens that work item’s page',
  /**
   * `observability-memory.page.ts` via `MEMORY_REPORT` (qits-3830): the Memory page shows each
   * service's peak container memory over a window against its limit, its OOM kills and limit hits,
   * per version too.
   */
  'show-memory-report':
    'The Memory page shows each service’s peak memory against its limit, OOM kills and limit hits',
  /**
   * `container-use.ts` via `CONTAINER_USAGE` (nodes-146): the pages of a deployment request, a
   * workspace and an agent show what the containers of that deployment or workspace use now.
   */
  'show-container-use':
    'A deployment’s, workspace’s or agent’s page shows what its containers use now',
  /**
   * `memory-limits-card.ts` via `MEMORY_LIMITS_READ` (qits-3831): a repository's page shows, for
   * each application it deploys, the limit, the ten-day working-set peak, the headroom and what
   * qits-maintenance's memory-limit rule decides, and why.
   */
  'show-repository-memory':
    'A repository’s Memory card shows each service’s limit, ten-day peak, headroom and decision',
  /**
   * `memory-limits-card.ts` (qits-3831): the Memory card's heading opens the project's Memory page
   * (`page`), and each service's card opens it narrowed to that service (`service`, `?service=`).
   * Navigates only, and names no pact.
   */
  'open-repository-memory': 'The Memory card opens the project’s Memory page, whole or per service',
  /**
   * `observability-traces.page.ts` via `TELEMETRY_TRACES` (qits-2342): the Traces page shows the
   * chosen source's buffered traces, grouped by path or one row each, newest or slowest first.
   */
  'show-telemetry-traces': 'The Traces page shows a source’s buffered traces, grouped by path',
  /**
   * `observability-trace.page.ts` via `TELEMETRY_TRACE` (qits-2343): the trace page shows one
   * trace of a source as a waterfall, a chosen span's detail and the trace's correlated logs; via
   * `TELEMETRY_STORE`, after a trace answered no spans, whether the buffer ever evicted any.
   */
  'show-telemetry-trace':
    'The trace page shows a trace’s buffered spans as a waterfall, with its correlated logs',
  /**
   * `observability-traces.page.ts` (a trace row's id) (qits-2343) and `observability-logs.page.ts` (a line's trace id, at the
   * line's own source, qits-2535): a trace id opens the trace page. Navigates only, and names no
   * pact.
   */
  'open-telemetry-trace': 'A trace id on an Observability page opens that trace’s page',
  /**
   * `observability-trace.page.ts` (qits-2343, qits-2536): the trace page opened without a source
   * reads nothing and points to the Traces page, where a source is chosen. Navigates only, and
   * names no pact.
   */
  'open-telemetry-traces': 'The trace page without a source opens the Traces page',
  /**
   * `observability-trace.page.ts` (qits-2535): the trace page's Logs links open the Logs page
   * narrowed to the trace id, every source merged. Navigates only, and names no pact.
   */
  'open-telemetry-trace-logs': 'A trace’s Logs link opens the Logs page at that trace’s lines',
  /**
   * `deployment-requests.page.ts` via `PROJECT_DEPLOYMENT_REQUESTS` (qits-2315): the Deployments
   * section's Requests page lists the open project's deployment requests, pending and completed.
   */
  'show-project-deployment-requests':
    'The Deployment requests page lists the project’s deployment requests, pending and completed',
  /**
   * `deployment-request.page.ts` via `DEPLOYMENT_REQUEST` and `TIER_DEPLOYMENTS` (qits-2322): a
   * deployment request's page reads the request and its deployment, and the tier's deployments (is
   * its version what the tier runs).
   */
  'show-deployment-request':
    'A deployment request’s page shows the request, its deployment and how far its version got',
  /**
   * `deployment-request.page.ts` via `APPROVE_DEPLOYMENT_REQUEST` (qits-2322): Approve on a
   * request held for a manual deployment queues its deployment.
   */
  'approve-deployment-request': 'Approve on a held deployment request queues its deployment',
  /**
   * `deployment-request.page.ts` via `DECLINE_DEPLOYMENT_REQUEST` (qits-2322): Decline, with an
   * optional note, on a request held for a manual deployment; final, the release request ends
   * WITHDRAWN.
   */
  'decline-deployment-request': 'Decline on a held deployment request deploys nothing, for good',
  /**
   * `deployment-auto-start.ts` via `SET_AUTO_RESOLVE` (qits-5209): the form on a held deployment
   * request's page says what it waits for, a release request or a toggle's value, before it starts by
   * itself.
   */
  'set-auto-resolve':
    'The form on a held deployment request sets when the deployment starts by itself',
  /**
   * `deployment-auto-start.ts` via `REMOVE_AUTO_RESOLVE` (qits-5209): Remove on a held deployment
   * request that starts by itself; it stays held and waits for a person again.
   */
  'remove-auto-resolve': 'Remove on a held deployment request takes back that it starts by itself',
  /**
   * `deployment-auto-start.ts` (qits-5209): the release request or the toggle a held deployment
   * waits for opens its page. Navigates only, and names no pact.
   */
  'open-auto-resolve-condition':
    'What a held deployment waits for, a release request or a toggle, opens its page',
  /**
   * `deployment-requests.page.ts` (qits-2322): a row's Open on the Requests page opens that
   * request's page. Navigates only, and names no pact.
   */
  'open-deployment-request': 'Open on a deployment request’s row opens the request’s page',
  /**
   * `release-lifecycle.ts` (qits-2322): "the deployment" on a release request's deployment step
   * opens the deployment request's page. Navigates only, and names no pact.
   */
  'open-release-deployment-request':
    '“the deployment” on a release request’s lifecycle opens its deployment request’s page',
  /**
   * `deployment-request.page.ts` (qits-2322): "← Deployment requests" on a request's page goes back
   * to the list. Navigates only, and names no pact.
   */
  'leave-deployment-request': '“← Deployment requests” on a request’s page goes back to the list',
  /**
   * `deployment-container.ts` (qits-5769): a deployment's container opens the page of its service,
   * the Nodes UI's for one that nodes-control runs (`service`), else the old one under System
   * (`old`). Navigates only, and names no pact.
   */
  'open-deployment-container': 'A deployment’s container opens the page of its service',
  /**
   * `deployment-requests-by-release.page.ts` via `RELEASE_DEPLOYMENT_REQUESTS` (qits-2323): the
   * page of one release's deployment requests reads them, its variants' included.
   */
  'show-release-deployment-requests':
    'A release’s deployment requests page lists every request the release produced, variants too',
  /**
   * `deployment-requests-by-release.page.ts` (qits-2323): a release with exactly one deployment
   * request opens that request's page in its place. Navigates only, and names no pact.
   */
  'follow-release-deployment-request':
    'A release with one deployment request opens that request’s page in its place',
  /**
   * `deployment-requests-by-release.page.ts` (qits-2323): a row's Open on a release's deployment
   * requests opens that request's page. Navigates only, and names no pact.
   */
  'open-release-deployment-requests-row':
    'Open on a release’s deployment request row opens the request’s page',
  /**
   * `deployment-requests-by-release.page.ts` (qits-2323): "← Deployment requests" on a release's
   * deployment requests goes back to the list. Navigates only, and names no pact.
   */
  'leave-release-deployment-requests':
    '“← Deployment requests” on a release’s deployment requests goes back to the list',
  /**
   * `release-request.page.ts` (qits-2323): "The deployment of this release" opens the release's
   * deployment requests in this app. Navigates only, and names no pact.
   */
  'open-release-deployment-requests':
    '“The deployment of this release” on a release request opens its deployment requests',
  /**
   * `release-request.page.ts` via `RELEASE_REQUEST`, `RELEASE_COMMITS`,
   * `RELEASE_ARTIFACTS` and `APPROVAL_ELIGIBILITY` (qits-2146): a request's page reads the request,
   * the commits its fold brought in, once released what it published,
   * and what the viewer may approve.
   */
  'show-release-request': 'A release request’s page shows the request, its fold and its release',
  /**
   * `release-request-view.ts`: an image, npm or Maven package under "What it published" opens its
   * page below the request's repository, `projects/:slug/components/:repo/artifacts/:store/…`
   * (qits-3040; it was qits-artifacts' own explorer). Navigates only, and names no pact.
   */
  'open-release-artifact': 'A release request’s published artifact opens its page',
  /**
   * `commit-changes.ts` via `COMMIT_CHANGES` and `COMMIT_FILE_DIFF` (qits-2146): a commit under
   * "What this release folds in", opened: its changed files and one file's patch.
   */
  'show-commit-changes': 'Opening a commit on a release request shows the files it changed',
  /** `release-lane-header.ts` via `SET_SOURCE_PRIORITY`: a branch's priority select. */
  'set-release-source-priority': 'Choosing a branch’s priority on a release request sets it',
  /**
   * `release-approval-actions.ts` via `APPROVE_RELEASE`: Approve fold or Approve whole request in
   * the release request header, including pre-approval and SHA → REQUEST upgrade (qits-6100).
   */
  'approve-release-request': 'Approve on a release request signs its fold or whole request off',
  /**
   * `release-approval-actions.ts` via `REVOKE_RELEASE_APPROVAL`: clicking an active approval
   * button in the release request header revokes the standing approval (qits-6100).
   */
  'revoke-release-approval': 'Revoking an active approval on a release request takes it back',
  /** `release-approval.ts` via `DECLINE_RELEASE`: Decline on a request awaiting a person. */
  'decline-release-request': 'Decline on a release request refuses its fold',
  /** `release-lifecycle.ts` via `RERUN_PHASE`: run a failed or stuck phase again. */
  'rerun-release-phase': 'Running a release pipeline phase again on a release request',
  /** `release-automations.ts` via `RERUN_AUTOMATION`: Re-run on one automation. */
  'rerun-release-automation': 'Re-run on a release request’s automation dispatches it again',
  /** `release-automations.ts` via `WAIVE_AUTOMATIONS`: waive the gate for the fold. */
  'waive-release-automations': 'Waiving a release request’s automations gate for its fold',
  /**
   * `release-withdraw.ts` via `WITHDRAW_RELEASE`: Withdraw calls a release request off, on its page,
   * on the Release Requests page's rows and on a repository's release requests' rows (qits-3087).
   */
  'withdraw-release-request': 'Withdraw on a release request calls it off',
  /**
   * `release-relocate.ts` via `RELOCATE_RELEASE` (qits-3964): Move on a release request's page
   * sends the request to another node, named or the one with the most room, now or once the step
   * that runs ended.
   */
  'relocate-release-request': 'Move on a release request sends it to a node with room',
  /**
   * `release-deploy-hold.ts` via `SET_DEPLOY_HOLD` (qits-3087): the deploy hold on a release
   * request's page, switched on or off with an optional reason, before the request releases.
   */
  'set-release-deploy-hold':
    'The deploy hold switch on a release request makes its deployment manual, or not',
  /**
   * `release-lane-header.ts` via `MOVE_SOURCE`: Move to next request on a source branch (qits-1665)
   * takes it out of that request into the one queued after it, with a reason.
   */
  'move-release-request-source': 'Moving a source branch of a release request to the next request',
  /**
   * `upstream-override.ts` via `OVERRIDE_UPSTREAM`: Override on an upstream request still holding
   * a request's upstream-in-flight gate (epic qits-897) lets it start QA without waiting for it.
   */
  'override-release-upstream':
    'Override on a release request’s upstream hold lets it start QA without that upstream',
  /**
   * `release-changes.ts` via `RELEASE_CHANGES`, `RELEASE_FILE_DIFF`, `SUBMODULE_CHANGES` and
   * `SUBMODULE_FILE_DIFF` (qits-2146): the Changes tab lists the fold's changed files and shows one
   * file's diff; a submodule expands into its own commits and files.
   */
  'show-release-request-changes':
    'The Changes tab of a release request shows what its fold changed',
  /**
   * `release-builds.ts` via `RELEASE_BUILDS` (qits-3929): the Builds tab lists every fold the
   * request landed on, the current one first, with its verdict, release, phases and pipelines.
   */
  'show-release-request-builds':
    'The Builds tab of a release request lists each fold with its release and build attempts',
  /**
   * `release-tests.ts` via `TEST_REPORT` and `REPORT_TESTS` (qits-5226): the Tests tab of a release
   * request shows its test report's commit, figures against the released version, and every test.
   */
  'show-release-request-tests': 'The Tests tab of a release request shows its test report',
  /** `release-test.ts` via `REPORT_TEST` (qits-5226): an open test's message, stack and output. */
  'show-release-request-test': 'A test on a release request’s Tests tab opens to what it wrote',
  /**
   * `release-test-code.ts` via `REPOSITORY_TREE` and `REPOSITORY_FILE` (qits-5226): the code a
   * failed test failed at, at the report's commit.
   */
  'show-failed-test-code': 'An open failed test shows the code it failed at',
  /**
   * `release-test-code.ts`: a failed test's code opens on the Code page at the report's commit
   * (qits-5226). Navigates only, and names no pact.
   */
  'open-failed-test-code': 'A failed test’s code opens on the Code page',
  /**
   * `release-contracts.ts` via `CONTRACT_CHANGES` (qits-5227): the Reports tab of a release request
   * shows the pacts and provider states its fold adds, removes and changes.
   */
  'show-release-request-contracts':
    'The Reports tab of a release request shows what it changes of the contracts',
  /**
   * `release-entities.ts` via `RELEASE_CHANGES`, `REPOSITORY_FILE` and `REPOSITORY_TREE` (qits-5227):
   * the Reports tab of a release request shows the tables that differ between the descriptions in
   * `docs/database` at its base and at its fold.
   */
  'show-release-request-entities':
    'The Reports tab of a release request shows the database tables it changes',
  /**
   * `release-coverage.ts` via `CHANGED_COVERAGE` (qits-5227): the Reports tab of a release request
   * shows the changed lines no test ran, beside the coverage of its test report (`TEST_REPORT`).
   */
  'show-release-request-coverage':
    'The Reports tab of a release request shows the changed lines no test ran',
  /**
   * `release-usage.ts` via `RELEASE_USAGE` (qits-5539): the Reports tab of a release request shows
   * the CPU, disk and memory it used over time and by step, beside the rest of its node.
   */
  'show-release-request-usage':
    'The Reports tab of a release request shows what it used of its node',
  /**
   * `release-parity.ts` via `RELEASE_REQUEST_REPORTS` (qits-3721): the Reports tab of a release
   * request shows its fold's CLI/landing parity report, the delta against main (added, closed) and
   * the commit and ticket that introduced each entry.
   */
  'show-release-request-parity':
    'The Reports tab of a release request shows its feature parity report and delta',
  /**
   * `release-request-view.ts` via `RELEASE_THREADS` (qits-3668): the Comments and Changes tabs of a
   * release request read its review threads, which marks their comments read. The page reads them
   * while one of the two is open, and at no other time.
   */
  'show-release-request-threads': 'The Comments tab of a release request shows its review threads',
  /**
   * `release-thread-start.ts` via `START_RELEASE_THREAD` (qits-3668): Comment starts a review
   * thread, about the whole request or about lines of its fold.
   */
  'start-release-thread': 'Comment on a release request starts a review thread',
  /** `release-thread.ts` via `REPLY_RELEASE_THREAD` (qits-3668): Reply adds a comment to a thread. */
  'reply-release-thread': 'Reply in a release request’s review thread adds a comment',
  /**
   * `release-thread.ts`: Edit on one's own comment opens its text in a box. No request, and names no
   * pact (qits-3668).
   */
  'ask-edit-release-thread-comment': 'Edit on one’s own review comment opens it in a box',
  /** `release-thread.ts` via `EDIT_RELEASE_THREAD_COMMENT` (qits-3668): Save on an edited comment. */
  'edit-release-thread-comment': 'Save on an edited review comment stores its new text',
  /**
   * `release-thread.ts` via `RESOLVE_RELEASE_THREAD` (qits-3668): Resolve on a review thread, or
   * Reopen on a resolved one. An unresolved thread holds the request's approval back.
   */
  'resolve-release-thread': 'Resolve or Reopen on a release request’s review thread',
  /**
   * `repository-parity.page.ts` via `PROJECT_PARITY` (qits-3721): a repository's Feature parity
   * page lists every operation it makes that the other app does not, with status and actions.
   */
  'show-repository-parity':
    'The Feature parity page lists a repository’s parity entries with their actions',
  /**
   * `component-facts.ts` via `PROJECT_PARITY` (qits-3721): each Components tile counts its
   * repository's unmatched parity entries (`<n> unmatched`).
   */
  'show-component-parity': 'A Components tile shows how many parity entries are unmatched',
  /**
   * `repository-parity.page.ts` via `FILE_PARITY_TICKET_WRITE` (qits-3721): Add or Remove files a
   * ticket for the entry (or answers the one filed before) and shows it.
   */
  'file-parity-ticket': 'Add or Remove on a parity entry files a linked ticket',
  /**
   * `repository-parity.page.ts`: Ignore opens the reason field under the entry; Cancel closes it.
   * No request (qits-3721).
   */
  'ask-ignore-parity-entry': 'Ignore on a parity entry asks for a reason',
  /**
   * `repository-parity.page.ts` via `IGNORE_PARITY_ENTRY_WRITE` (qits-3721): the confirmed Ignore
   * commits the exclusion on a maintenance branch and names the release request shipping it, or
   * says why not (admins only, already ignored).
   */
  'ignore-parity-entry': 'The confirmed Ignore excludes a parity entry, with its reason',
  /**
   * `repository-parity.page.ts` and `release-parity.ts`: the ticket that introduced an entry, or
   * the ticket an action filed, opens its work item; an ignore's request opens that request.
   */
  'open-parity-work': 'A parity entry’s ticket or request opens it',
  /**
   * `release-changes.ts` via `RELEASE_DEPENDENCY_CHANGES` (qits-2913): choosing a manifest the
   * fold's dependency bumps moved shows each moved dependency, its two versions and the upstream
   * releases in between, instead of the text diff.
   */
  'show-release-request-dependencies':
    'The Changes tab shows the dependencies a bump moved, with the releases they bring',
  /**
   * `release-dependency-changes.ts`: Show the text diff shows a manifest's diff in place of its
   * dependency changes. The diff is read by the tab, and it names no pact (qits-4848).
   */
  'show-dependency-text-diff': 'Showing a manifest’s text diff instead of its dependency changes',
  /**
   * `release-lane-header.ts`: Move to next request asks for the reason first. No request, and names
   * no pact (qits-4848).
   */
  'ask-move-release-source': 'Move to next request asks why before it moves the branch',
  /**
   * `release-request-row.ts`: a row of the Release Requests page opens the request (its name, an
   * item's text), the request it is queued behind, the check that needs a person (the request's
   * page at that check's anchor), or the work item an item names. Navigates only, and names no
   * pact (epic qits-2000).
   */
  'open-listed-release-request':
    'A row on the Release Requests page opens the request, its queue, its check or its work item',
  /**
   * `release-request.page.ts`: a request's page opens the work item an item of its head names.
   * Navigates only, and names no pact (epic qits-2000).
   */
  'open-release-request-work': 'A release request’s page opens the work item it carries',
  /**
   * `release-request.page.ts`: "← Release requests" on a request's page goes back to the list.
   * Navigates only, and names no pact (epic qits-2000).
   */
  'leave-release-request': '“← Release requests” on a request’s page goes back to the list',
  /**
   * `release-request.page.ts`: a request's page opens another request: the one that superseded
   * it, the one it is queued behind or the one queued behind it, the requests a moved source left
   * and joined, and (`released-version.ts`, qits-5227) the one that released what its changes are
   * compared with. Navigates only, and names no pact (epic qits-2000).
   */
  'open-related-release-request':
    'A release request’s page opens the request superseding it, queued around it or a move’s ends',
  /**
   * `<qits-commit-message>` and `QitsWorkRefs` (`@qits/ui-components`) via `workBriefSource`: a
   * commit subject on a release request's Commits or Changes tab (qits-1897), and a work item's
   * text — its title (qits-5272), description, impetus, acceptance criteria and comments, and an
   * open issue's description on the Desk (qits-1898) — read the briefs of the work items they name,
   * of any project, and each id shows its status and title in a popover. The slug stays the one
   * qits-1897 recorded.
   */
  'show-commit-work-briefs':
    'A commit subject or a work item’s text shows the status and title of each work item it names',
  /**
   * `core/work/work-briefs.ts` (`QITS_WORK_LINK`, for `<qits-commit-message>` and the
   * `[qitsWorkRefs]` markdown): the link in a work reference's popover opens the item's page.
   * Navigates only, and names no pact (qits-2042).
   */
  'open-work-ref':
    'A work reference in a title, description, comment or commit subject opens the item’s page',
  /**
   * `ui/components/work-refs/release-request-ref.ts` (`<qits-rr-ref>`, qits-6104): the link in a
   * release request reference's popover opens the request's page when the caller supplies no exit
   * of its own. Navigates only, and names no pact.
   */
  'open-rr-ref': 'A release request reference popover opens the release request’s page',
  /**
   * `core/refs/ref-kinds.ts` (`RefKinds`, for `<qits-commit-message>` and the `[qitsWorkRefs]`
   * markdown): a release request, an idea, a repository, a workspace (via `<app-workspace-ref>`'s
   * popover link, qits-6106), a machine, a toggle, an ad-hoc agent or `@desk` named in a text
   * opens its page. Navigates only, and names no pact (qits-3668, qits-5272).
   */
  'open-text-ref':
    'A thing named in a text or commit subject, such as a release request, opens its page',
  /**
   * `core/refs/ref-kinds.ts` (`RefKinds`, qits-5272): the lists that say whether a word of a text
   * names something: repositories, active agents, machines and toggles, each read once, when a
   * text first holds a word that may be in it.
   */
  'find-text-references': 'A text is checked for the repositories, machines and others it names',
  /**
   * `ticket-card.ts`: a ticket's card on the board opens the ticket's page. Navigates only, and
   * names no pact (epic qits-2000).
   */
  'open-ticket-card': 'A ticket’s card on the board opens the ticket’s page',
  /**
   * `ticket-list-item.ts`: a ticket's card in a list (Backlog, the board stacked, Acceptance,
   * Archive) opens the ticket's page. Navigates only (epic qits-2000).
   */
  'open-ticket-list-item': 'A ticket’s card in a list opens the ticket’s page',
  /**
   * `epic-card.ts`: an epic's lane on the board opens the epic (its title, its id), a feature (its
   * row's title) or a task (its card). Navigates only (epic qits-2000).
   */
  'open-epic-card': 'An epic’s lane on the board opens the epic, one of its features or a task',
  /**
   * `epic-board.ts`: an epic's own board opens the epic (its bar's title and id), a feature (its
   * row's title) or a task (its card). Navigates only (epic qits-2000).
   */
  'open-epic-board': 'An epic’s own board opens the epic, one of its features or a task',
  /**
   * `epic-list-item.ts`: an epic's lane in a list opens the epic (its title, its id). Navigates only
   * (epic qits-2000).
   */
  'open-epic-list-item': 'An epic’s lane in a list opens the epic’s page',
  /**
   * `feature-list-row.ts`: a feature's row opens the feature (its title) or a task (its card).
   * Navigates only (epic qits-2000).
   */
  'open-feature-list-row': 'A feature’s row opens the feature or one of its tasks',
  /**
   * `work-ref.ts`: a work reference tag opens the item's page (`open`), and so does the id in its
   * preview (`openFromPreview`). Navigates only (epic qits-2000).
   */
  'open-work-ref-tag': 'A work reference tag, or the id in its preview, opens the item’s page',
  /**
   * `workspace-link.ts`: a work item's Workspace link leads to the item's agent address, which goes
   * on to its ACTIVE agent. Navigates only (epic qits-2000).
   */
  'open-item-workspace': 'A work item’s Workspace link leads to its agent',
  /**
   * `wrapper-closing.ts`: a VERIFIED ticket's closing line opens the wrapper release request it
   * names. Navigates only (epic qits-2000).
   */
  'open-closing-request': 'A verified ticket’s closing line opens its wrapper release request',
  /**
   * `work-inspiration.ts`: the work item page's "Inspired by" link opens the inspiring idea.
   * Navigates only (epic qits-2000).
   */
  'open-work-inspiration': 'The work item page’s “Inspired by” link opens the inspiring idea',
  /**
   * `work-given-up.ts` (qits-5025): the commit of a given-up branch on the work item page opens the
   * commit's page. Navigates only, and names no pact.
   */
  'open-given-up-commit': 'A given-up branch on the work item page opens its last commit',
  /**
   * `work-workspaces.ts`: a workspace in the work item page's list leads to the item's agent
   * address. Navigates only (epic qits-2000).
   */
  'open-workspace-agent': 'A workspace on the work item page leads to the item’s agent',
  /**
   * `work.layout.ts`: the work section's tabs, one exit each. Navigates only (epic qits-2000).
   */
  'switch-work-tab':
    'The work section’s tabs open Refinement, Schedule, In Progress, Acceptance, Archive or Orphaned',
  /**
   * `work-schedule.page.ts`: an item's title on the Schedule tab opens its page. Navigates only
   * (epic qits-2000).
   */
  'open-scheduled-item': 'An item’s title on the Schedule tab opens the item’s page',
  /**
   * `new-work-item.ts` (qits-5892): "New work item" above the work lists opens the create form of
   * the one chosen project, or of the one picked in its menu. Navigates only.
   */
  'open-work-create': '“New work item” above the work lists opens a project’s create form',
  /**
   * `missing-page-links.ts` (qits-5892): an address below a project that no page has links to
   * Work and Releases. Navigates only.
   */
  'leave-missing-page': 'The page of an address that does not exist leads to Work or Releases',
  /** `work-orphaned.page.ts`: an item on the Orphaned tab opens its page. Navigates only. */
  'open-orphaned-item': 'An item on the Orphaned tab opens the item’s page',
  /** `queue-items.ts`: a ticket on the Workers tab opens its page. Navigates only. */
  'open-queue-item': 'A ticket on the Workers tab opens the item’s page',
  /**
   * `work-agent.layout.ts`: the item's old agent address leaves, with no trigger, for its ACTIVE
   * agent's page on the same tab, or for the item's page when it has none. Navigates only (epic
   * qits-2000).
   */
  'follow-work-item-agent':
    'A work item’s old agent address leads on to its active agent or to the item',
  /**
   * `release-changes.ts` and `commit-changes.ts` via `RawImages` (`RAW_FILE`, qits-734,
   * qits-2146): a changed image, chosen on the Changes tab or in an opened commit, shows as the
   * image before and after. A screenshot baseline held as a store reference (`.baselines/….ref`,
   * qits-3013) reads its reference through `RAW_FILE` and its bytes through `BASELINE_BLOB`.
   */
  'show-changed-image': 'Choosing a changed image on a release request shows it as an image',
  /**
   * `notifications-menu.ts` via `RECENT_EVENTS_LIST` (qits-2146): the top bar's notifications
   * menu, on its first opening.
   */
  'open-notifications': 'Opening the notifications menu lists the platform’s newest domain events',
  /**
   * `artifacts-image.page.ts` via `ARTIFACT_IMAGE_TAGS`, `ARTIFACT_IMAGE_MANIFESTS` and
   * `ARTIFACT_IMAGES` (qits-2324): the image page reads the image's tags and manifests, and the
   * repository's images for the image's own counts and size. Refresh reads all three again.
   */
  'show-artifact-image': 'An image’s page lists its tags and manifests, under its counts and size',
  /**
   * `artifacts-image.page.ts`: the back link, and the link in a non-image store's note, open the repository's
   * Artifacts (qits-2324, below it since qits-2477). Navigates only, and names no pact.
   */
  'leave-artifact-image': 'An image’s page leads back to its repository',
  /**
   * `artifacts-image.page.ts`: shows the digests whole, or shortened again (qits-2324). Changes
   * the page only: no request, and names no pact.
   */
  'toggle-image-digests': 'An image’s page shows its digests whole or shortened',
  /**
   * `artifacts-maven-package.page.ts` via `ARTIFACT_MAVEN_VERSIONS` and `ARTIFACT_SBOM_VERSIONS`
   * (qits-2325): the maven package page reads the coordinate's versions and its stored SBOMs, in
   * parallel, and qits-maintenance's SBOM status per version (`MAINTENANCE_ARTIFACT_VERSIONS`,
   * qits-2490). Refresh reads all three again.
   */
  'show-maven-package': 'A coordinate’s page lists its versions, each with its SBOM',
  /**
   * `artifacts-maven-package.page.ts` (`app-sbom-cell`) via `ARTIFACT_SBOM` (qits-2325): a
   * version's Download reads its CycloneDX document and saves it as a file.
   */
  'download-maven-sbom': 'A coordinate’s page saves a version’s SBOM as a file',
  /**
   * `artifacts-maven-package.page.ts`: the back link, and the link in a non-maven store's note, open the repository's
   * Artifacts (qits-2325, below it since qits-2477). Navigates only, and names no pact.
   */
  'leave-maven-package': 'A coordinate’s page leads back to its repository',
  /**
   * `artifacts-daemon.page.ts` via `ARTIFACT_DAEMON_VERSIONS` (qits-2327): the daemon page lists
   * the daemon's published versions, newest first. Refresh reads them again.
   */
  'show-artifact-daemon': 'A daemon’s page lists its published versions, newest first',
  /**
   * `artifacts-daemon.page.ts`: the back link, and the link in a non-daemon store's note, open the repository's
   * Artifacts (qits-2327, below it since qits-2477). Navigates only, and names no pact.
   */
  'leave-artifact-daemon': 'A daemon’s page leads back to its repository',
  /**
   * `artifacts-daemon.page.ts` via `ARTIFACT_DAEMON_DOWNLOAD` (qits-2327): a version's button
   * fetches its bytes with the bearer (`getDaemon`, the daemon wire, no repository segment) and
   * saves them as `<daemon>-<version>`; the page stays.
   */
  'download-artifact-daemon': 'A daemon version downloads as a file',
  /**
   * `artifacts-docs-site.page.ts` via `ARTIFACT_DOCS_VERSIONS` (qits-2328): the docs site page
   * lists the site's published versions, newest first. Refresh reads them again.
   */
  'show-artifact-docs-site': 'A docs site’s page lists its published versions, newest first',
  /**
   * `artifacts-docs-site.page.ts`: the back link, and the link in a non-docs store's note, open the repository's
   * Artifacts (qits-2328, below it since qits-2477). Navigates only, and names no pact.
   */
  'leave-artifact-docs-site': 'A docs site’s page leads back to its repository',
  /**
   * `artifacts-docs-site.page.ts`: a version's Read link opens it in this app's docs reader, under
   * the page's repository (qits-3057). Navigates only, and names no pact.
   */
  'read-artifact-docs-version': 'A docs site version opens in the docs reader',
  /**
   * `artifacts-npm-package.page.ts` via `ARTIFACT_NPM_VERSIONS` and `ARTIFACT_SBOM_VERSIONS`
   * (qits-2326): the npm package page reads the package's versions and its stored SBOMs, in
   * parallel, and qits-maintenance's SBOM status per version (`MAINTENANCE_ARTIFACT_VERSIONS`,
   * qits-2490). Refresh reads all three again.
   */
  'show-npm-package': 'A package’s page lists its versions, each with its dist-tags and SBOM',
  /**
   * `sbom-status.ts` (`app-sbom-status`, on the npm and the maven package page) via
   * `MAINTENANCE_INGEST_SBOM` (qits-2490): a version's Re-read SBOM asks qits-maintenance to read
   * its SBOM again now; the page reads the statuses again after the 202.
   */
  'reread-artifact-sbom': 'A package’s page has maintenance read a version’s SBOM again',
  /**
   * `artifacts-npm-package.page.ts` (`app-sbom-cell`) via `ARTIFACT_SBOM` (qits-2326): a version's
   * Download reads its CycloneDX document and saves it as a file.
   */
  'download-npm-sbom': 'A package’s page saves a version’s SBOM as a file',
  /**
   * `artifacts-npm-package.page.ts`: the back link, and the link in a non-npm store's note, open the repository's
   * Artifacts (qits-2326, below it since qits-2477). Navigates only, and names no pact.
   */
  'leave-npm-package': 'A package’s page leads back to its repository',
  /**
   * `project-events.page.ts` via `PROJECT_EVENTS_LIST` (qits-2312): the Events page lists the open
   * project's newest events (`attr=projectid=…`, newest first, fifty at a time).
   */
  'show-project-events': 'The Events page lists the open project’s newest domain events',
  /**
   * `events.page.ts` via `PROJECT_EVENTS_LIST` (qits-2906): the root's Events page, with no
   * project open, lists the newest events across every project (`limit=20`, newest first).
   */
  'show-events': 'The root’s Events page lists the newest domain events across every project',
  /**
   * `project-events.page.ts` via `PROJECT_EVENTS_LIST` (qits-2312): choosing event types on the
   * Events page lists the project's events of those names only (`name=…`).
   */
  'filter-project-events': 'Choosing event types on the Events page narrows the list to them',
  /**
   * `project-events.page.ts` via `EVENT_NAMES` (qits-2312): the Events page's type filter offers
   * every stored event name.
   */
  'show-event-names': 'The Events page’s type filter offers every stored event name',
  /**
   * `project-events.page.ts`: a release request or a work item an event names opens its page;
   * `project-event.page.ts` (qits-2338): a release request the event names opens its page.
   * Navigates only, and names no pact (epic qits-2000).
   */
  'open-project-event-subject':
    'A release request or work item an event names on the Events page or its own page opens its page',
  /**
   * `project-events.page.ts` (qits-2338): a row's Open link opens the event's page. Navigates only,
   * and names no pact.
   */
  'open-project-event': 'An event on the Events page opens its own page',
  /**
   * `project-event.page.ts` via `PROJECT_EVENT` (qits-2338): an event's page reads the event by its
   * id; a 404 says there is no such event in the project.
   */
  'show-project-event': 'An event’s page shows the event, its facts and its payload',
  /**
   * `project-event.page.ts` via `PROJECT_EVENT` and `EVENT_CHILDREN` (qits-2338, `walkChain`):
   * an event's page walks its chain, up by `parentId` (`getEvent`, a 404 the chain's start) and
   * down from the start (`listEvents?parentId=`).
   */
  'walk-project-event-chain': 'An event’s page walks what caused it and what it caused',
  /**
   * `project-event.page.ts` (qits-2338): "← Events" (and "Back to Events" when there is no such
   * event) leads back to the project's Events page. Navigates only, and names no pact.
   */
  'leave-project-event': 'An event’s page leads back to the Events page',
  /**
   * `project-event.page.ts` (qits-2338): the event's cause, and another event of the project in
   * its chain, open that event's page. Navigates only, and names no pact.
   */
  'open-related-project-event': 'An event’s cause or an event of its chain opens that event’s page',
  /**
   * `repository-depends-on.page.ts` via `MAINTENANCE_REPOSITORY` (qits-2489, from qits-2334's
   * repository page): a repository's Depends on page reads it by its name with its pins and
   * transitives, again after `BUMP_EVENTS` naming it. Refresh reads it again. Its recent bumps are
   * gone (qits-4336): qits-maintenance's bump table is no longer written.
   */
  'show-repository-depends-on': 'A repository’s Depends on page shows its pins, behind ones first',
  /**
   * `repository-dependents.page.ts` via `MAINTENANCE_REPOSITORY_DEPENDENTS`,
   * `MAINTENANCE_REPOSITORY_DOWNSTREAM` and `MAINTENANCE_ADOPTION` (qits-2489, from qits-2334's
   * repository page): a repository's Dependents page reads who embeds what it publishes, its
   * downstream closure and, beside its releases (qits-projects' `REPOSITORY_RELEASE_REQUESTS`), how
   * far the newest one got. Refresh reads them all again.
   */
  'show-repository-dependents':
    'A repository’s Dependents page shows who embeds it, what is downstream and how far its newest release got',
  /**
   * `repository-dependents.page.ts`: a release in a repository's Releases opens its adoption page
   * under the repository (qits-2489). Navigates only, and names no pact.
   */
  'open-repository-adoption': 'A release on a repository’s Dependents page opens its adoption page',
  /**
   * `repository-links.ts` (`MaintenanceRepositoryLinks`, qits-2334, qits-2489): a repository name
   * on the adoption page (an adopter's card the inventory holds) and the Dependents page (a
   * dependent's, a downstream one's) opens that repository's Depends on page in the open project.
   * Navigates only, and names no pact.
   */
  'open-repository-depends-on': 'A repository name of a dependent opens its Depends on',
  /**
   * `repository-adoption.page.ts` via `MAINTENANCE_ADOPTION` (qits-2333): a release's adoption
   * page reads how far it got (`getAdoptionByRelease?repository=&version=`), every repository
   * downstream of it and whether it carries the release yet. Refresh reads it again, and so does
   * an `SCMRelease` or `SoftwareRelease`.
   */
  'show-adoption': 'A release’s adoption page draws every repository downstream and who carries it',
  /**
   * `release-request.page.ts`: “Adoption of this release” on a released request opens the
   * release's adoption page under its repository (qits-2333, qits-2489). Navigates only, and names
   * no pact.
   */
  'open-release-adoption':
    '“Adoption of this release” on a release request opens its adoption page',
  /**
   * `bumps-menu.ts` via `BUMP_STANDING_READ` (qits-2146, qits-4019): the top bar's bumps menu (a
   * lighthouse), on its first opening.
   */
  'open-version-bumps': 'Opening the bumps menu lists the platform’s owed version bumps',
  /**
   * `nodes-menu.ts` via `NODE_RESOURCES` (qits-3963, qits-5959): the top bar's nodes icon shows the
   * busiest machine's CPU, and its panel each machine's CPU, memory, storage and memory for
   * containers, read again every 15 s while the page is visible.
   */
  'show-nodes-usage': 'The nodes menu shows how busy each machine is',
  /**
   * `mirror-upstreams.page.ts` via `UPSTREAM_LIST` (qits-2357): the Mirror section's upstreams
   * page lists the image registries qits-mirror fronts, each with its namespace, cached images and
   * registration date. Refresh reads them again (no event announces a change).
   */
  'show-mirror-upstreams': 'The OCI upstreams page lists the registries the mirror fronts',
  /**
   * `toggles.page.ts` via `TOGGLE_LIST` (qits-2704): the Toggles page lists qits-toggles' declared
   * toggles, each with its description and its ordered rules in brief.
   */
  'show-toggles': 'The Toggles page lists the declared toggles and their rules',
  /**
   * `toggle.page.ts` via `TOGGLE_DETAIL` (qits-2704): a toggle's rule editor reads the toggle, its
   * ordered rules and the version a save names; an undeclared slug is said as such (404).
   */
  'show-toggle': 'A toggle’s rule editor reads the toggle and its ordered rules',
  /**
   * `toggle.page.ts` via `TOGGLE_RULES_SAVE` (qits-2704): Save sends the whole ordered list and the
   * version it was read at; a 400 names the rule at fault, a 403 needs qits:admin, qits:admin-agent
   * or qits:desk-admin, a 409 means someone else changed the rules first.
   */
  'save-toggle-rules': 'Saving a toggle’s rules replaces the whole ordered list',
  /**
   * `mirror-repository.page.ts` via `REPOSITORY_PACKAGES` (qits-2358): the Mirror section's
   * repository page shows one cache root's type, upstream and eviction rule, its packages and the
   * selected package's versions. Refresh reads them again (no event announces a change).
   */
  'show-mirror-repository': 'A cache root’s page lists what the mirror holds in it',
  /**
   * `mirror-repositories.page.ts` via `REPOSITORY_LIST` (qits-2471): the Mirror section's Caches
   * page lists every cache root qits-mirror holds, each with its type, upstream, eviction window
   * and registration date. Refresh reads them again (no event announces a change).
   */
  'show-mirror-repositories': 'The Caches page lists every cache root the mirror holds',
  /**
   * `mirror-repositories.page.ts`: a cache root's name opens its page (qits-2471). Navigates only,
   * and names no pact.
   */
  'open-mirror-repository': 'A cache root of the Caches list opens its page',
  /**
   * `mirror-repository.page.ts`: a package's name shows its versions (qits-2358), and which of our
   * releases embed it (`show-mirror-package-releases`, qits-2488).
   */
  'select-mirror-package': 'A cache root’s page shows the versions of the package chosen',
  /**
   * `package-releases.ts` via `MAINTENANCE_DEPENDENCIES` and `MAINTENANCE_DEPENDENTS` (qits-2488):
   * below a cached package's versions, the Mirror section's repository page lists which of our
   * released artifacts embed it, per version, and which repositories pin it.
   */
  'show-mirror-package-releases': 'A cached package lists which of our releases embed it',
  /**
   * `package-releases.ts`: an embedding artifact's name opens its page in the Artifacts section
   * (qits-2488). Navigates only, and names no pact.
   */
  'open-mirror-package-release': 'An embedding release of a cached package opens its artifact page',
  /**
   * `orchestrator-process.page.ts` via `PROCESS_LIST`, `PROCESS_RUNS` and `PROCESS_RUN` (qits-2359):
   * the Orchestrator section's process page shows the process, its latest runs and the shown run's
   * steps, the run read without bodies (`bodies=false`), for any process (gc; scan and sbom-check,
   * qits-2490). Refresh reads them again, qits-orchestrator's run events read them again
   * (qits-2472), and the run alone is read again every 5 s while it runs (qits-5566).
   */
  'show-orchestrator-process':
    'A process page shows the process, its latest runs and the shown run’s steps',
  /**
   * `orchestrator-process.page.ts`: a run's Started (or "Show the newest run") shows that run,
   * `?run=` in the URL (replaced, not pushed), read through `PROCESS_RUN` as
   * `show-orchestrator-process` reads it (qits-2359).
   */
  'open-orchestrator-run': 'A process page shows the run picked from its list',
  /**
   * `orchestrator-process.page.ts` via `PROCESS_RUN_STEP` (qits-2359): a step's card opens its call
   * below the board, `?step=` in the URL, reading that one step with its request body and response;
   * a second press closes it.
   */
  'open-orchestrator-step': 'A process page opens a step’s request and response, or closes it',
  /**
   * `system-backups.page.ts` via `BACKUP_OVERVIEW` (qits-6000): the System section's Backups page
   * lists every component's backup status and space usage largest-first, plus the shared-once
   * repository total and latest backup and restore-test runs.
   */
  'show-backups-overview':
    'The System Backups page shows platform backup space and every component’s backup status',
  /**
   * `component-backup-card.ts` via `COMPONENT_BACKUP` (qits-6000): a component's page shows what
   * is backed up, its retention copies, whether each setting is a default or declared, what is left
   * out with its reason, recent snapshots, and the last restore test.
   */
  'show-component-backup':
    'A component page shows its backup declaration, copies, space, and excluded items',
  /**
   * `component-backup-card.ts`: All backups on a component page opens the platform Backups
   * overview (`/system/backups`, qits-6000). Navigates only, and names no pact.
   */
  'open-repository-backups': 'All backups on a component page opens the platform Backups overview',
  /**
   * `system-backups.page.ts`: a component row on the platform Backups overview opens that
   * component's page (`projects/:slug/components/:repo`, qits-6000). Navigates only, and names no
   * pact.
   */
  'open-backup-component': 'A component on the Backups overview opens its component page',
  /**
   * `orchestrator-process.page.ts`: Run now's first press asks for the second, saying it is the
   * real run (gc's deletes), or that the process has no dry run (qits-2490); Not now takes it back.
   * No request (qits-2359).
   */
  'ask-orchestrator-run':
    'A process page’s Run now asks to be pressed again before it does the real work',
  /**
   * `orchestrator-process.page.ts` via `START_PROCESS_RUN` (qits-2359): the confirmed Run now
   * starts a real run (`{ dryRun: false }`) and shows it, or says why it did not start. The pact
   * holds a real start of scan and sbom-check ("no active scan run", "no active sbom-check run",
   * qits-2490); none of gc, whose real run the provider cannot make in its test.
   */
  'start-orchestrator-run': 'The confirmed Run now on a process page starts a run and shows it',
  /**
   * `orchestrator-process.page.ts` via `START_PROCESS_RUN` (qits-2359): Dry run starts a run that
   * deletes nothing (`{ dryRun: true }`) at once and shows it, or says why it did not start (a 409
   * while a run is active, in the service's words). Offered only for a process with a dry run
   * (`dryRunnable`, gc; qits-2490).
   */
  'start-orchestrator-dry-run': 'Dry run on a process page starts a dry run and shows it',
  /**
   * `system-signing-keys.page.ts` via `SIGNING_KEY` (qits-4182): the System section's Signing keys
   * page shows the platform's Android signing key, its fingerprint, source, created at and by, or
   * says there is none yet (a 404). Refresh, and a `SigningKeyCreated`, read it again.
   */
  'show-signing-key': 'The Signing keys page shows the Android signing key, or that there is none',
  /**
   * `system-signing-keys.page.ts`: Generate (offered only while no key exists) opens a dialog that
   * asks before a key is made; Cancel, Escape or the backdrop take it back. No request (qits-4182).
   */
  'ask-generate-signing-key':
    'Generate on the Signing keys page asks for a confirmation before it makes a key',
  /**
   * `system-signing-keys.page.ts` via `SIGNING_KEY_GENERATE` (qits-4182): the confirmed Generate
   * makes the key once and shows its fingerprint, or says why it did not (a missing sealing key, a
   * key stored already, a role that may not).
   */
  'generate-signing-key': 'The confirmed Generate makes the signing key and shows it',
  /**
   * `system-signing-keys.page.ts`: Export opens a dialog that asks for the fingerprint's first 8 hex
   * characters and says every export is recorded; Cancel, Escape or the backdrop close it. No
   * request (qits-4182).
   */
  'ask-export-signing-key':
    'Export on the Signing keys page asks for the fingerprint before it hands the key out',
  /**
   * `system-signing-keys.page.ts` via `SIGNING_KEY_EXPORT` (qits-4182): the confirmed Export sends
   * the stored fingerprint as `confirm`, saves the keystore and its password as two files, and
   * stays; a refusal (a missing sealing key, a role that may not) is said in the dialog.
   */
  'export-signing-key': 'The confirmed Export saves the signing key’s keystore and password',
  /**
   * `system-egress-secrets.page.ts` via `EGRESS_SECRETS` (qits-5777, qits-6076): the System
   * section's Egress secrets page lists every secret held by `qits-egress` — grant secrets,
   * managed harness OAuth logins, and OAuth client secrets — with status, expiry, open issue,
   * prefilled token link, management link, and single-statement CLI command — never a secret
   * value. Refresh, and a deployment going live or failing, read them again.
   */
  'show-egress-secrets':
    'The Egress secrets page lists every secret held by qits-egress with its status and management actions',
  /**
   * `system-egress-secrets.page.ts` via `TEST_EGRESS_SECRET_OP` (qits-5777): Test stored secret
   * probes the secret's adopted target with `stored: true` (admins and system only), showing the
   * result and refreshing the list, or saying why it was refused.
   */
  'test-egress-secret': 'Test stored secret probes an adopted egress secret at its upstream target',
  /**
   * `system-egress-secrets.page.ts` (qits-6076): a managed harness OAuth card's link opens Agent
   * configuration (`/agent-configuration`) for sign-in or renewal. Navigates only, and names no
   * pact.
   */
  'open-egress-secret-agent-configuration':
    'A managed harness OAuth card on Egress secrets opens Agent configuration for sign-in or renewal',
  /**
   * `system-targets.page.ts` via `TARGET_ROWS` (qits-2351): the System section's Targets page lists
   * qits-system's execution targets, each with its connection, quarantine, slots, sign-ins, last
   * health check and memory. Refresh, a target event (`TARGET_EVENTS`, `TargetDeleted`,
   * `TargetOomKilled`) and the clock, every 5 s, read them again.
   */
  'show-targets': 'The Targets page lists the execution targets with their slots and sign-ins',
  /**
   * `target-card.ts` via `TARGET_HEALTH` (qits-2351): a target's health Details read its last
   * settled health check, each check with its verdict, on opening.
   */
  'show-target-health': 'A target’s health details show its last settled health check',
  /**
   * `target-card.ts` via `TARGET_LEASES` (qits-2351): a target's Leases read the leases it holds,
   * on opening and again every 5 s while they are open.
   */
  'show-target-leases': 'A target’s leases list the leases it holds',
  /**
   * `target-preparer.ts` via `RELEASE_PREPARERS` (qits-4253, qits-release's `getReleasePreparers`):
   * a target's Leases show its release preparer: state, memory, the steps that run or wait there
   * and the last that ended. Read on opening and again every 5 s while they are open.
   */
  'show-target-preparer': 'A target’s leases show its release preparer and what it runs',
  /**
   * `system-targets.page.ts` via `TARGET_INSTALL_SCRIPT` (qits-2351): View install script reads the
   * script the install line pipes into `sh`.
   */
  'show-target-install-script': 'The Targets page shows the runner install script',
  /**
   * `declare-target.ts` via `TARGET_CREATE` (qits-2351): Declare a target declares one and shows its
   * one-time install line; a refusal stays on the form.
   */
  'declare-target': 'Declaring a target shows the install line its runner registers with',
  /**
   * `target-card.ts` via `TARGET_PATCH` (qits-2351): Save of a target's Edit sends its description,
   * reservations, node memory reserve (qits-2939) and slots ceiling (qits-2940, `qits targets
   * update --slots <n>|none`); the list is read again, a refusal stays on the card.
   */
  'edit-target': 'Saving a target’s description and reservations changes them',
  /**
   * `target-card.ts` via `TARGET_SLOTS_RECALCULATE` (qits-2940): Recalculate slots works the
   * target's slots total out again from its memory, its setting and its runner's hello, as `qits
   * targets recalculate` does; the card shows the answered target, a refusal stays on the card.
   */
  'recalculate-target-slots':
    'Recalculating a target’s slots shows the total its memory, setting and runner now give',
  /**
   * `target-card.ts` via `TARGET_TOKEN_ROTATE` (qits-2351): Rotate registration token hands out a
   * new one-time install line, optionally with another slots total.
   */
  'rotate-target-token': 'Rotating a target’s registration token shows a new install line',
  /** `target-card.ts` via `TARGET_GREENLIGHT` (qits-2351): Greenlight lifts a quarantine. */
  'greenlight-target': 'Greenlighting a quarantined target lifts its quarantine',
  /**
   * `target-card.ts`: Reset cache's first press asks for the second, saying the next clone starts
   * from scratch; Keep cache takes it back (qits-3248). No request, and names no pact.
   */
  'ask-reset-target-mirror': 'A target’s Reset cache asks to be pressed again before it resets',
  /**
   * `target-card.ts` via `TARGET_MIRROR_RESET` (qits-3248): the second press resets the target's git
   * mirror cache, whether the mirror is on or off; a refusal stays on the card.
   */
  'reset-target-mirror':
    'Resetting a target’s git mirror cache makes its next clone start from scratch',
  /**
   * `target-card.ts`: Reset artifacts cache's first press asks for the second, saying the node's
   * artifacts cache is deleted and the next builds fetch everything again; Keep artifacts cache
   * takes it back (qits-3004). No request, and names no pact.
   */
  'ask-reset-target-artifacts':
    'A target’s Reset artifacts cache asks to be pressed again before it resets',
  /**
   * `target-card.ts` via `TARGET_MIRROR_RESET` (qits-3004): the second press resets the target's
   * artifacts cache (`{"mirror":"artifacts"}`), whether the mirror is on or off; a refusal stays on
   * the card.
   */
  'reset-target-artifacts':
    'Resetting a target’s artifacts cache makes its next builds fetch everything again',
  /**
   * `target-card.ts`: Reset image cache's first press asks for the second, saying the node's image
   * cache is deleted and the next build pulls its base images from the platform again; Keep image
   * cache takes it back (qits-3005). No request, and names no pact.
   */
  'ask-reset-target-images':
    'A target’s Reset image cache asks to be pressed again before it resets',
  /**
   * `target-card.ts` via `TARGET_MIRROR_RESET` (qits-3005): the second press resets the target's
   * image cache (`{"mirror":"images"}`), whether the mirror is on or off; a refusal stays on the
   * card.
   */
  'reset-target-images':
    'Resetting a target’s image cache makes its next build pull base images from the platform again',
  /**
   * `target-maintenance.ts` via `TARGET_MAINTENANCE_SET` (qits-3705): Start maintenance puts the
   * target in maintenance now, until a time or until cleared, its running leases draining or
   * ended; a refusal stays on the card.
   */
  'start-target-maintenance':
    'Starting a target’s maintenance stops it taking new leases until the window ends',
  /**
   * `target-maintenance.ts` via `TARGET_MAINTENANCE_CLEAR` (qits-3705): End maintenance ends the
   * target's ad hoc window now, active or still to start; its schedules stay.
   */
  'end-target-maintenance': 'Ending a target’s maintenance lets it take leases again',
  /**
   * `target-maintenance.ts` via `TARGET_MAINTENANCE_SCHEDULES` (qits-3705): a target's Schedules
   * list its recurring maintenance windows on opening, and again after each change of its own.
   */
  'show-target-maintenance-schedules':
    'A target’s maintenance schedules list its recurring maintenance windows',
  /**
   * `target-maintenance.ts` via `TARGET_MAINTENANCE_SCHEDULE_ADD` (qits-3705): Add schedule adds a
   * recurring window (days, start and end in a time zone, reason).
   */
  'add-target-maintenance-schedule': 'Adding a recurring maintenance window to a target',
  /**
   * `target-maintenance.ts` via `TARGET_MAINTENANCE_SCHEDULE_REMOVE` (qits-3705): Remove takes a
   * recurring window away; one active now ends with it.
   */
  'remove-target-maintenance-schedule': 'Removing a recurring maintenance window from a target',
  /**
   * `target-card.ts`: Delete's first press asks for the second, Keep takes it back (qits-2351). No
   * request, and names no pact.
   */
  'ask-delete-target': 'A target’s Delete asks to be pressed again before it deletes',
  /**
   * `target-card.ts` via `TARGET_DELETE` (qits-2351): the second press deletes the target; a
   * `TARGET_BUSY` refusal opens its leases.
   */
  'delete-target': 'Deleting a target removes it, or names the lease that holds it',
  /**
   * `target-card.ts` via `TARGET_HEALTH_CHECK` (qits-2351): Run health check asks the runner for
   * one; the list is read again (its result publishes no event).
   */
  'request-target-health-check': 'Running a target’s health check asks its runner for one',
  /**
   * `agents.page.ts`: the Targets link beside the Workspaces heading opens the System
   * section's Targets page, `system/targets` (qits-2351). Navigates only, and names no pact.
   */
  'open-system-targets': 'The Agents page’s Targets link opens the Targets page',
  /**
   * `repository-docs.page.ts`: a docs site's row opens its reader under the repository,
   * `docs-reader.page.ts` (qits-2337), at the site's newest version. Navigates only, and names no
   * pact (epic qits-2000).
   */
  'open-docs-site': 'A docs site’s row on a Docs page opens its reader',
  /**
   * `docs-reader.page.ts` via `DOCS_VERSIONS`, `DOCS_VERSION` and `DOCS_FILE` (qits-2337): the
   * reader lists the site's versions, the version's files, and reads each Markdown page (and its
   * images) or the OpenAPI document it draws; via `DOCS_CATALOG` and `PROJECT_REPOSITORY_NAMES`
   * the repository a contracts or routes site hands off to.
   */
  'show-docs-site': 'The docs reader shows one docs site at a version',
  /**
   * `docs-reader.page.ts`: the reader's Version and Branch selects read another version of the
   * site, keeping `?category=` (qits-2337). Navigates only, and names no pact (epic qits-2000).
   */
  'pick-docs-version': 'Picking a version or branch in the docs reader reads that version',
  /**
   * `docs-reader.page.ts`: the bodies the reader does not draw (qits-2337): a contracts site's
   * repository's Contracts page (`contracts`) and a routes site's UI builder (`builder`). Storybook
   * is framed in the reader since qits-3057. Names no pact.
   */
  'open-docs-handoff': 'A contracts or routes site in the docs reader opens where it is read',
  /**
   * `docs-reader.page.ts`: “← Docs” and an unknown site's link go back to the repository's Docs page,
   * an unknown version's to the site's newest (qits-2337). Navigates only, and names no pact.
   */
  'leave-docs-site': 'The docs reader goes back to the Docs page, or to the site’s newest version',
  /**
   * `repository-docs.page.ts` via `PROJECT_REPOSITORY_NAMES` and `DOCS_CATALOG` (qits-2336): a
   * repository's Docs page finds the repository in the project and lists the docs sites whose
   * newest version it published (`latestRepository`), by section.
   */
  'show-repository-docs': 'A repository’s Docs page lists the docs sites it published, by section',
  /**
   * `repository-card.ts`, `repository.page.ts` and the repository sidebar (“Docs”): opens a
   * repository's Docs page (qits-2336). Navigates only, and names no pact (epic qits-2000).
   */
  'open-repository-docs': 'A repository’s card or page opens its Docs page',
  /**
   * `repository-card.ts`: a tile's `Artifacts <n> →` opens the repository's Artifacts page, its
   * pipeline its CI runs, its deployment's state the page of its service (`nodesService`,
   * qits-5769), its release the
   * repository's release requests, a library's adoption count its newest release's adoption page
   * (qits-3653). Navigates only, and names no pact.
   */
  'open-repository-facts':
    'A repository’s tile opens its Artifacts, CI runs, swarm service, release requests or adoption',
  /**
   * `component-facts.ts` via `LOC_LIST`, `REPOSITORY_SUMMARIES`, `ARTIFACT_PUBLISHERS`,
   * `DEPLOYED_APPLICATIONS`, `APPLICATION_CONTAINERS`, `SERVICE_STATES`, `PROJECT_RELEASES`
   * and `LIBRARY_ADOPTION`, and `repository.page.ts` via `LOC_LIST` (qits-3653): each repository's
   * lines of code, CI pipeline, how many artifacts it publishes, its swarm service's state, its
   * open or last release request and how far its newest release got adopted; the repository
   * page's tech stack.
   */
  'show-component-facts':
    'A repository’s tile and page show its tech stack, artifacts, deployment, release and adoption',
  /**
   * `repository-docs.page.ts`: “← <repo>” on a repository's Docs page goes back to the
   * repository's page, the link beside an unknown repository to the Components (qits-2336,
   * qits-2486). Navigates only, and names no pact (epic qits-2000).
   */
  'leave-repository-docs': 'A repository’s Docs page goes back to the repository',
  /**
   * The work pages (`work.layout.ts`, `work-item.page.ts`) via `WorkspaceActivity`
   * (`OPEN_WORKSPACES`, qits-2146): the ACTIVE workspaces bound to work items, one request per
   * page, for the Workspace links on the cards.
   */
  'show-open-workspaces': 'The work pages link each work item that has an active workspace',
  /**
   * `work-item.page.ts` via `WORK_ITEM_WORKSPACES` (qits-2146): the item's workspaces in every
   * state.
   */
  'show-work-item-workspaces': 'The work item page lists the item’s workspaces, newest first',
  /**
   * `work-in-progress.page.ts` via `WorkspaceActivity` (`ACTIVE_AGENT_WORK`, qits-2146): the ACTIVE
   * agents, so the In Progress tab shows every work item an agent is on, whatever its status.
   */
  'show-agent-work': 'The In Progress tab shows every work item an active agent is on',
  /**
   * `agents.page.ts` via `ACTIVE_SLOTS` (qits-2143): the Agents page lists, under its Workspaces
   * heading, the slots of all projects (epic qits-1230, qits-5418).
   */
  'show-project-workspaces': 'The Agents page lists the workspaces of all projects',
  /**
   * `agents.page.ts` via `ActiveAgents` (`ACTIVE_AGENTS`, qits-2143): the Agents page lists the
   * ACTIVE agents of all projects with what each waits on and what needs a person (epic qits-1681,
   * qits-5418). The same read as `agents-menu`'s.
   */
  'show-project-agents':
    'The Agents page lists the active agents of all projects with what they wait on and what needs attention',
  /**
   * `workspace-slot.page.ts` via `SLOT_DETAIL`, `SLOT_START` and `SLOT_AGENTS` (qits-2146): one slot,
   * its status strip (container, daemon), the start running against it, and the agents it hosts
   * (`listWorkspaceAgents`).
   */
  'show-workspace-slot': 'A slot’s page shows its status and the agents it hosts',
  /**
   * `work-agent.layout.ts` via `ITEM_AGENTS` (qits-2146): a work item's old agent address finds the
   * item's ACTIVE agent and leads to its page (epic qits-1681).
   */
  'show-work-item-agent': 'A work item’s agent address leads to its active agent’s page',
  /**
   * `agent.layout.ts` via `AGENT_DETAIL` and `AGENT_START` (qits-2146): an agent's page, by its id —
   * what it works on, how it runs, what it waits on (epic qits-1681), and the start bringing its
   * slot's container up, asked of the agent (epic qits-1667).
   */
  'show-agent': 'An agent’s page shows the agent, what it waits on and its workspace',
  /**
   * `agent-row.ts` and `agent.layout.ts` via `agentItemNeeds` (`ITEM_NEEDS`, qits-5418): what the
   * item of an agent that neither works nor declared a wait still needs (qits-2494).
   */
  'show-agent-item-needs': 'An agent’s row and page say which needs of its item it waits on',
  /**
   * `agent-name.ts` via `AgentNames` (`NAMED_AGENT`, qits-5274): who asked for, moved, approved, held
   * or commented on a release request is read by the stored agent id, each agent once, to show its
   * readable name.
   */
  'show-acting-agent': 'An agent that acted on a release request shows by its readable name',
  /**
   * `agent-name.ts`: hovering or clicking that name opens an Agent InfoCard popover whose link
   * opens the agent's page (`agents/:agentId`). Navigates only, and names no pact (qits-5274,
   * qits-6102).
   */
  'open-acting-agent': 'The name of an agent that acted on a release request opens its page',
  /**
   * `agent-name.ts`: a person's name opens their page (`people/:userId`). Navigates only, and
   * names no pact.
   */
  'open-acting-person': 'The name of a person who acted on a release request opens their page',
  /**
   * `person.page.ts` via `PERSON_WORK`: a person's page lists the work assigned to them, in every
   * project.
   */
  'show-person-assigned-work': 'A person’s page lists the work assigned to them in every project',
  /**
   * `person.page.ts` via `PERSON_RELEASE_REQUESTS`: a person's page lists the release requests they
   * take part in, in every project.
   */
  'show-person-release-requests': 'A person’s page lists the release requests they take part in',
  /** `person.page.ts`: an assigned item opens its page. Navigates only. */
  'open-person-assigned-item': 'An item on a person’s page opens the item',
  /** `person.page.ts`: a release request opens its page. Navigates only. */
  'open-person-release-request': 'A release request on a person’s page opens the request',
  /**
   * `agent-overview.page.ts` via `AGENT_WORK` (qits-5254): the Overview tab lists the items assigned
   * to the agent, in every project (qits-5428).
   */
  'show-agent-assigned-work': 'An agent’s Overview lists the work assigned to it in every project',
  /**
   * `agent-overview.page.ts` via `AGENT_RELEASE_REQUESTS` (qits-5254): the Overview tab lists the
   * release requests the agent takes part in.
   */
  'show-agent-release-requests': 'An agent’s Overview lists the release requests it takes part in',
  /** `agent-overview.page.ts` (qits-5254): an assigned item opens its page. Navigates only. */
  'open-agent-assigned-item': 'An item on an agent’s Overview opens the item',
  /** `agent-overview.page.ts` (qits-5254): a request opens its page. Navigates only. */
  'open-agent-release-request': 'A release request on an agent’s Overview opens the request',
  /**
   * `adhoc-lead.ts` and `agents-menu.ts` via `AdhocLeaders` (`USER_SUBJECTS`, qits-4758): an ad-hoc
   * agent or workspace is marked with who leads it, by username. Read only while one led by
   * somebody else shows; refused (403) for all but admins and the desk, who then see "another person".
   */
  'show-adhoc-leader':
    'An ad-hoc agent or workspace of somebody else names the person who leads it',
  /**
   * `agents.page.ts`: a slot's workspace reference (`<app-workspace-ref>`, qits-6106) under the
   * Agents page's Workspaces heading opens the slot's page from its popover. Navigates only, and
   * names no pact (epic qits-2000).
   */
  'open-agents-slot': 'A slot on the Agents page opens the slot’s page',
  /**
   * `workspace-ref.ts` (`<app-workspace-ref>`, qits-6106): the link inside a workspace reference's
   * InfoCard popover opens the slot's page (`workspaces/:slotId`) when no caller exit override is
   * passed. Navigates only, and names no pact.
   */
  'open-workspace-ref': 'A workspace reference popover opens the workspace’s page',
  /**
   * `agent-row.ts`: an agent's name in a row (the Agents page, a slot's page) opens the agent's
   * page. Navigates only, and names no pact (epic qits-2000).
   */
  'open-agent-row': 'An agent’s name in its row opens the agent’s page',
  /**
   * `agent-status.ts`: a wait's subject opens its page, one exit per kind: the release request, the
   * work item, the item whose comments it waits on, or a CI run's step (qits-4063).
   * Navigates only, and names no pact (epic qits-2000).
   */
  'open-agent-wait': 'What an agent waits on opens its release request or work item',
  /**
   * `agent-status.ts`: what to do about an agent needing a person: Prompt agent opens its Chat tab,
   * Open item its work item, an overdue release request the request, an overdue CI run its step
   * (qits-4063). Navigates only, and names no pact (epic qits-2000).
   */
  'act-on-agent-attention':
    'The action beside an agent needing a person opens its chat, its item or its request',
  /**
   * `agent.layout.ts`: the agent page's item id opens the agent's work item. Navigates only, and
   * names no pact (epic qits-2000).
   */
  'open-agent-item': 'The item on an agent’s page opens the work item',
  /**
   * `agent.layout.ts`: the agent page's `ws-<slot>` reference (`<app-workspace-ref>`, qits-6106)
   * opens the slot's page from its popover. Navigates only, and names no pact (epic qits-2000).
   */
  'open-agent-workspace': 'The workspace on an agent’s page opens the slot’s page',
  /**
   * `agent.layout.ts`: the agent page's tabs (Chat, Files, Terminal), one exit each. Navigates only,
   * and names no pact (epic qits-2000).
   */
  'switch-agent-tab': 'An agent’s tabs open its Chat, Files or Terminal',
  /**
   * `agent-chat.page.ts`: a picked reference's ↗ in the prompt composer opens its lines in the
   * Files tab (`path`, `lines` query params). Navigates only, and names no pact (epic qits-2000).
   */
  'open-picked-reference': 'A picked reference’s ↗ in the Chat tab opens its lines in Files',
  /**
   * `agent-terminal.page.ts`: the Terminal tab's link to the workspace's page, where the harness
   * sign-in and the plugins are. Navigates only, and names no pact (epic qits-2000).
   */
  'open-terminal-workspace': 'The Terminal tab’s workspace link opens the slot’s page',
  /**
   * `agent-terminal.page.ts`: the agent's Terminal tab attaches to its running harness through the
   * agent proxy (epic qits-1667; before it, it looked the command up on the slot's daemon). No
   * pact row: the socket is no recorded answer.
   */
  'show-agent-terminal': 'An agent’s Terminal tab attaches to the agent’s running harness',
  /**
   * `agent-chat.page.ts` via `AGENT_TRANSCRIPT` and `prompt-composer.ts` via `PROMPT_DRAFT`
   * (qits-2146): the agent's Chat tab shows its transcript
   * through the agent proxy and restores the saved prompt draft (epic qits-1230, qits-1667).
   */
  'show-agent-chat': 'An agent’s Chat tab shows its conversation and the saved prompt draft',
  /** `prompt-composer.ts` via `PROMPT_DRAFT_SAVE`: typing in the prompt box saves it. */
  'save-prompt-draft': 'Typing a prompt for an agent saves it as the agent’s draft',
  /** `prompt-composer.ts` via `PROMPT_DRAFT_DELETE`: the restored draft's Discard. */
  'discard-prompt-draft': 'Discarding a restored prompt draft deletes it',
  /**
   * `prompt-composer.ts` via `AGENT_PROMPT`, then `PROMPT_DRAFT_DELETE`: Send to the agent
   * hands the prompt to the agent by its id (epic qits-1667; before it, to the work item's agent)
   * and empties the draft.
   */
  'send-agent-prompt': 'Sending a prompt hands it to the agent',
  /** `prompt-composer.ts` via `PROMPT_REFINEMENT`: rough notes rewritten into a prompt. */
  'refine-agent-prompt':
    'Refining rough notes rewrites them into a prompt in the agent’s container',
  /**
   * Retired (epic qits-1667): the Chat tab's Terminate, which ended a running chat; the agent page's
   * Stop and Interrupt replace it. Kept so the slug is never reused.
   */
  'terminate-agent-chat': 'Terminating an agent’s live chat ends its harness',
  /**
   * `agent-files.page.ts` via `WORKTREE_FILES` and `WORKTREE_DETECTION`: the agent's Files tab
   * shows its worktree's tree, with the frameworks it can be narrowed to and the tests linked to
   * each source (epic qits-1230); read again on the slot's `files` hint.
   */
  'show-agent-files': 'An agent’s Files tab shows the tree of its worktree',
  /** `agent-files.page.ts` via `WORKTREE_FILES` (`?path=`): opening a gitignored directory. */
  'open-agent-directory': 'Opening a gitignored directory in the Files tab lists it',
  /**
   * `agent-files.page.ts` via `WORKTREE_FILE`: opening a file (from the tree, a test link or
   * a picked reference) shows its text; turning an ignore list on reads its ignore files.
   */
  'open-agent-file': 'Opening a file in the Files tab shows its text',
  /**
   * `agent-discard.ts` (a slot's page, an item's agent page) via `AGENT_DISCARD`:
   * Discard, confirmed, removes the agent; a refusal (leftover work, a daemon that does not answer)
   * is shown with the service's reason.
   */
  'discard-agent': 'Discarding an agent removes it, or says why the service refused',
  /**
   * `agent-discard.ts` via `AGENT_DISCARD` (`force: true`): after a refusal, Discard
   * anyway removes the agent with `force`, throwing its leftover work away.
   */
  'force-discard-agent': 'Discard anyway removes a refused agent and its leftover work',
  /**
   * `agent-run-actions.ts` via `AGENT_INTERRUPT` (epic qits-1667): Interrupt on a
   * running agent sends ESC to its harness.
   */
  'interrupt-agent': 'Interrupt on a running agent sends ESC to its harness',
  /**
   * `agent-run-actions.ts` via `AGENT_STOP` (epic qits-1667): Stop, confirmed,
   * makes the agent STOPPED; nothing starts it again until a person restarts or prompts it.
   */
  'stop-agent': 'Stop on an agent stops it until a person restarts or prompts it',
  /**
   * `agent-run-actions.ts` via `AGENT_RESTART` (epic qits-1667): Restart,
   * confirmed, starts the agent again on its session or hands it back to the scheduler.
   */
  'restart-agent': 'Restart on an agent starts it again on its session',
  /**
   * `adhoc-actions.ts` via `ADHOC_STOP` (qits-5586): Stop, confirmed, on an ad-hoc agent, or on each
   * running agent of an ad-hoc workspace. Its leader only.
   */
  'stop-adhoc-agent': 'Stop on an ad-hoc agent stops it until its leader restores it',
  /**
   * `adhoc-actions.ts` via `ADHOC_REMOVE` (qits-5586): Remove, confirmed, on an ad-hoc agent, or on
   * each agent of an ad-hoc workspace; "Remove anyway" sends a refused one again with `force`.
   */
  'remove-adhoc-agent': 'Remove on an ad-hoc agent removes it, or says why the service refused',
  /**
   * `adhoc-actions.ts` via `ADHOC_RESOLVE` (qits-5852): "The agent resolves it" on a refused removal
   * has the agent push or discard what is left; qits-workspaces removes it after that.
   */
  'resolve-adhoc-agent': 'An ad-hoc agent resolves its leftover work before its removal',
  /** `adhoc-actions.ts` via `ADHOC_KEEP` (qits-5852): "Keep it" calls that removal off. */
  'keep-adhoc-agent': 'Keep it calls off the removal of an ad-hoc agent',
  /** `container-actions.ts` via `CONTAINER_ENSURE`: Start on a slot's container. */
  'start-workspace-container': 'Start on a workspace slot brings its container up',
  /**
   * `container-actions.ts` via `CONTAINER_STOP`: Stop, confirmed naming the
   * slot's agents, on a slot's container; the agents it affected are named after.
   */
  'stop-workspace-container': 'Stop on a workspace slot stops its container',
  /**
   * `container-actions.ts` via `CONTAINER_RECREATE`: Recreate, confirmed naming
   * the slot's agents, replaces a slot's container (refused unless its working tree is provably
   * clean); the agents it affected are named after.
   */
  'recreate-workspace-container': 'Recreate on a workspace slot replaces its container',
  /**
   * `container-actions.ts` via `CONTAINER_DELETE` (qits-5341): Give up placement, on a workspace whose
   * container nodes-control placed, confirmed with the warning that `/workspace` is lost; its next
   * start places it anew.
   */
  'give-up-workspace-placement':
    'Give up placement ends a workspace’s container on its node for good',
  /**
   * `harness-setup.ts` via `HARNESS_REPORT`: the workspace page reads the slot daemon's
   * harness report, and says so when nobody signed the harness in (the agent's Terminal tab's
   * before epic qits-1667).
   */
  'show-agent-sign-in': 'A workspace’s page says when nobody signed its harness in',
  /**
   * `sign-in-notice.ts` and `harness-setup.ts` via `SIGN_IN_TERMINAL`: Open the sign-in terminal
   * starts the harness's sign-in in the slot's container, which the workspace page then attaches
   * to.
   */
  'open-sign-in-terminal': 'Opening the sign-in terminal starts a harness sign-in in the container',
  /**
   * `sign-in-notice.ts` (qits-5830): for egress-managed platform workspaces, opens `/agent-configuration`.
   */
  'open-agent-configuration-sign-in':
    'An egress-managed workspace’s sign-in notice links to Agent configuration',
  /**
   * `harness-logins.ts` via `HARNESS_LOGINS` (qits-5830): platform-wide Claude and Antigravity
   * egress login status on `/agent-configuration`.
   */
  'show-harness-logins': 'Agent configuration shows platform-wide Claude and Antigravity logins',
  /**
   * `harness-sign-in-control.ts` via `HARNESS_SIGN_IN_READ` (qits-5830): polls an active sign-in
   * until it reaches a terminal state.
   */
  'follow-harness-sign-in': 'A running platform-wide harness sign-in is followed until it settles',
  /** `plugins-section.ts` via `HOME_PLUGINS`: the plugins on the shared agent home. */
  'show-agent-plugins': 'A workspace’s page lists the plugins on the shared agent home',
  /** `plugins-section.ts` via `PLUGIN_INSTALL`: Install on a plugin not installed yet. */
  'install-agent-plugin': 'Install on a plugin installs it on the shared agent home',
  /**
   * `agents-menu.ts` via `ActiveAgents` (`ACTIVE_AGENTS`, qits-2146): the
   * sidebar's agents menu (the top bar's until qits-2792) lists the agents of all projects with what they wait on and what needs attention
   * (epic qits-1681). The agent page reads the same through that service.
   */
  'agents-menu':
    'The sidebar’s agents menu lists the agents of all projects with what they wait on and what needs attention',
  /**
   * The Ideas page (`routes/work/ideas/`) via `IDEA_LIST` (qits-2146, qits-6072): the ideas of the
   * chosen projects or of all, filtered by status, with or without the archived ones (epic
   * qits-888). The idea forms' "Enabled by" choice and the work item page's inspiration picker read
   * one project's ideas via the same operation.
   */
  'list-ideas': 'The Ideas page lists the project’s ideas',
  /** An idea's page via `IDEA`: the idea, what enables it, what it enables and inspired. */
  'show-idea': 'An idea’s page shows the idea, the ideas around it and the work it inspired',
  /** The idea form's Create via `CREATE_IDEA`; a refusal shows the service's message. */
  'create-idea': 'Create on the idea form adds an idea to the project',
  /** The idea form's Save via `EDIT_IDEA`: a merge patch of title, description, enabledBy. */
  'edit-idea': 'Save on the idea form edits an idea',
  /** Archive on an idea's page via `ARCHIVE_IDEA`, with the reason it asks for. */
  'archive-idea': 'Archive on an idea’s page archives it with a reason',
  /** Unarchive on an archived idea's page via `UNARCHIVE_IDEA`. */
  'unarchive-idea': 'Unarchive on an idea’s page brings it back',
  /**
   * A drop of a dragged idea on the Ideas page via `REPRIORITIZE`: puts it directly
   * above or below another rankable idea of the project (qits-1791).
   */
  'reprioritize-idea': 'Dragging an idea among the project’s ideas ranks it',
  /**
   * `work-ideas.page.ts`: an idea's title on the Ideas page opens the idea's page. Navigates only,
   * and names no pact (epic qits-2000).
   */
  'open-listed-idea': 'An idea’s title on the Ideas page opens the idea',
  /**
   * `new-idea.ts` (qits-6072): New idea above the Ideas page opens the idea form of the one chosen
   * project, or of the one picked in its menu. Navigates only, and names no pact (epic qits-2000).
   */
  'open-idea-create': 'New idea on the Ideas page opens the idea form',
  /**
   * `idea-create.page.ts`: Cancel on the new idea form goes back to the Ideas page. Navigates only,
   * and names no pact (epic qits-2000).
   */
  'cancel-idea-create': 'Cancel on the new idea form goes back to the ideas',
  /**
   * `idea-edit.page.ts`: Cancel on an idea's edit form goes back to the idea without a write.
   * Navigates only, and names no pact (epic qits-2000).
   */
  'cancel-idea-edit': 'Cancel on the idea edit form goes back to the idea',
  /**
   * `idea.page.ts`: the "Enabled by" link on an idea's page opens the idea enabling it. Navigates
   * only, and names no pact (epic qits-2000).
   */
  'open-enabling-idea': 'An idea’s “Enabled by” link opens the idea enabling it',
  /**
   * `idea.page.ts`: an idea under "Enables" on an idea's page opens that idea. Navigates only, and
   * names no pact (epic qits-2000).
   */
  'open-enabled-idea': 'An idea under “Enables” opens that idea',
  /**
   * `idea.page.ts`: a work item under "Inspired work" on an idea's page opens the item. Navigates
   * only, and names no pact (epic qits-2000).
   */
  'open-inspired-work': 'A work item an idea inspired opens from the idea’s page',
  /**
   * `idea.page.ts`: Edit on an idea's page opens its edit form. Navigates only, and names no pact
   * (epic qits-2000).
   */
  'open-idea-edit': 'Edit on an idea’s page opens its edit form',
  /**
   * `idea.page.ts`: Create epic and Create ticket on an idea's page open the work create form, filled
   * with the idea and naming it as the inspiration (query params). Navigates only, and names no
   * pact (epic qits-2000).
   */
  'create-work-from-idea': 'Create epic or Create ticket on an idea’s page opens the work form',
  /**
   * The work create form (`routes/projects/[slug]/work/create/`) via `CREATE_WORK` (qits-2146): a
   * root epic or ticket, inspired by an idea when opened from one (epic qits-888), made from an
   * error issue when opened from one (qits-2538).
   */
  'create-work-item': 'Create on the work form files an epic or a ticket',
  /**
   * `assignee-picker.ts` via `USER_SUBJECTS` (qits-5034): the Assignee field of the work form and of
   * a work item's Edit lists the users once it is used. Refused (403) for all but admins and the desk: the
   * picker says so and still offers the live agents (`agents-menu`).
   */
  'list-assignable-users': 'The Assignee field lists the users an item can be given to',
  /**
   * `assignee-picker.ts` via `WORK_LOADS` (qits-5414): open item counts per holder across all
   * projects and the configured worker limit, shown beside each agent in the Assignee menu.
   */
  'list-work-loads': 'The Assignee field shows how many open items each agent holds',
  /**
   * `assignee-picker.ts` via `WORKSPACE_CAPACITY` (qits-5414): checks whether there is room for a
   * new worker (`grantable`) so the “New agent” entry can be chosen or says there is no room.
   */
  'read-workspace-capacity': 'The Assignee field checks whether there is room for a new worker',
  /**
   * `work-create.page.ts`: Cancel on the work create form goes back to the idea it was opened from,
   * or to the project's work. Navigates only, and names no pact (epic qits-2000).
   */
  'cancel-work-create': 'Cancel on the work form goes back to the idea or to the work',
  /**
   * `work-create.page.ts`: the "Inspired by" link on the work create form opens the inspiring idea's
   * page. Navigates only, and names no pact (epic qits-2000).
   */
  'open-inspiring-idea': 'The work form’s “Inspired by” link opens the inspiring idea',
  /**
   * The work item page's inspiration (`work-inspiration.ts`) via `SET_WORK_INSPIRATION`: names an
   * idea of the project as an item's inspiration, or clears it. No recording holds it yet, so no
   * pact interaction names this slug.
   */
  'set-work-inspiration': 'The work item page sets or clears the idea inspiring the item',
  /**
   * A drop of a dragged work item in the Backlog or on the board (`WorkReorders`) via
   * `WorkReorders` (`REPRIORITIZE_WORK`, qits-2146): puts it directly above or below a sibling
   * (qits-753).
   */
  'reprioritize-work-item': 'Dragging a work item among its siblings sets its priority',
  /**
   * Add or Remove on the work item page's Needs panel (`work-needs-panel.ts`) via `SET_WORK_NEEDS`
   * (qits-2146): writes the whole list of what the item waits for (epic qits-1899).
   */
  'edit-work-needs':
    'Add or Remove on the work item page’s Needs panel rewrites what the item needs',
  /**
   * `ui-builder.page.ts` via `RoutesBundles.load` (qits-1951, qits-2146): the UI builder finds the
   * frontend's `@routes/` docs site by its newest version's `git.repository.name` and reads its
   * `manifest.json`, the route tree with each route's frozen states.
   */
  'show-ui-builder-routes': 'The UI builder shows a frontend’s routes and how many states each has',
  /**
   * `ui-builder.page.ts` via `RoutesBundles.freeze` (qits-1951, qits-2146): selecting a state tab reads
   * that freeze's HTML, and the bundle's assets (its fonts) once, to draw the frozen page.
   */
  'show-ui-builder-state': 'Selecting a state in the UI builder shows its frozen page',
  /**
   * `ui-builder.page.ts` via `ContractsCatalog` (qits-1950, qits-2146): the UI builder finds every in-scope
   * service's `@contracts/` docs site by its newest version's `git.repository.name` and reads its
   * `entities.json`, to show which domain entities each route touches and which routes show each.
   */
  'show-ui-builder-entities': 'The UI builder shows which domain entities each route touches',
  /**
   * `call-details.ts` via `ContractsBundles` (qits-1999, qits-2146): opening a call in the UI
   * builder reads the provider's `golden-masters/index.json` and the call's recorded response from
   * its `@contracts/` docs site.
   */
  'show-ui-builder-call-details':
    'Opening a call in the UI builder shows its state and recorded response',
  /**
   * `contracts.page.ts` via `ContractsCatalog.load`, `ContractsBundles.readIndex` and
   * `readSummary` (qits-1994, qits-3877): finds the repository's `@contracts/` docs site by its
   * newest version's `git.repository.name` and reads its `golden-masters/index.json`, to list the
   * provider states it records (none when the version publishes no index), and its
   * `contracts.json`, whose `excluded` block counts the Excluded calls tab.
   */
  'show-repository-contracts': 'The contracts page lists the provider states a service records',
  /**
   * `excluded-calls.page.ts` via `ContractsCatalog.load`, `ContractsBundles.readSummary` and
   * `readExcluded` (qits-3877): finds the repository's `@contracts/` docs site and reads its
   * `contracts.json` (the `excluded` block: the call sites the guard excludes, the provider
   * operations the mirror leaves out) and `excluded-calls.json` (each excluded call site with its
   * places, reason and count).
   */
  'show-excluded-calls': 'The excluded calls page lists the outbound calls a repository excludes',
  /**
   * `contract-state.page.ts` via `ContractsBundles.readIndex` and `readRecording` (qits-1994):
   * reads the bundle's `golden-masters/index.json` and each recorded response of the state.
   */
  'show-contract-state': 'A provider state’s page shows its operations and recorded responses',
  /**
   * `entities.page.ts` via `ContractsCatalog.load` and `readMap` (qits-1994): finds the repository's
   * `@contracts/` docs site and reads its `entities.json`, to list its entities by marking, and via
   * `ContractsBundles.readUnits` (qits-5221) its `database/index.json` and each unit's
   * `database/<file>.md`, to draw the tables and their foreign keys.
   */
  'show-repository-entities': 'The entities page lists a service’s persisted entities by marking',
  /**
   * `entity.page.ts` via `ContractsCatalog.readMap`, `ContractsBundles.readIndex` and
   * `readUnits` (qits-1994, qits-2014): reads the bundle's `entities.json` (and a projected
   * application's), its `golden-masters/index.json` for the states recording each operation, and
   * for the graph of related tables (qits-5221) its `database/index.json` and each unit's
   * `database/<file>.md`.
   */
  'show-entity': 'An entity’s page shows its DTOs, operations and the states recording them',
  /**
   * `repository-card.ts`: a repository's card on the Components page opens its UI builder (a
   * frontend's), or its contracts or entities page (a service's). Navigates only, and names no
   * pact (epic qits-2000).
   */
  'open-repository-pages':
    'A repository’s card or page opens its UI builder, or its contracts or entities page',
  /**
   * `repository.page.ts` via `PROJECT_REPOSITORIES`, `MAINTENANCE_ARTIFACTS` and `DOCS_CATALOG`
   * (qits-2478): a repository's page finds the repository in the project and lists the artifacts
   * it publishes and the docs sites whose newest version it published.
   */
  'show-repository': 'A repository’s page lists the artifacts and docs sites it publishes',
  /**
   * `repository-card.ts`: a repository's name on its card opens the repository's page
   * (qits-2478). Navigates only, and names no pact (epic qits-2000).
   */
  'open-repository': 'A repository’s name on its card opens the repository’s page',
  /**
   * `repository.page.ts`: a published artifact's name opens its page in the artifact store
   * (qits-2478). Navigates only, and names no pact (epic qits-2000).
   */
  'open-repository-artifact': 'A published artifact on a repository’s page opens its store page',
  /**
   * `repository.page.ts`: “← Components” on a repository's page (and the link beside an
   * unknown repository) goes back to the project's Components page (qits-2478). Navigates only,
   * and names no pact (epic qits-2000).
   */
  'leave-repository': '“← Components” on a repository’s page goes back to the Components page',
  /**
   * `shell.layout.ts`: the repository sidebar's entries, shown while a repository's page is open
   * (qits-2492). Navigates only, and names no pact (epic qits-2000).
   */
  /**
   * `repository-release-requests.page.ts` via `REPOSITORY_RELEASE_REQUESTS` (qits-2506): a
   * repository's Release requests page lists its requests, newest first, filtered by state.
   */
  'show-repository-release-requests': 'A repository’s Release requests page lists its requests',
  /**
   * `repository-release-requests.page.ts`: a row opens the request under the repository
   * (qits-2506). Navigates only, and names no pact (epic qits-2000).
   */
  'open-repository-release-request': 'A repository’s release request opens under the repository',
  /**
   * `release-request-view.ts` under a repository: “← Release requests” goes back to the
   * repository's list (qits-2506). Navigates only, and names no pact (epic qits-2000).
   */
  'leave-repository-release-request':
    '“← Release requests” on a request under a repository goes back to the repository’s list',
  /**
   * `release-request-view.ts` under a repository: the other requests it names open under the same
   * repository (qits-2506). Navigates only, and names no pact (epic qits-2000).
   */
  'open-related-repository-release-request':
    'A request under a repository opens the requests it names under the same repository',
  /**
   * `docs-read-redirect.page.ts` via `DOCS_CATALOG` (qits-2486): the docs reader's old address
   * replaces itself with the reader under the site's publisher, or links the Components. Navigates
   * only, and names no pact (epic qits-2000).
   */
  /**
   * `repository-published.ts`: a docs category of a repository opens its Docs page narrowed to that
   * section (qits-2486). Navigates only, and names no pact (epic qits-2000).
   */
  'open-repository-docs-category': 'A docs category on a repository’s page opens its Docs there',
  'follow-moved-docs-site': 'The docs reader’s old address goes to the reader under its repository',
  /**
   * `docs-read-redirect.page.ts`: a site no repository is named the publisher of links the
   * project's Components. Navigates only, and names no pact.
   */
  'leave-moved-docs-site':
    'The docs reader’s old address of a site with no publisher links the Components',
  'open-sidebar-repository-page': 'The repository sidebar opens one of the repository’s pages',
  /**
   * `shell.layout.ts`: “← Components” at the top of the repository sidebar goes back to the
   * project's Components page, and its sidebar (qits-2492). Navigates only, and names no pact.
   */
  'leave-sidebar-repository': 'The repository sidebar’s “← Components” goes back to the project',
  /**
   * `shell.layout.ts`: “← <repo>” at the top of the UI builder's own sidebar (qits-2493,
   * `SidebarOutlet`) goes back to the repository's page, and the repository sidebar. Navigates
   * only, and names no pact.
   */
  'leave-sidebar-ui-builder': 'The UI builder’s sidebar “← <repo>” goes back to the repository',
  /**
   * `contracts-frame.ts`: the Contracts, Entities and Excluded calls tabs of a repository's
   * contracts and entity pages, one exit each (Excluded calls: qits-3877). Navigates only, and
   * names no pact (epic qits-2000).
   */
  'switch-contracts-section':
    'The Contracts, Entities and Excluded calls tabs switch between a bundle’s lists',
  /**
   * `contracts.page.ts`: a state's name in a repository's contracts list opens the state's page.
   * Navigates only, and names no pact (epic qits-2000).
   */
  'open-listed-contract-state': 'A state’s name on the contracts page opens the state’s page',
  /**
   * `contract-state.page.ts`: "← All states" (and "All states" beside an unknown slug) goes back
   * to the repository's contracts list. Navigates only, and names no pact (epic qits-2000).
   */
  'leave-contract-state': '“← All states” on a provider state’s page goes back to the list',
  /**
   * `contract-state.page.ts`: a dependency of a provider state opens the state it depends on, in
   * its own repository's contracts. Navigates only, and names no pact (epic qits-2000).
   */
  'open-state-dependency': 'A dependency on a provider state’s page opens the state it names',
  /**
   * `entities.page.ts`: an entity's name in a repository's entity map, or its table's card in the
   * graph, opens the entity's page.
   * Navigates only, and names no pact (epic qits-2000).
   */
  'open-listed-entity': 'An entity’s name on the entities page opens the entity’s page',
  /**
   * `entity.page.ts`: "← All entities" (and "All entities" beside an unknown class) goes back to
   * the repository's entity map. Navigates only, and names no pact (epic qits-2000).
   */
  'leave-entity': '“← All entities” on an entity’s page goes back to the list',
  /**
   * `entity.page.ts`: an entity's page opens the entity a projection projects (`projectionOf`, in
   * that application's repository), a state that records an operation handing it out
   * (`recordedIn`) or the entity of a related table (its card in the graph). Navigates only, and names no pact (epic qits-2000).
   */
  'open-entity-relation':
    'An entity’s page opens the entity it projects, or a state recording its operation',
  /**
   * `agent-dialog.ts` via `START_NAMED_AGENT` and `NAMED_AGENTS` (qits-2157, qits-2499): the UI
   * builder's Agent action opens the dialog, which starts the ui-builder agent if it is not
   * running, then reads the named agents for its state and the command whose terminal it attaches, again
   * after each change of the agent's state. All projects share it (qits-5404).
   */
  'open-ui-builder-agent':
    'The UI builder’s Agent action starts and shows the ui-builder agent and its terminal',
  /**
   * `agent-dialog.ts` via `START_NAMED_AGENT` and `NAMED_AGENTS` (qits-2495): the Desk page's Agent
   * action opens the same dialog for the `desk` named agent, started if it is not running.
   */
  'open-desk-agent': 'The Desk page’s Agent action starts and shows the front desk agent',
  /**
   * `ui-builder.page.ts` via `PITCHES` (qits-2158): the UI builder's Pitched tab lists the
   * project's pitches, narrowed to the open repository and screenshot, again after each
   * `PitchChanged` of that screenshot.
   */
  'show-ui-builder-pitches': 'The UI builder’s Pitched tab lists the pitches of the screenshot',
  /**
   * `ui-builder.page.ts` via `PITCH` (qits-2158): the Pitched tab reads the chosen pitch's versions
   * for its version picker, again after each `PitchChanged` of that pitch.
   */
  'show-ui-builder-pitch-versions': 'A pitch in the UI builder’s Pitched tab lists its versions',
  /**
   * `ui-builder.page.ts` via `PITCH_VERSION` (qits-2158): the Pitched tab draws the chosen version's
   * HTML in the sandboxed frame, the newest as `latest`.
   */
  'show-ui-builder-pitch-version': 'The UI builder’s Pitched tab draws a version of a pitch',
  /**
   * `ui-builder.page.ts`: an entity's entity page from the UI builder: the ↗ of an entity in the
   * Entities tab (`listedEntity`), the picked entity's name above its routes (`pickedEntity`), the
   * ↗ of an entity the route touches (`routeEntity`). Navigates only, and names no pact (epic
   * qits-2000).
   */
  'open-builder-entity': 'An entity in the UI builder opens its entity page',
  /**
   * `call-details.ts`: a call's popover in the UI builder opens the provider state's page
   * (`state`), an entity's page (`entity`) or the provider repository's Contracts page
   * (`contracts`, qits-2337); `ui-builder.page.ts`: an outbox entry with no recorded call opens
   * the provider's Contracts page (`mutationContracts`). Navigates only, and names no pact (epic
   * qits-2000).
   */
  'open-call-contract':
    'A call’s popover in the UI builder opens its provider state, an entity or the contracts',
  /**
   * `userflow-traces.page.ts` via `MAINTENANCE_USERFLOW_TRACES` (qits-3318, qits-maintenance's
   * `listUserflowTraces`): the Traces page lists a component's UI interactions, each with the
   * calls, events, reactions and nested calls it sets off.
   */
  'show-userflow-traces': 'The Traces page shows what each UI interaction of a component sets off',
  /**
   * `repository-docs.page.ts` (its Userflows section) and `ui-builder.page.ts`: open the
   * component's userflow traces (`traces`, qits-3318). Navigates only, and names no pact.
   */
  'open-userflow-traces':
    'The Docs page’s Userflows section or the UI builder opens the Traces page',
  /**
   * `userflow-call.ts`: a call on the Traces page opens the provider's contract state page
   * (`state`); an event opens the project's Events page filtered by its name (`events`,
   * qits-3318). Navigates only, and names no pact.
   */
  'open-userflow-trace-link':
    'A call on the Traces page opens its provider state, an event the project’s events of its name',
  /**
   * `root.page.ts`: the root leaves for the project picker at once, replacing itself in the
   * history (`projects`). No element triggers it. Navigates only, and names no pact (epic
   * qits-2000).
   */
  'leave-root': 'The root sends the visitor on to the project picker',
  /**
   * `project-card.ts`: a project card's name opens the project (`project`), its Work tile the
   * project's Work page (`work`), its Components tile the Components page (`components`).
   * Navigates only, and names no pact (epic qits-2000).
   */
  'open-project-card': 'A project card in the picker opens its project, its work or its components',
  /**
   * `desk.page.ts`: a trigger line's item on the Desk page opens the release request's
   * page (`releaseRequest`) or the work item's (`workItem`), at the comment the line came from
   * when it names one. Navigates only, and names no pact (epic qits-2000).
   */
  'open-desk-line': 'A trigger line’s item on the Desk page opens its release request or work item',
  /**
   * `open-issues.ts` via `OPEN_ISSUES` and `issue-description.ts` via `WORK_ITEM` (qits-2146): the
   * Desk page lists the open issues of all projects, each with its description (qits-1819).
   */
  'show-open-issues':
    'The Desk page lists the open issues of all projects, each with its description',
  /**
   * `open-issues.ts`: an open issue's id on the Desk page opens the issue's page (`issue`).
   * Navigates only, and names no pact (epic qits-2000).
   */
  'open-open-issue': 'An open issue’s id on the Desk page opens the issue’s page',
  /** `network-access.page.ts` via `PEER_LIST`: the Network access page's peers table. */
  'show-network-peers': 'The Network access page lists every peer of the platform network',
  /**
   * `network-access.page.ts` via `DEVICE_LIST` (qits-5348): the devices of the new network, in one
   * list with those of the old VPN. An admin sees everybody's, a person their own.
   */
  'show-devices': 'The Network access page lists the devices of the new network',
  /**
   * `network-access.page.ts` via `USER_SUBJECTS` (qits-5348): a device names its owner by username.
   * Refused (403) for all but admins, who then see "another person".
   */
  'show-device-owners': 'The Network access page names the people the devices belong to',
  /**
   * `network-access.page.ts` via `DEVICE_ENTRANCE` (qits-5348): whether devices can use the new
   * network. While they cannot, the page offers the old one.
   */
  'show-device-entrance': 'The Network access page knows whether the new network takes devices',
  /** `network-access.page.ts` via `DEVICE_CREATE` (qits-5348): a name and a public key. */
  'add-device': 'Adding a device to the new network',
  /** `network-access.page.ts` via `DEVICE_CONNECTION` (qits-5348): shown once, with its key. */
  'show-device-config': 'The Network access page shows the config of a new device once',
  /**
   * `network-access.page.ts` via `DEVICE_REMOVE` and `PEER_REVOKE` (qits-5348): Remove takes a
   * device out of both networks.
   */
  'remove-device': 'Removing a device takes it out of the new network',
  /** `network-access.page.ts` via `NODE_LIST`: the nodes, naming a NODE peer's target. */
  'show-network-nodes': 'The Network access page names each node peer by its joined node',
  /** `network-access.page.ts` via `PRIVATE_EDGE`: the private edge card. */
  'show-private-edge': 'The Network access page shows the announced private edge',
  /** `network-access.page.ts` via `PEER_REVOKE`: Remove on a device, Revoke on a machine, confirmed. */
  'revoke-network-peer': 'Revoking a peer on the Network access page',
  /** `network-access.page.ts` via `PEER_CONFIG`: a DEVICE row's WireGuard config download. */
  'download-wireguard-config': 'Downloading a device peer’s WireGuard config',
  /**
   * `network-access.page.ts` via `DEVICE_LINK` (qits-5480): Add device's Show a link asks the idp for
   * a link that connects one device of the visitor's, shown once as a QR code and as text.
   */
  'show-device-link': 'Add device shows a link that connects a phone, as a QR code and as text',
  /**
   * `nodes.page.ts`, `node.page.ts` and `node-add.page.ts` via `NODE_LIST` (qits-5015): every target, joined or
   * not, and what its machine reported.
   */
  'show-nodes': 'The Nodes pages list the nodes and the targets that have not joined',
  /**
   * `node.page.ts` via `NODE_READ` (qits-5015): one node, by its target’s name.
   */
  'show-node': 'A node’s page shows the node',
  /**
   * `NodeNetwork` via `NODE_PATHS` (qits-5015): one read for each joined node on the overview, and for
   * the node itself on its page.
   */
  'show-node-paths': 'The Nodes pages show which way a node reaches the others',
  /**
   * `NodeResourcesRead` via `NODE_RESOURCES` (qits-5331): one read for all nodes, again every 15 s
   * while the page is visible.
   */
  'show-node-resources': 'The Nodes pages show each node’s memory, CPU and storage',
  /**
   * `NodeNetwork` via `DIRECT_LIST` (qits-5015): the pairs’ direct connections.
   */
  'show-direct-connections': 'The Nodes pages show the defined direct connections',
  /**
   * `NodeNetwork` via `SUGGESTION_LIST` (qits-5015): the open ones are drawn dashed and offered.
   */
  'show-node-suggestions': 'The Nodes pages show the suggested direct connections',
  /**
   * `connect-dialog.ts` via `DIRECT_PUT` (qits-5015): opened by a line drawn in the graph, or from the
   * list; a pair’s earlier direct connection is replaced.
   */
  'connect-nodes-directly': 'Defining that one node calls another directly',
  /**
   * `node-links.ts` via `DIRECT_DELETE` (qits-5015): Delete on a pair, asked twice.
   */
  'delete-direct-connection': 'Deleting a pair’s direct connection',
  /**
   * `node-links.ts` via `SUGGESTION_ACCEPT` (qits-5015).
   */
  'accept-node-suggestion': 'Accepting a suggested direct connection',
  /**
   * `node-links.ts` via `SUGGESTION_DISMISS` (qits-5015).
   */
  'dismiss-node-suggestion': 'Dismissing a suggested direct connection',
  /**
   * `node.page.ts` via `ALLOWED_PORTS_PUT` (qits-5015).
   */
  'edit-node-ports': 'Changing the ports a node lets others reach',
  /**
   * `node.page.ts` via `PUBLIC_ADDRESSES_PUT` (qits-5015).
   */
  'edit-node-public-addresses': 'Changing a node’s public addresses, which make it a gateway',
  /**
   * `node.page.ts` via `MEMORY_LIMIT_PUT` (qits-5015).
   */
  'edit-node-memory-limit': 'Changing the memory limit of a node’s agent',
  /**
   * `node.page.ts` via `USABLE_MEMORY_PUT` and `USABLE_MEMORY_DELETE` (nodes-64).
   */
  'edit-node-usable-memory': 'Changing how much memory of a node containers may use',
  /**
   * `node-allotments.ts` via `ALLOTMENT_LIST` (nodes-65): again as often as the node's memory.
   */
  'show-node-allotments': 'A node’s page shows how much memory each service may use there',
  /**
   * `node-allotments.ts` via `ALLOTMENT_PUT` and `ALLOTMENT_DELETE` (nodes-65).
   */
  'edit-node-allotment': 'Changing how much memory of a node one service may use',
  /**
   * `node-allotments.ts` via `ALLOTMENTS_SWITCH` (nodes-65): switching on is asked in words first.
   */
  'switch-node-allotments': 'Switching the memory shares of the services of a node on or off',
  /**
   * `node.page.ts` via `NODE_REMOVE` (qits-5015): asked in words first.
   */
  'remove-node': 'Removing a node from the network',
  /**
   * `node-add.page.ts` and `node.page.ts` via `NODE_DELETE` (qits-6013): removes an unjoined node's
   * entry from the list after taking back its invite.
   */
  'delete-node': 'Removing an unjoined node from the list',
  /**
   * `node-add.page.ts` via `JOIN_TOKEN_CREATE` (qits-5015): the token is shown once. For a new
   * machine it makes the node too (nodes-143).
   */
  'invite-node': 'Making a join token for a new node',
  /**
   * `node-add.page.ts` via `PUBLIC_ENDPOINT_CREATE` (qits-5995): creates a public-endpoint node
   * without WireGuard, Docker or node agent, and returns its one-time install command.
   */
  'add-public-endpoint': 'Adding a public-endpoint node for the public ingress',
  /**
   * `take-back-invite.ts` via `JOIN_TOKEN_REVOKE` (qits-5015), on the Add page and a node’s.
   */
  'take-back-node-invite': 'Taking a node’s unused invite back',
  /**
   * `node-containers.ts` via `CONTAINER_LIST` (qits-5341): a node’s page lists the containers consumers
   * requested on it (`?node=`), read again on Refresh and after each of its writes.
   */
  'show-node-containers': 'A node’s page lists the containers consumers requested on it',
  /**
   * `node-containers.ts` via `CONTAINER_READ` (qits-5341): Inspect opens one container’s Docker inspect
   * document, read on demand.
   */
  'inspect-node-container': 'Inspect shows a container’s Docker inspect document',
  /** `node-containers.ts` via `CONTAINER_START` (qits-5341): Start on a container of a node. */
  'start-node-container': 'Starting a container of a node again',
  /** `node-containers.ts` via `CONTAINER_STOP` (qits-5341): Stop on a container of a node. */
  'stop-node-container': 'Stopping a container of a node',
  /**
   * `node-containers.ts` via `CONTAINER_GIVE_UP` (qits-5341): Give up on a container, asked first; its
   * volumes become orphans.
   */
  'give-up-node-container': 'Giving a container of a node up for good',
  /**
   * `node-cleanup.ts` via `NODE_CLEANUP` (qits-5497): on opening a node’s page and with its Refresh.
   */
  'show-node-cleanup': 'A node’s page shows what its agent removed, and what it could not',
  /**
   * `node-maintenance.ts` via `NODE_MAINTENANCE` (qits-5349): on opening a node’s page, after a
   * change of the nodes, and again before a stop of its containers is confirmed.
   */
  'show-node-maintenance': 'A node’s page shows its maintenance windows and whether one holds',
  /** `node-maintenance.ts` via `NODE_MAINTENANCE_PUT` (qits-5349): asked first when it stops. */
  'set-node-maintenance': 'Setting the maintenance window of a node',
  /** `node-maintenance.ts` via `NODE_MAINTENANCE_END` (qits-5349). */
  'end-node-maintenance': 'Ending the maintenance window of a node',
  /** `node-maintenance.ts` via `MAINTENANCE_SCHEDULE_ADD` (qits-5349): asked first when it stops. */
  'add-node-maintenance-schedule': 'Adding a recurring maintenance window to a node',
  /** `node-maintenance.ts` via `MAINTENANCE_OCCURRENCE_END` (qits-5915). */
  'end-node-maintenance-occurrence':
    'Ending a recurring maintenance window of a node for this time only',
  /** `node-maintenance.ts` via `MAINTENANCE_SCHEDULE_REMOVE` (qits-5349). */
  'remove-node-maintenance-schedule': 'Removing a recurring maintenance window of a node',
  /**
   * `node-orphans.page.ts` via `ORPHAN_LIST` (qits-5341): the containers, volumes and services of every
   * node that nobody has a placement for.
   */
  'show-node-orphans':
    'The Orphans page lists the containers, volumes and services nobody has a placement for',
  /** `node-orphans.page.ts` via `ORPHAN_REMOVE` (qits-5341): Remove on an orphan, asked first. */
  'remove-node-orphan': 'Removing an orphaned container, volume or service of a node for good',
  /**
   * `node-services.page.ts` via `SERVICE_LIST`, `SWARM_LIST` and `NODE_SWARM_ROLES` (qits-5769): the
   * services in the Docker swarms of the nodes, and the nodes whose agent reports no swarm.
   */
  'list-node-services': 'The Services page lists the services in every swarm of the nodes',
  /** `node-service.page.ts` via `SERVICE_READ` and `SWARM_STATES` (qits-5769). */
  'show-node-service': 'A service’s page shows its state, its last change and its tasks',
  /** `service-results.ts` via `SERVICE_RESULTS` (qits-5769): its fold opened. */
  'show-node-service-results': 'A service’s page shows what became of its earlier changes',
  /** `node-service.page.ts` via `SERVICE_LOGS` (nodes-76): on-demand running service logs. */
  'show-node-service-logs': 'A service’s page shows the end of the log of its running tasks',
  /**
   * `deployed-services.ts` via `SERVICE_NAMES` (qits-5769): which services of the deployments have a
   * page in the Nodes UI, for the link of a deployment request.
   */
  'find-deployed-services': 'A deployment’s container and a component’s service find their page',
  /** `service-move.ts` via `SERVICE_MOVES` (qits-5941): the newest move of the shown service. */
  'show-service-move': 'A service’s page shows the steps of its move to another node',
  /** `service-move.ts` via `MOVE_SERVICE` with `check` (qits-5941): once for each node. */
  'check-service-move': 'Asking for each node whether a service could move there',
  /** `service-move.ts` via `MOVE_SERVICE` (qits-5941): confirmed first. */
  'move-service': 'Moving a service to another node',
  /** `service-move.ts` (qits-5941): the page of the copy on the other node. Navigates only. */
  'open-other-service-copy': 'A service that moved leads to the page of its other copy',
  /**
   * `node-subnets-read.ts` via `SUBNET_LIST` (qits-5336): the Docker subnets of the nodes, their
   * conflicts and the state of a switch to a swarm.
   */
  'show-node-subnets': 'The Nodes pages show the Docker subnets of the nodes',
  /** The Nodes pages via `SWARM_SUBNET_PUT` (qits-5336): the subnet of a node’s own swarm to come. */
  'edit-node-swarm-subnet': 'Setting the subnet for a swarm of a node',
  /** The Nodes pages via `NODE_SWARM_CREATE` (qits-5336): Switch to swarm. */
  'switch-node-to-swarm': 'Switching a node to a swarm of its own',
  /** `node-mirrors-read.ts` via `MIRROR_LIST` (qits-5792): who runs each node’s mirror and whether it serves. */
  'show-node-mirrors':
    'The Nodes overview shows who runs each machine’s mirror and whether it serves',
  /** `node-mirror.ts` via `NODE_MIRROR_READ` (qits-5792): one node’s mirror, addresses, state and resets. */
  'show-node-mirror': 'A node’s page shows its mirror, who runs it and whether it serves',
  /** `node-mirror.ts` via `NODE_MIRROR_PUT` (qits-5792): switching between runner and agent. */
  'switch-node-mirror': 'Switching who runs a node’s mirror between the runner and the agent',
  /** `node-mirror.ts` via `NODE_MIRROR_RESET` (qits-5792): emptying git, packages or images. */
  'reset-node-mirror': 'Emptying a part of a node’s mirror so it fills again from the platform',
  /** `node-mirror.ts` via `DELETE_MIRROR_RESET` (qits-5792): cancelling a waiting or failed reset. */
  'cancel-node-mirror-reset': 'Taking back an open reset of a part of a node’s mirror',
  /** `node-backup.ts` via `BACKUP_READ` (qits-6063): active backup store host and restore-test nodes. */
  'show-node-backup': 'A node’s page shows its backup store host state and restore-test role',
  /** `node-backup.ts` via `BACKUP_STORE_PUT` (qits-6063): enabling or disabling the :443 backup store host. */
  'toggle-node-backup-store': 'Enabling or disabling a node as the platform backup store host',
  /** `node-backup.ts` via `RESTORE_TEST_PUT` (qits-6063): enabling or disabling off-host restore tests. */
  'toggle-node-restore-test': 'Enabling or disabling a node for off-host restore tests',
  /** `node-managed.ts` via `NODE_IMAGES` (qits-5352): platform-only images on a node. */
  'show-node-images': 'A node’s page lists the platform images its agent manages',
  /** `node-managed.ts` via `NODE_VOLUMES` (qits-5352): platform-only volumes on a node. */
  'show-node-volumes': 'A node’s page lists the platform volumes its agent manages',
  /** `node-managed.ts` via `NODE_CONFIGS` (qits-5352): platform-only configs on a node. */
  'show-node-configs': 'A node’s page lists the platform configs its agent manages',
  /** `node-managed.ts` via `NODE_SECRETS` (qits-5352): platform-only secret names on a node. */
  'show-node-secrets': 'A node’s page lists the platform secret names its agent manages',
  /**
   * `node.page.ts`, `node-containers.ts` and `node-service.page.ts` via `OPEN_NODE_TERMINAL`
   * (qits-5352): opening a shell in a running container or the machine load view (glances).
   */
  'open-node-terminal': 'Opening a container shell or glances terminal on a node',
  /** `node-terminal.page.ts` via `NODE_TERMINAL` (qits-5352): reading a live terminal and attaching. */
  'show-node-terminal': 'A node terminal’s page shows the terminal and attaches its screen',
  /** `node-terminal.page.ts` via `CLOSE_NODE_TERMINAL` (qits-5352): Terminate ends the terminal. */
  'terminate-node-terminal': 'Terminate on a node terminal’s page ends the terminal',
  /** `node-terminal.page.ts` (qits-5352): back link to the service, node or nodes overview. */
  'leave-node-terminal': 'A node terminal’s page leads back to its service, node or the overview',
  /**
   * `public.page.ts` via `PUBLIC_EDGE` (qits-5261): what the public ingress serves, and where that
   * differs from what is declared.
   */
  'show-public-edge': 'The Public page shows what the public ingress serves',
  /**
   * `nodes.page.ts` (qits-5015): a node’s name in the graph opens its page (`node`), Add a node the
   * page to add one (`add`), Orphans the orphans of every node (`orphans`, qits-5341). Navigates only,
   * and names no pact.
   */
  'open-node': 'The Nodes overview’s graph opens a node, and Add a node the page to add one',
  /** `node-list.ts` (qits-5015): a listed node’s name opens its page. Navigates only, and names no pact. */
  'open-listed-node': 'A node in the Nodes overview’s lists opens its page',
  /**
   * `node.page.ts` (qits-5015): back to the overview from a node that is none (`overview`), from a
   * target that has not joined to its invite (`add`), and from a machine of a swarm to the services
   * (`services`, qits-5769). Navigates only, and names no pact.
   */
  'leave-node': 'A node’s page leads to the overview or to its invite',
  /**
   * `node-orphans.page.ts` (qits-5341): an orphan’s node opens its page. Navigates only, and names no
   * pact.
   */
  'leave-node-orphans': 'An orphan’s node opens the node’s page',
  /**
   * `unreported-node.ts` (qits-5769): a node that reports no swarm opens its page. Navigates only,
   * and names no pact.
   */
  'open-unreported-node': 'A node named on the Services page opens its page',
  /**
   * `swarm-services.ts` (qits-5769): a service opens its page (`service`), one that is not taken over
   * the swarm's old page (`old`), a machine its node's (`node`), and the number of orphans the Orphans
   * page (`orphans`). Navigates only, and names no pact.
   */
  'open-node-service': 'A service in the list of a swarm opens its page',
  /**
   * `node-service.page.ts` (qits-5769): back to the services (`list`), and a task's node (`node`).
   * Navigates only, and names no pact.
   */
  'leave-node-service': 'A service’s page leads back to the services and to its tasks’ nodes',
  /**
   * `node-services.page.ts` (qits-6098): "See all services" on the Services page filtered to an
   * unknown or non-swarm node clears `?node=` and shows all swarms. Navigates only, and names no
   * pact.
   */
  'clear-node-services-filter':
    '“See all services” on a filtered Services page clears the node filter',
  /** `service-result.ts` (qits-5769): a failed task's node. Navigates only, and names no pact. */
  'open-failed-task-node': 'The node of a failed task opens its page',
  /**
   * `service-links.ts` (qits-5769): the component a service is built from (`component`), and its
   * project's deployment requests (`requests`). Navigates only, and names no pact.
   */
  'open-service-application': 'A service’s page leads to its component and deployment requests',
  /**
   * `node-add.page.ts` (qits-5015): Done and the way back open the overview. Navigates only, and names
   * no pact.
   */
  'leave-add-node': 'The page to add a node leads back to the overview',
  /**
   * `shell.layout.ts`: a section in the sidebar of a project opens it, one exit per section (Ideas,
   * Components, Deployments, Observability, Events). Navigates only, and
   * names no pact (epic qits-2000).
   */
  'open-sidebar-section': 'A section in the sidebar opens the section’s page',
  /**
   * `shell.layout.ts` (qits-5892): Work and Releases in the sidebar with no project open, the work
   * and the releases of all projects, or of those the filter there chose. Navigates only.
   */
  'open-sidebar-all-projects': 'Work or Releases in the root sidebar opens all projects’ pages',
  /**
   * `shell.layout.ts`: a work section's page listed below Work in the sidebar opens it, one exit
   * per `WORK_TABS` entry. Navigates only, and names no pact (epic qits-2000).
   */
  'open-sidebar-work-page': 'A work page below Work in the sidebar opens that page',
  /**
   * `shell.layout.ts`: an Observability page listed below Observability in the sidebar opens it,
   * one exit per page (qits-3215: Rules; qits-2313: Logs; qits-2339: Errors; qits-2340: Metrics;
   * qits-3830: Memory; qits-2341: Slow spans; qits-2342: Traces). Navigates only, and names no pact.
   */
  'open-sidebar-observability-page':
    'An Observability page below Observability in the sidebar opens that page',
  /**
   * `shell.layout.ts`: a Releases page listed below Releases in the sidebar opens it, one exit per
   * page (qits-2482: Requests, Builds, Flaky tests). Navigates only, and names no pact.
   */
  'open-sidebar-releases-page': 'A Releases page below Releases in the sidebar opens that page',
  /**
   * `component-search.ts`: a repository the Components section's Search lists opens its page,
   * `projects/:slug/components/:repo`, by a click or Enter (qits-2491). Navigates only, and names
   * no pact.
   */
  'open-component-search': 'Choosing a match of the Components search opens its repository',
  /**
   * `component-search.ts` via `PROJECT_REPOSITORY_NAMES` (qits-2491): the Components section's
   * Search reads the project's repositories' names once the field is first focused, and lists
   * those whose name holds the typed text.
   */
  'search-components': 'The Components search lists the project’s repositories matching the text',
  /**
   * `shell.layout.ts`: a Deployments page listed below Deployments in the sidebar opens it, one
   * exit per page (qits-2315: Requests). Navigates only, and names no pact.
   */
  'open-sidebar-deployments-page':
    'A Deployments page below Deployments in the sidebar opens that page',
  /**
   * `shell.layout.ts`: the top bar's desk icon, at its right end and at every width (qits-2792),
   * opens the Desk, on every page (qits-2484, qits-5417). Navigates only, and names no pact.
   */
  'open-project-desk': 'The top bar’s desk icon opens the Desk',
  /**
   * `shell.layout.ts`: Settings, with the gear's icon, at the sidebar's foot (the top bar's gear
   * until qits-2792) opens the open project's settings (`setup`). Navigates only, and names no pact
   * (epic qits-2000).
   */
  'open-project-settings': 'The sidebar’s Settings opens the project’s settings',
  /**
   * `shell.layout.ts`: the sidebar's Network access entry, shown with no project open only
   * (qits-2485), opens the Network access page, `network-access` (qits-2262, qits-3060). Navigates
   * only, and names no pact.
   */
  'open-sidebar-network-access': 'The sidebar’s Network access entry opens the Network access page',
  /**
   * `shell.layout.ts`: the sidebar's IdP admin, a global section shown with no project open, opens
   * the IdP admin section (`idp`, which opens the clients; qits-2481). Navigates only, and names no
   * pact.
   */
  'open-sidebar-idp': 'The sidebar’s IdP admin entry opens the IdP admin section',
  /**
   * `shell.layout.ts`: the IdP admin section's pages, listed below the sidebar's IdP admin while
   * the section is open, open their page (Clients, Users, Signed-in devices; qits-2481, qits-6073).
   * Navigates only, and names no pact.
   */
  'open-sidebar-idp-page': 'An IdP admin page below the sidebar’s IdP admin opens it',
  /**
   * `shell.layout.ts`: the sidebar's Projects, the first global entry shown with no project open,
   * opens the project picker (`projects`, qits-2532). Navigates only, and names no pact.
   */
  'open-sidebar-projects': 'The sidebar’s Projects entry opens the project picker',
  /**
   * `shell.layout.ts`: the sidebar's Events, a global entry shown with no project open, opens the
   * platform's events across every project (`events`, qits-2906). Navigates only, and names no
   * pact.
   */
  'open-sidebar-events': 'The sidebar’s Events entry opens the events across every project',
  /**
   * `shell.layout.ts`: the sidebar's Agents, a global entry shown with no project open, opens the
   * agents and workspaces of all projects (`agents`, qits-5418). Navigates only, and names no pact.
   */
  'open-sidebar-agents': 'The sidebar’s Agents entry opens the agents of all projects',
  /**
   * `shell.layout.ts`: an Agents page listed below Agents in the sidebar opens that page
   * (qits-6016: Workers). Navigates only, and names no pact.
   */
  'open-sidebar-agents-page': 'An Agents page below the sidebar’s Agents entry opens that page',
  /**
   * `shell.layout.ts`: the sidebar's System, a global section shown with no project open, opens
   * the System section (`system`, which opens the swarm's services; qits-2344). Navigates only,
   * and names no pact.
   */
  'open-sidebar-system': 'The sidebar’s System entry opens the System section',
  /**
   * `shell.layout.ts`: the sidebar's Mirror, a global section shown with no project open, opens
   * the Mirror section (`mirror`, which opens the Caches page; qits-2357, qits-2479). Navigates only, and
   * names no pact.
   */
  'open-sidebar-mirror': 'The sidebar’s Mirror entry opens the Mirror section',
  /**
   * `shell.layout.ts`: the sidebar's Orchestrator, a global section shown with no project open,
   * opens the Orchestrator section (`orchestrator`, which opens the gc process; qits-2359).
   * Navigates only, and names no pact.
   */
  'open-sidebar-orchestrator': 'The sidebar’s Orchestrator entry opens the Orchestrator section',
  /**
   * `shell.layout.ts`: the sidebar's Toggles, a global section shown with no project open, opens
   * the Toggles section (`toggles`, qits-2704). Navigates only, and names no pact.
   */
  'open-sidebar-toggles': 'The sidebar’s Toggles entry opens the Toggles section',
  /**
   * `toggles.page.ts`: a toggle's slug opens its rule editor (qits-2704). Navigates only, and
   * names no pact.
   */
  'open-toggle': 'A toggle of the Toggles list opens its rule editor',
  /**
   * `toggle.page.ts`: the editor's back link returns to the Toggles list (qits-2704). Navigates
   * only, and names no pact.
   */
  'back-to-toggles': 'The rule editor’s back link returns to the Toggles list',
  /**
   * `toggle.page.ts`: adding a USER or TIME rule, removing one, moving one up or down and changing
   * a rule's value, subjects or instant, all in the editor's draft (qits-2704). Sends nothing until
   * Save, and names no pact.
   */
  'edit-toggle-rules': 'Editing a toggle’s ordered rules changes the draft until Save',
  /**
   * `toggle.page.ts`: after a 409, Reload reads the toggle again and drops the draft (qits-2704).
   * The read is `show-toggle`'s; this names no pact of its own.
   */
  'reload-toggle-rules': 'After a conflicting save, Reload shows the rules someone else saved',
  /**
   * `shell.layout.ts`: the Mirror section's pages, listed below the sidebar's Mirror while the
   * section is open, open their page (Caches, OCI upstreams; qits-2479). Navigates only, and names
   * no pact.
   */
  'open-sidebar-mirror-page': 'A Mirror page below the sidebar’s Mirror entry opens that page',
  /**
   * `shell.layout.ts`: the System section's pages, listed below the sidebar's System while the
   * section is open, open their page (Services, Nodes; qits-2346; Configs, qits-2348; Targets,
   * qits-2351; Signing keys, qits-4182; Egress secrets, qits-5777). Navigates only, and names no
   * pact.
   */
  'open-sidebar-system-page': 'A System page below the sidebar’s System entry opens that page',
  /**
   * `shell.layout.ts`: a process listed below the sidebar's Orchestrator while the section is open
   * opens its page, `orchestrator/processes/<kind>` (qits-2480: Garbage collection, `gc`;
   * qits-2490: Manifest scan, `scan`, and SBOM check, `sbom-check`). Navigates only, and names no
   * pact.
   */
  'open-sidebar-orchestrator-page':
    'A process below the sidebar’s Orchestrator entry opens that process’s page',
  /**
   * `shell.layout.ts`, rendered by `ui-breadcrumbs`: the trail names the sidebar's layers, one crumb
   * each (qits-2570), and every crumb before the last (in the trail and in the "…" panel) opens its
   * layer's landing page: the brand home (`home`; `nodes` in the Nodes UI, qits-5015), the project its page (`project`), and the
   * repository its Overview (`repository`). The last crumb, and the brand alone, are where the user
   * is and lead nowhere. Navigates only, and names no pact (epic qits-2000).
   */
  'follow-breadcrumb': 'A breadcrumb before the last opens its layer’s landing page',
  /**
   * `platform-uis.ts`, rendered by `ui-breadcrumbs` (qits-5015): the menu beside the heading's brand
   * opens another UI, Qits (home), Nodes or Public. Navigates only, and names no pact.
   */
  'switch-ui': 'The heading’s menu opens another application',
  /**
   * `shell.layout.ts` (qits-5015, qits-5769, qits-6098): the Nodes UI's pages in the sidebar,
   * Overview, Services (with per-node active-swarm submenus, `serviceNode`), Orphans (qits-5341)
   * and Add a node. Navigates only, and names no pact.
   */
  'open-sidebar-nodes-page': 'The sidebar opens a page of Nodes',
  /**
   * `shell.layout.ts` (qits-5261): the Public UI's one page in the sidebar, Overview. Navigates only,
   * and names no pact.
   */
  'open-sidebar-public-page': 'The sidebar opens the page of Public',
  /**
   * `agents-menu.ts`: an agent's item in the sidebar's agents menu opens the agent's page.
   * Navigates only, and names no pact (epic qits-2000).
   */
  'open-menu-agent': 'An agent in the agents menu opens the agent’s page',
  /**
   * `bumps-menu.ts`: an owed bump's repository in the top bar's bumps menu opens that component's
   * release requests in the open project (qits-4019). Navigates only, and names no pact.
   */
  'open-menu-bump': 'A bump in the bumps menu opens its component’s release requests',
  /**
   * `agents-menu.ts`: a wait's subject in the agents menu opens its page, one exit per kind: the
   * release request, the work item, the item whose comments it waits on, or a CI run's step
   * (qits-4063). Navigates only, and names no pact (epic qits-2000).
   */
  'open-menu-agent-wait': 'What an agent waits on, in the agents menu, opens its request or item',
  /**
   * `agents-menu.ts`: the action beside an agent needing a person in the agents menu: Prompt agent
   * opens its Chat tab, Open item its work item, an overdue release request the request, an
   * overdue CI run its step (qits-4063). Navigates only, and names no pact (epic qits-2000).
   */
  'act-on-menu-agent-attention':
    'The action beside an agent needing a person, in the agents menu, opens its chat, item or request',
  /**
   * `agents-menu.ts`: the agents menu's "All agents" opens the Agents page. Navigates
   * only, and names no pact (epic qits-2000).
   */
  'open-all-agents': 'All agents in the agents menu opens the Agents page',
  /**
   * `release-menu.ts`: a request in the top bar's lightning menu opens the request's page, at the
   * check that needs a person when one does (its anchor as the fragment). Navigates only, and
   * names no pact (epic qits-2000).
   */
  'open-menu-release-request': 'A request in the lightning menu opens the request’s page',
  /**
   * `repository-code.page.ts` and `repository-commits.page.ts` via `REPOSITORY_BRANCHES`
   * (qits-3051): the default branch and the branches, for the Rev and Branch selects.
   */
  'show-repository-branches': 'The Code and Commits pages read the repository’s branches',
  /** `repository-code.page.ts` via `REPOSITORY_TAGS` (qits-3051): the tags in the Rev select. */
  'show-repository-tags': 'The Code page offers the repository’s tags as revs',
  /** `repository-code.page.ts` via `REPOSITORY_TREE` (qits-3051): every file at the rev. */
  'show-repository-tree': 'The Code page draws the repository’s tree at a rev',
  /** `repository-code.page.ts` via `REPOSITORY_FILE` (qits-3051): the chosen file's text. */
  'show-repository-file': 'The Code page shows the chosen file at the rev',
  /** `repository-commits.page.ts` via `BRANCH_COMMITS` (qits-3051): a branch's commits. */
  'show-branch-commits': 'The Commits page lists a branch’s commits',
  /**
   * `orphaned-repositories.page.ts` via `STORED_REPOSITORIES` (qits-3051): every repository the
   * git host stores.
   */
  'show-stored-repositories': 'The orphaned repositories page lists what the git host stores',
  /**
   * `orphaned-repositories.page.ts` via `PLATFORM_REPOSITORIES` (qits-3051): every repository the
   * platform names, so the rest are orphaned.
   */
  'show-platform-repositories': 'The orphaned repositories page reads the platform’s repositories',
  /**
   * `repository-commits.page.ts` and `repository-commit.page.ts`: Files, and Browse this commit,
   * open the Code page at the same rev (qits-3051). Navigates only, and names no pact.
   */
  'open-repository-code': 'The Commits pages open the Code page at the same rev',
  /**
   * `repository-code.page.ts` and `repository-commit.page.ts`: Commits opens the branch's
   * commits (qits-3051). Navigates only, and names no pact.
   */
  'open-repository-commits': 'The Code and commit pages open the branch’s commits',
  /**
   * `release-history.ts` on the Commits page: a release opens its release request (qits-5175).
   * Navigates only, and names no pact.
   */
  'open-history-release': 'A release in the Commits page opens its release request',
  /**
   * `commit-cards.ts` on the Commits page: a commit opens its page (qits-3051). Navigates
   * only, and names no pact.
   */
  'open-repository-commit': 'A commit in the Commits page opens its page',
  /**
   * `release-request-view.ts`: “View the tag in Code” opens the Code page at the release's tag,
   * and “The released commit” the commit's page (qits-3051; they opened qits-githost-frontend).
   * Navigates only, and names no pact.
   */
  'open-release-code': 'A released request opens its tag and commit in the Code pages',
  /**
   * `project-setup.page.ts`: Orphaned repositories opens the page of what the git host stores and
   * no project names (qits-3051). Navigates only, and names no pact.
   */
  'open-orphaned-repositories': 'Setup opens the orphaned repositories page',
  /**
   * `repository-code.page.ts`: the Rev select, and “Go to the default branch” under a missing
   * rev, open the Code page at another rev (qits-3051). Navigates only, and names no pact.
   */
  'pick-code-rev': 'Picking a rev on the Code page shows the tree at that rev',
  /**
   * `repository-code.page.ts`: a file in the tree opens it at the same rev (qits-3051). Navigates
   * only, and names no pact.
   */
  'open-code-file': 'A file in the Code page’s tree opens it',
  /**
   * `repository-commits.page.ts`: the Branch select shows another branch's commits (qits-3051).
   * Navigates only, and names no pact.
   */
  'pick-commits-branch': 'Picking a branch on the Commits page lists its commits',
  /**
   * `project-setup.page.ts` via `RECONCILE_REPOSITORIES` (qits-3054, from qits-projects-frontend):
   * Reconcile from the wrapper adopts, creates and re-classifies the project's repositories after
   * its `.gitmodules`, and reports each entry.
   */
  'reconcile-repositories':
    'Setup’s Reconcile from the wrapper reconciles the project’s repositories',
  /**
   * `create-repository.page.ts` via `CREATE_REPOSITORY` (qits-3054): Add it to the project adds a
   * blank repository (the githost attaches none, qits-3841) and opens the Components page; a
   * refusal keeps the form.
   */
  'create-repository': 'Add it to the project on the new repository form adds a repository',
  /**
   * `create-repository.page.ts`: Cancel goes back to Setup (qits-3054). Navigates only, and names
   * no pact.
   */
  'cancel-repository-create': 'Cancel on the new repository form goes back to Setup',
  /**
   * `project-setup.page.ts`: New repository opens the new repository form (qits-3054). Navigates
   * only, and names no pact.
   */
  'open-repository-create': 'Setup’s New repository opens the new repository form',
  /**
   * `project-repositories.page.ts`: the Components page's New repository opens the new repository
   * form (qits-3054). Navigates only, and names no pact.
   */
  'open-components-repository-create':
    'The Components page’s New repository opens the new repository form',
  /**
   * `backup-token-alert.ts` (shown on `project-repositories.page.ts`): the Components page's
   * backup token alert opens the platform's Egress secrets page at `#PROJECT_<SLUG>_GITHUB_BACKUP`
   * (qits-5777). Navigates only, and names no pact.
   */
  'open-backup-token-secret':
    'The Components page’s backup token alert opens the project’s secret on the Egress secrets page',
  /**
   * `agent-configuration.page.ts` via `AGENT_SURFACES` (qits-3054): the agent configuration lists
   * every session surface.
   */
  'list-agent-surfaces': 'The agent configuration lists every session surface',
  /**
   * `agent-surface.page.ts` via `AGENT_CAPABILITIES` (qits-3054): a surface's model and effort
   * controls follow what the harnesses reported. `agents-workers.page.ts` reads it, too (qits-5618):
   * which harness nobody is signed in to.
   */
  'show-agent-capabilities': 'A surface’s model and effort controls show what the harnesses offer',
  /**
   * `agent-configuration.page.ts`: External MCP servers opens the catalog (qits-3054). Navigates
   * only, and names no pact.
   */
  'open-agent-mcp-catalog': 'External MCP servers opens the MCP server catalog',
  /**
   * `agent-configuration.page.ts`: a surface's row opens its page (qits-3054). Navigates only, and
   * names no pact.
   */
  'open-agent-surface': 'A session surface’s row opens its configuration',
  /**
   * `agent-surface.page.ts`: External MCP servers opens the catalog (qits-3054). Navigates only,
   * and names no pact.
   */
  'open-agent-surface-catalog': 'A surface’s External MCP servers opens the catalog',
  /**
   * `agent-surface.page.ts`: “← All session surfaces” goes back to the list (qits-3054). Navigates
   * only, and names no pact.
   */
  'leave-agent-surface': 'A surface’s back link opens the agent configuration',
  /**
   * `agent-surface.page.ts`: Skills and subagents opens the surface's reserved page (qits-3054).
   * Navigates only, and names no pact.
   */
  'open-agent-surface-skills': 'Skills and subagents opens the surface’s skills page',
  /**
   * `agent-surface-skills.page.ts`: the back link opens the surface again (qits-3054). Navigates
   * only, and names no pact.
   */
  'leave-agent-surface-skills': 'The skills page’s back link opens its surface',
  /**
   * `agent-mcp-catalog.page.ts`: “← All session surfaces” goes back to the list (qits-3054).
   * Navigates only, and names no pact.
   */
  'leave-agent-mcp-catalog': 'The catalog’s back link opens the agent configuration',
  /**
   * `shell.layout.ts`: the sidebar's Agent configuration entry, shown with no project open only,
   * opens `agent-configuration` (qits-3054). Navigates only, and names no pact.
   */
  'open-sidebar-agent-configuration':
    'The sidebar’s Agent configuration entry opens the agent configuration',
  /**
   * `work-item.page.ts`: the Refinement room action opens the item's room page (qits-3086).
   * Navigates only, and names no pact.
   */
  'open-refinement-room': 'The work item page’s Refinement room opens the item’s refinement room',
  /**
   * `refinement-room.page.ts` via `WORK_REFINEMENT` and `PROJECT_REFINEMENTS` (qits-3086): the room
   * page finds the item's room (or none) and the project's other rooms.
   */
  'show-refinement-room': 'The refinement room shows the item’s room, its session and its peers',
  /** `refinement-room.page.ts` via `START_WORK_REFINEMENT`: Start refining opens the room. */
  'start-refinement-room': 'Start refining opens the item’s refinement room, or says why not',
  /**
   * `refinement-room.page.ts` (on entry) and `room-session.ts` (Start) via `ENSURE_REFINEMENT`:
   * the room's session is asked for from the desk.
   */
  'ensure-refinement-session': 'Entering a room, or Start, asks the desk for the room’s session',
  /** `room-session.ts` via `STOP_REFINEMENT`: Stop ends the session; the room stays. */
  'stop-refinement-session': 'Stop ends the room’s session and keeps the room',
  /** `room-session.ts` via `DISCARD_ROOM`: Discard, confirmed, tears the room down. */
  'discard-refinement-room':
    'Discarding a refinement room tears down its session, draft and designs',
  /** `refinement-room.page.ts`: the room's tabs (`?tab=`). Navigates only, and names no pact. */
  'switch-refinement-tab': 'The refinement room’s tabs switch between its views',
  /** `refinement-room.page.ts`: the back link, and a move done, open the item. Navigates only. */
  'leave-refinement-room': 'The refinement room’s back link opens the item’s page',
  /** `refinement-room.page.ts`: a peer room's link opens that room's Chat. Navigates only. */
  'open-refinement-peer': 'A peer room in the refinement room opens that room',
  /** `room-designs.ts` via `REFINEMENT_DESIGNS`: the Designs tab lists the room's designs. */
  'show-refinement-designs': 'The Designs tab lists the room’s designs',
  /** `room-designs.ts` via `REFINEMENT_DESIGN`: opening a design shows its document in a frame. */
  'open-refinement-design': 'Opening a design shows its frozen page',
  /** `room-designs.ts` via `ADD_REFINEMENT_DESIGN`: Add design saves a pasted HTML document. */
  'add-refinement-design': 'Add design saves a titled HTML page to the room',
  /** `room-designs.ts` via `UPDATE_REFINEMENT_DESIGN`: Rename rewrites the design's title. */
  'rename-refinement-design': 'Renaming a design rewrites it from the version read',
  /** `room-designs.ts` via `DELETE_REFINEMENT_DESIGN`: Delete, confirmed, removes a design. */
  'delete-refinement-design': 'Deleting a design removes it from the room',
  /**
   * `room-chat.ts` via `REFINEMENT_PROMPT_DRAFT` and `REFINEMENT_ATTACHMENTS` (the page's): the
   * Chat tab restores the saved prompt and shows the room's images.
   */
  'show-refinement-prompt': 'The room’s Chat tab restores its prompt draft and shows its images',
  /** `room-chat.ts` via `SAVE_REFINEMENT_PROMPT_DRAFT`: typing saves the room's draft. */
  'save-refinement-prompt': 'Typing a prompt in the room saves it as the room’s draft',
  /** `room-chat.ts` via `DELETE_REFINEMENT_PROMPT_DRAFT`: Discard throws the draft away. */
  'discard-refinement-prompt': 'Discarding the room’s prompt draft deletes it',
  /**
   * `room-chat.ts`: Send hands the prompt to the session over its chat socket, then deletes the
   * draft (`DELETE_REFINEMENT_PROMPT_DRAFT`).
   */
  'send-refinement-prompt': 'Sending a prompt in the room hands it to the session',
  /** `room-chat.ts` via `ADD_REFINEMENT_ATTACHMENT`: a pasted or chosen image is added. */
  'add-refinement-image': 'Pasting or choosing an image adds it to the room',
  /** `room-chat.ts`, `room-sketch.ts` via `DELETE_REFINEMENT_ATTACHMENT`: Delete removes an image. */
  'delete-refinement-image': 'Deleting an image removes it from the room',
  /** `room-sketch.ts` via `ADD_REFINEMENT_ATTACHMENT` (`source: SKETCH`): Save as new. */
  'save-refinement-sketch': 'Saving a sketch adds it to the room’s images',
  /** `room-sketch.ts` via `REPLACE_REFINEMENT_ATTACHMENT`: Save over an opened sketch. */
  'replace-refinement-sketch': 'Saving an opened sketch replaces it in place',
  /**
   * `room-session-tree.ts` via `ROOM_AGENT_SESSIONS` (qits-3089, qits-4855, qits-workspaces'
   * `listAgentSessions`): the Session tab lists the sessions of the room's agent.
   */
  'show-refinement-sessions':
    'The room’s Session tab lists the room’s sessions and their sub-agents',
  /**
   * `project-builds.page.ts` via `PROJECT_RELEASE_STEPS` (qits-3953, qits-release's
   * `listReleaseSteps`): the Builds page lists the step runs of the chosen projects, or of all, in the order they
   * run: running, next, waiting with the reason, and the newest finished.
   */
  'show-project-builds':
    'The Builds page lists what runs, what runs next, what waits and what ended',
  /**
   * `project-builds.page.ts`: a step's phase and name opens its page, with its log (qits-3953).
   * Navigates only, and names no pact.
   */
  'open-release-step': 'A step on the Builds page opens its page with its log',
  /**
   * `project-builds.page.ts`: a step's request id opens the request's page (qits-3953). Navigates
   * only, and names no pact.
   */
  'open-build-request': 'A step’s request id on the Builds page opens the request',
  /**
   * `flaky-tests.page.ts` via `PROJECT_FLAKY_TESTS` (qits-4741, `listFlakyTests`): the
   * flaky tests of the chosen projects, or of all, with how often each failed, its newest failure and its ticket.
   */
  'show-flaky-tests': 'The Flaky tests page lists the flaky tests with their tickets',
  /**
   * `flaky-tests.page.ts`: a flaky test's ticket opens its work item, the request it failed in opens
   * that request (qits-4741). Navigates only, and names no pact.
   */
  'open-flaky-test-work': 'A flaky test’s ticket or request opens it',
  /**
   * `build-step.page.ts` via `PROJECT_RELEASE_STEP` (qits-3953, `getReleaseStep`): one step
   * run with its request, target, memory, times and place in the queue.
   */
  'show-release-step': 'A build step’s page shows the step, its place in the queue and its facts',
  /**
   * `step-log.ts` via `RELEASE_STEP_LOG` (qits-3953, `getReleaseRequestStepLog`): the step's log,
   * live while it runs, the stored tail after it failed.
   */
  'show-release-step-log': 'A build step’s page shows the step’s log',
  /**
   * `build-step.page.ts`: “← Builds” goes back to the Builds page (qits-3953). Navigates only, and
   * names no pact.
   */
  'leave-release-step': '“← Builds” on a build step goes back to the Builds page',
  /**
   * `build-step.page.ts`: the step's request id opens the request's page (qits-3953). Navigates
   * only, and names no pact.
   */
  'open-build-step-request': 'A build step’s request id opens the request',
  /**
   * `build-step.page.ts` via `CANCEL_RELEASE_STEP` (qits-3953, `cancelReleaseRequestStep`):
   * Cancel, confirmed, stops a live step; a 409 says why it cannot.
   */
  'cancel-release-step': 'Cancel on a live build step stops it',
  /**
   * `build-step.page.ts` via `RERUN_RELEASE_STEP` (qits-3953, `rerunReleaseRequestStep`): Rerun on
   * an ended step runs its pipeline again and opens the step the service answers; a 409 says why
   * it cannot.
   */
  'rerun-release-step': 'Rerun on an ended build step runs its pipeline again',
  /**
   * `release-request-view.ts`: Builds on a release request opens the Builds page narrowed to the
   * request (`?request=`, qits-3953). Navigates only, and names no pact.
   */
  'open-request-builds': 'Builds on a release request opens the Builds page for that request',
  /**
   * `release-request-view.ts`: the step a release request runs now (its placement line) and, on a
   * failed build, the failing step's "Open step" open the step's page with its terminal output
   * (qits-4008); `release-tests.ts`: so does the step of a build that failed though no test did
   * (qits-5226). Navigates only, and names no pact.
   */
  'open-request-step': 'A step a release request names opens its page with its terminal output',
  /**
   * `release-builds.ts`: a step chip on a release request's Builds tab opens the step's page with
   * its terminal output (qits-4009). Navigates only, and names no pact.
   */
  'open-fold-step': 'A step on a release request’s Builds tab opens its page with its output',
  /**
   * `agents-archive.page.ts` via `ARCHIVED_AGENTS` (qits-6022, `listAgents?state=ARCHIVED`): the
   * Agents Archive page lists older (REMOVED and OBSOLETE) agents newest-first with filters and
   * pagination.
   */
  'show-archived-agents': 'The Agents Archive page lists older agents newest-first',
  /**
   * `agents-archive.page.ts`: a row on the Agents Archive page opens that agent's page (qits-6022).
   * Navigates only, and names no pact.
   */
  'open-archived-agent': 'An archived agent row opens that agent’s page',
  /**
   * `agent-chat.page.ts` via `AGENT_SESSIONS` and `ARCHIVED_AGENT_TRANSCRIPT` (qits-6022,
   * `listAgentSessions` and `getAgentTranscript`): an ended agent's Chat tab shows its archived
   * session transcripts.
   */
  'show-agent-archived-chat': 'An ended agent’s Chat tab shows its archived session transcripts',
  /**
   * `project-deployments.page.ts` via `DEPLOYED_APPLICATIONS`, `PROJECT_TIER_DEPLOYMENTS`,
   * `SERVICE_HOMES`, `SERVICE_LIST` and `PROJECT_PACT_EDGES` (qits-6077): the Deployments page
   * shows one status tile per deployed application of the project and draws Pact dependency edges
   * when a tile is selected.
   */
  'show-project-deployments':
    'The Deployments page shows the project’s deployment status tiles and Pact dependency edges',
  /**
   * `project-deployments.page.ts` (qits-6077): the header Requests action opens the project's
   * Deployment requests page. Navigates only, and names no pact.
   */
  'open-project-deployment-requests':
    'Requests on the Deployments page opens the project’s deployment requests',
  /**
   * `deployment-graph.ts` (qits-6077): a deployment tile opens its repository's overview, its
   * active release's deployment requests, or its swarm service's detail page. Navigates only, and
   * names no pact.
   */
  'open-deployment-tile-link':
    'A deployment tile opens its component, its active release’s deployment requests or its swarm service',
  /**
   * `idp-clients.page.ts` via `IDP_SERVICE_CLIENTS` (qits-6073, `listServiceClients`): the IdP
   * Clients page lists the service clients this identity provider issues tokens to.
   */
  'show-idp-clients':
    'The Clients page lists the service clients the identity provider issues tokens to',
  /**
   * `idp-users.page.ts` via `IDP_USERS` (qits-6073, `listUsers`): the IdP Users page lists the
   * people with an account on the identity provider and their roles.
   */
  'show-idp-users': 'The Users page lists the people with an account on the identity provider',
  /**
   * `idp-users.page.ts` via `IDP_INVITATIONS` (qits-6073, `listRegisterTokens`): the IdP Users
   * page lists every register/device token ever minted.
   */
  'show-idp-invitations': 'The Users page lists every invitation and device token minted',
  /**
   * `idp-users.page.ts` via `IDP_INVITE_USER` (qits-6073, `mintRegisterToken`): Invite a person
   * mints a one-time invitation link that connects the person's first device.
   */
  'invite-idp-user': 'Invite a person on the Users page mints a one-time invitation link',
  /**
   * `idp-users.page.ts` via `IDP_REVOKE_INVITATION` (qits-6073, `revokeRegisterToken`): Revoke on
   * an open invitation ends it so whoever holds it cannot use it any more.
   */
  'revoke-idp-invitation': 'Revoke on an open invitation ends it so it cannot be used',
  /**
   * `idp-devices.page.ts` via `IDP_DEVICES` (qits-6073, `listDevices`): the Signed-in devices page
   * lists the account's credential families.
   */
  'show-idp-devices': 'The Signed-in devices page lists the account’s credential families',
  /**
   * `idp-devices.page.ts` via `IDP_REVOKE_DEVICE` (qits-6073, `revokeDevice`): Revoke on a
   * credential family ends its session.
   */
  'revoke-idp-device': 'Revoke on a credential family ends its session',
  /**
   * `idp-devices.page.ts` via `IDP_REMEMBERED_DEVICES` (qits-6073, `listRememberedDevices`): the
   * Signed-in devices page lists the account's remembered browsers.
   */
  'show-idp-remembered-devices':
    'The Signed-in devices page lists the account’s remembered browsers',
  /**
   * `idp-devices.page.ts` via `IDP_REVOKE_REMEMBERED_DEVICE` (qits-6073, `revokeRememberedDevice`):
   * Revoke on a remembered browser forgets it.
   */
  'revoke-idp-remembered-device': 'Revoke on a remembered browser forgets it',
  /**
   * `idp-devices.page.ts` via `IDP_PASSKEYS` (qits-6073, `listPasskeys`): the Signed-in devices
   * page lists the account's registered WebAuthn passkeys.
   */
  'show-idp-passkeys': 'The Signed-in devices page lists the account’s registered passkeys',
  /**
   * `idp-devices.page.ts` via `IDP_DELETE_PASSKEY` (qits-6073, `deletePasskey`): Remove on a
   * passkey deletes it immediately unless it is the account's only way to sign in.
   */
  'delete-idp-passkey': 'Remove on a passkey deletes it from the account',
} as const;

/** A slug from {@link INTERACTIONS}. A slug that is not in the catalog does not compile. */
export type InteractionSlug = keyof typeof INTERACTIONS;

/**
 * The library's typing seam (`@qits/angular`'s `QitsApp`): `outcomes()` takes only a slug of
 * {@link INTERACTIONS}, so an unknown one does not compile. `route-paths.ts`, which augments
 * `routePath`, is generated, so this half lives here.
 */
declare module '@qits/angular' {
  interface QitsApp {
    interaction: InteractionSlug;
  }
}
