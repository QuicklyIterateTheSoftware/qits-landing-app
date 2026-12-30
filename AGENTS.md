# AGENTS.md

Notes for agents working in this repository. `README.md` covers what the app is and how to run it.
This file covers the rules that are easy to break.

## Where code lives

- `src/app/ui/components/<component>/`: dumb, presentational components (`stat`, `spinner`,
  `card`, …). Inputs and projected content only; they know nothing about projects, statuses or
  stores. Each has its own plain spec and a screenshot spec with inline data.
- `src/app/routes/`: the routed components, on a tree that mirrors the URL (`:param` is a
  directory `[param]`). A route's full path (parents joined, `''` skipped) is the directory of its
  component: `work/archive` is
  `routes/work/archive/work-archive.page.ts`. A routed component is a page,
  `<name>.page.ts` with class `<Name>Page`; one with child routes is a layout, `<name>.layout.ts`
  with class `<Name>Layout` (`routes/work/work.layout.ts`). Nothing else
  that is a component lives here. `app.routes.ts` loads every page lazily (`loadComponent`). The
  `@qits/angular` lint rules `qits/page-location`, `qits/page-suffix` and
  `qits/route-matches-directory` check this.
- `src/app/layout/` (`$layout/…`): the page frame. A layout shared by many routes lives here
  instead of under `routes/` (the shell: `layout/shell/shell.layout.ts`); the lint rules allow it
  only because `tsconfig.json` defines the `$layout` alias. Also the non-routed page structure
  (`layout/page-layout/`: header, pinned actions, content).
- `src/app/patterns/<domain>/<component>/`: smart components that are not routed (menus, cards,
  board nodes, toasts, such as `patterns/projects/project-card/`). They read stores and map the
  data onto `ui/components`. Specs sit beside each component.
- `src/app/core/<domain>/`: state, services and pure functions (stores and their `*.consumes.ts`
  and pact specs, `selected-project.ts`, `work-statuses.ts`, the session guard in `core/auth/`).

A release request's states have one list, `core/projects/release-request-states.ts` (qits-5171): what
the menu, the chips, the filters and the actions do by a state asks its functions. A new state is one
entry there; never write another set of states.

## Live domain events

`core/events/domain-events.ts` (`DomainEvents`) is the app's ONE live connection to qits-events:
an `EventSource` on qits-events' origin, `/events/api/stream?names=…` (`*` is every event). Stores and menus call
`on(names)` instead of opening a stream of their own; the service keeps the union of the names its
subscribers want, reopens the stream when that changes (debounced), reopens a stream the browser
gave up on with a doubling wait (1–30 s), closes it when nobody listens, and never connects on the
server. The stream is live only: no replay. An event is the same envelope as the list's entries, so
its shape is bound by the list's pact (`LIST_EVENTS`, which reads `payload` for that reason).

It is also the app's one basis for staleness (qits-1270). The rule: one stream. Every store, menu
or page holding platform state reads it again after the domain events that can change it, through
`DomainEvents`; no polling, no timers, no other stream for staleness but the live streams that
four services have of their own (below). The exceptions are what no event can announce, each while a person watches it: a running CI run's live output, read again
every 10 s while the run is RUNNING and the page visible (`pollWhile`, `core/events/poll-while.ts`,
qits-2321); a release step's live log, followed while the step lives and the page is visible by a
chain of awaited reads that qits-release holds until the step writes lines (`wait`,
`core/events/follow.ts`, qits-4008; an empty answer that came back at once pauses 2 s first); and a target sign-in that has not settled, read
again every 2 s while its card is on the Targets page and the page visible (`app-target-sign-in`,
`SIGN_IN_POLL_MS`, qits-2351): qits-system publishes no sign-in event, and the flow lasts seconds
to minutes; and what the public ingress serves, read again every 30 s while the Public page is
visible (`PublicEdgeRead`, `PUBLIC_EDGE_POLL_MS`, qits-5261): a service that disconnects from it, or a
request, is no event; and the nodes' memory, CPU and storage, read again every 15 s while a Nodes page is
visible (`NodeResourcesRead`, `NODE_RESOURCES_POLL_MS`, qits-5331): the agents send them as often and
nodes-control announces none; and how many tests a running release step ran so far, read again every
10 s while a running build or automation step is on the page and the page visible (`liveStepTests`,
`STEP_TESTS_POLL_MS`, `core/release/live-step-tests.ts`, qits-5228); and the passes of the queue of
work with what holds a worker that ends, read again every 15 s while the Workers page is visible
(`WORKERS_POLL_MS`, `core/work/workers.ts`, qits-5552); and since qits-5566, as
measurements and progress are no events: the use of the nodes, read again every 15 s while the top
bar's nodes menu is on a visible page (`NODE_RESOURCES_POLL_MS`, qits-5959), and the process run on show, every 5 s while
it is RUNNING and the page visible (`PROCESS_RUN_POLL_MS`), and a target's preparer, every 5 s while its block is on a visible page
(`PREPARERS_EVERY_MS`): the project streams tell nothing of a target; and what the leases move, on the Targets page
(`TARGETS_POLL_MS`); and what a change to a new desk waits for, every 5 s while one is
open and the Desk page visible (`DESK_CHANGE_POLL_MS`, qits-5859); and the services in the Docker swarms
of the nodes, with the orphans, read again every 15 s while their page is visible and every 5 s while a
change or a removal is under way (`pollServices`, `SERVICES_POLL_MS`, `SERVICES_BUSY_POLL_MS`,
`core/nodes/poll-services.ts`, qits-5769), as nodes-control announces neither; and a service's move to
another node, every 5 s while it moves and qits-deployments' live stream is away (`app-service-move`,
qits-5941), as no event tells of a step. All ask again only after the last
answer, and at once when the tab is shown again. A subscriber narrows by
event name and by the ids the payload names (`payloadIds`: project, request, run, work
item, agent, slot; an agent's work item by its qualified id, `workQualifiedId`; `payload` is a JSON string; a project
only by its slug, through `core/events/project-ref.ts`, qits-4958: `projectSlug`, else a `projectId`
that is the slug. An event that names its project by a UUID alone does not say whose it is:
`mayBeProject`/`mayNameProject` count it, one read too many rather than a change missed, while
`isProject`/`namesProject` ask for certainty), and reads again only what the event can change:
the one row it names, or the whole list when it can move the list (`changesReleaseRequestList`,
`releaseRequestRefresh` in `core/projects/release-request-events.ts`). It subscribes with
`refreshOn({ names, when?, debounceMs?, refresh })` (`core/events/refresh-on.ts`) from a
constructor, or with `injectRefreshOn()` in a signalStore's `withMethods`, called later with the
page's `DestroyRef`. A burst is debounced (a second by default; one that does not pause is
cut 3 s after its first event, `REFRESH_LONGEST_WAIT_MS`, or after `debounceMs` when that is
longer, qits-5573) and `refresh` gets its events; the debounce timer lives in
`core/events/`, the only place a refresh timer may. A hidden tab
(`document.visibilityState === 'hidden'`, `PageVisibility` in `core/events/page-visibility.ts`)
reads nothing on an event: what arrives while it is hidden is held (`heldWhileHidden`), and the tab
reads again once, with those events, when it is shown again; nothing is read when nothing
arrived (qits-5108). `refreshOn`/`injectRefreshOn` hold the debounced bursts, and the resources'
own `refreshOn` hear the events through `VisibleDomainEvents`, which `app.config.ts` provides as
`QITS_DOMAIN_EVENTS`. Each subscriber records
its mapping, "store → events → what it reads again", in a doc comment beside it ("Staleness
(qits-1270): …"). The lint rule (`eslint.config.mjs`, `stalenessBans`) refuses `EventSource`,
importing `EVENT_SOURCE`, `setInterval`, rxjs `interval`/`timer` and a `setTimeout` whose callback
calls a `refresh*`/`reload*`/`load*`/`fetch*`/`poll*`/`tick*` outside `core/events/`. Allowed by
name: `ProcessLog` (a container start's byte stream), `dev-bearer.ts` and `dev-tokens.ts` (the
`ng serve` bearer, not staleness), specs and `src/testing/`. Temporarily allowed (qits-1270):
`WorkspaceHints` (the slot's hint channel, which no qits-events event replaces yet) and the agent
chat's 3 s transcript poll (the daemon offers no transcript stream). The terminal and chat sockets
are `WEB_SOCKET`, outside the rule.

qits-events carries outcomes only. What happens in between, a service tells on a live stream of its
own (qits-5566, qits-5603), one per subject and tab, shared and counted by `LiveSubjects`
(`core/events/live-subjects.ts`, `followSubject`) over `LiveStream` (`core/events/live-stream.ts`):

| Stream                                        | Follow it with                   | Tells                                               |
| --------------------------------------------- | -------------------------------- | --------------------------------------------------- |
| `/release/api/live?request=` or `?project=`   | `followRequest`, `followProject` | the rows of a request; the requests that changed    |
| `/workspaces/api/live`                        | `followAgents`                   | the ids of the agents that changed, of all projects |
| `/deployments/api/live?project=`              | `followDeployments`              | the names of the applications that changed          |
| `/projects/api/live?refinement=` or `?agent=` | `followRoom`, `followNamedAgent` | which part of a room changed; a named agent's state |
| `/nodes/api/live?of=nodes`                    | `followNodes`                    | the ids of the nodes that changed                   |

One stream is a WebSocket and has the figures themselves (nodes-153): `followUse` (`core/nodes/use-live.ts`),
nodes-control's `/nodes/api/use/live`, with what deployments, workspaces and nodes use. The tab has one connection
for all that it shows: each `followUse` adds its subject to the list, which is sent anew on the same connection. It is
a `LiveStream` as well (`USE_SOURCE`, `core/nodes/use-source.ts`), so its pauses and the closing in a hidden tab are the
same, which matters here: the agents measure for it only while somebody watches. After three handshakes in a row that
failed it counts as a nodes-control without the stream, as a browser does not tell a 404 from a restart.
When the token expires (close code 1000) or nodes-control is replaced (1012) it connects again with a new token and
sends its list. A subject that the caller may not see comes as `refused`: `followUse` then says nothing of it, and the rest goes on.

All but `followRequest` only say what to read again (`LiveChanges`). A reader has three parts
(`core/events/live-changes.ts`): `readSettled` around its operation, so that its first read waits for
the stream; `followChanged`, which reads again for what the stream names, at most every 2 s, and once
after each reconnect; and `isAway` in its `refreshOn`, so that the events count only while there is no
stream. The parts of a refinement room follow the page's stream (`ROOM_LIVE`). Beside the event stream
the shell holds two (agents, and the open project's requests), a page one or two more; each service has
its own host and the edge speaks HTTP/2, so the browser's limit of six connections is not met.

The Nodes pages and Network access follow `followNodes` (`core/nodes/nodes-live.ts`, nodes-104). Their
`refreshOn` is `nodesRefresh`: while the stream is live, it passes over `NODES_EVENTS`, which say the same,
and counts what the stream does not tell (`DeviceRemoved`, `PeerRevoked`, deployments). nodes-control
from before `of=nodes` ignores the query and sends its other stream, so a frame of the kind `node`,
`container` or `service` counts as a 404 (`LiveReader.foreign`).

Of qits-release's stream:
`followRequest` (one open request) holds its rows, replaced by kind and id and swapped whole at
`ready`: the pages read those doors no more (`answeredLive`). `followProject` names the requests that
changed: `followPlaces` reads their places alone, and the list only after `ready`, for an id it
lacks, for one that ended, and after `ReleaseRequestStateChanged`. The stream is closed in a tab hidden
for 30 s, opened again after 60 s of silence or a drop with a growing pause and a new token, and
passes over kinds it does not know. While it is `away` (an older qits-release answers 404, or it does
not come back within 10 s) every reader follows the events and reads the doors as before: a reader's
`refreshOn` asks `isAway`, so no event reads beside a live stream. A new reader of
`ReleaseRequestStepChanged`, `ReleaseRequestAutomationChanged` or `ReleaseRequestChanged` without
the stream is wrong: qits-release sends the first two for outcomes only. A spec has no stream unless it
provides one (`src/testing/live-release.ts`).

What follows what (each store's comment has the detail). Without the live stream, a release request's page follows only
events about that request (`affectsReleaseRequest`: its `releaseRequestQualifiedId`; a `SoftwareRelease` of its repository
at its version; a deployment of its version while RELEASED; a
step event naming it, sent only for a step that failed and for `build and test` that succeeded; a
`ReleaseRequestAutomationChanged` naming it, sent when an automation ended, which also reads its
automations again, qits-5158). Where its steps wait and run in between (qits-3961) only the stream
tells; without it the page shows that as of its last read. The
Components page and the project cards read a project's repositories again after a
`SCMPublishCommit` to the wrapper's main branch (their resources' `refreshOn`, `movesWrapper`). The work pages read the
work of the page's projects again after `EntityTransitioned` naming one (`entities[].projectId`) or an item it needs (qits-5428), and after
`EntityAssigned` naming it (qits-5498): never the
whole list (qits-5108), but `SelectedWork`'s narrow reads (`core/work/work-queries.ts`: `active=true`,
the VERIFIED items, the DONE features and the DONE tasks, merged by qualified id), and the whole list only
while the Archive, or the page of an item those reads lack, wants the closed items (`wantClosed`,
`wantClosedWhenMissing`). The shell reads no work list but its desk badge's OPEN issues of all projects
(`AllOpenIssues`, `listWork` with `archetype=ISSUE&status=OPEN`, qits-5417), the one read the Desk lists too,
again after an event naming an issue of any project (`mayNameIssue`); a project card reads only its
REFINED work (`status=REFINED`). The work
item page its own data when the event names the item (`entities[].qualifiedId`), and again after
`EntityCommented` naming it (`qualifiedId`; qits-1660). `WorkspaceActivity` (the work
pages' open workspaces and ACTIVE agents) follows qits-workspaces' agent events (`ACTIVE_AGENT_EVENTS`), not `EntityTransitioned`. No event
says that an agent's title changed (`sessionName`, qits-5785): `followSessionNames` reads the agents again
15 s after `EntityAssigned` and `EntityTransitioned`. The
Orchestrator process page follows qits-orchestrator's `PROCESS_RUN_EVENTS`
(`core/orchestrator/process-events.ts`): its runs by `kind`, the shown run by `runId`
(`ofProcess`, `ofRun`; qits-2472); the steps of a running run by the clock above. The refinement room
follows its live stream, and without one qits-projects' `RefinementRoomChanged` (qits-3088,
`core/refinement/room-events.ts`) by `refinementId` and `kind`, a room of its item opened or discarded
elsewhere by `qualifiedId`. Known gaps, where
no event exists yet (qits-1270's thread lists them): project and repository creation, work item
edits, a comment's edit, dossier and membership, a submitted CI report, a backup outcome, lines-of-code
counts, a mirror upstream registered or deleted or an image pulled through (qits-2357), a mirror
cache entry pulled through, evicted or swept (qits-2358), a mirror cache root registered or deleted
(qits-2471).

CLI/landing feature parity (qits-3721): qits-release-service compares this app's pacts with the
qits CLI's (qits-platform-access-monorepo) on every release request and reports the drift, never
refusing it. Three views read it through `core/release/parity.operations.ts` (one pact spec
beside it, answers from `@qits/release-golden-masters` 2026.1220.170733 on): a release request's
Reports tab (`app-release-parity`, `RELEASE_REQUEST_REPORTS`, `getReleaseRequestReports`, read
only while the tab is open: the counts against main, what the fold adds and closes, and every entry
with the commit and ticket that introduced it; `parity: null` says the fold has no report yet); a
repository's Feature parity page (`components/<repo>/parity`, `RepositoryParityPage`, the
repository sidebar's Feature parity, `PROJECT_PARITY`, `getProjectParity`), whose unmatched entries
offer Add and Remove (`FILE_PARITY_TICKET_WRITE`, a linked ticket, 200 with the same ticket on a
repeat) and Ignore with a reason (`IGNORE_PARITY_ENTRY_WRITE`, admins only, a person or an admin agent: the app knows no
roles, so a 403 says so and takes Ignore off every row; the answer names the maintenance branch and
the release request shipping the exclusion); and the Components tiles' `<n> unmatched` badge
(`ComponentFacts`, the same read; bottom left, only when n > 0, opening the Feature parity page;
the lines of code are one badge on the right, `loc: <n>k, test: <n>k`). The pact binds no nullable
action field: of an entry's `actions` only `add.ticket` (the one row recorded), so a remove or an
ignore shows from its own write's answer until the read is reloaded. The project's parity is read
again after a `ReleaseRequestStateChanged` of one of its repositories.

Ideas (epic qits-888): `projects/<slug>/ideas` (`ProjectIdeasPage`), `ideas/create`,
`ideas/detail/<idea ref>` and its `edit` (the ref is the idea's logical id, `<slug>-i-<n>`, which every
idea is keyed, shown, linked and written by, qits-3611, qits-4931; an old address by the idea's UUID
still opens, since every idea door takes either) read and write qits-projects' `/ideas` doors through
`qitsResource` and `qitsMutation` over `core/ideas/ideas.operations.ts` (qits-2146; the writes'
requests built by `idea-writes.ts`); the form (`patterns/ideas/idea-form/`) counts the service's
rules live (`idea-rules.ts`: paragraphs x/3, characters x/600) and shows a 400's `message` as it is.
They read again after `IDEA_EVENTS` (`IdeaCreated`, `IdeaUpdated`, `IdeaArchived`,
`IdeaUnarchived`) whose `projectId` is the open project (each resource's `refreshOn`, narrowed by
`aboutProjectIdeas`). An idea's Create epic / Create ticket open `work/create` (`WorkCreatePage`,
`CREATE_WORK`, `work-writes.operations.ts`) filled from the query (`archetype`, `title`,
`description`, `ticketType`, `inspiredBy`, `errorIssue`) and sending `inspiredBy`; an error issue's
Make ticket opens it the same way with `errorIssue` (qits-2538, see Telemetry): "Made from error
issue <fingerprint>" linking the issue (`open-work-form-error-issue`), a bug unless `ticketType`
says otherwise, and `createWorkParams` sends `errorIssue` for a TICKET only, never blank; the work item page shows
and sets an item's inspiration (`patterns/ideas/work-inspiration/`, `SET_WORK_INSPIRATION` in
`core/work/work.operations.ts`, a `patchWork` of `inspiredBy` alone, which no recording holds yet,
so it has no pact interaction).

Who holds an epic or a ticket (qits-5034) is picked, never typed: `app-assignee-picker`
(`patterns/work/assignee-picker/`, on the work form and in `app-work-edit`), an ARIA combobox of
nobody, qits-idp's users (`USER_SUBJECTS`, read once the field is used, `list-assignable-users`),
the open project's live agents and, below them, those of the other projects with their project
(qits-5428; all from the shell's `ActiveAgents`, qits-5418), an agent called by its name, else its
item's qualified id. A name typed whole that several have is a user's or an agent's of the open project
before one of another project's; if it still fits several, none is chosen. A list that cannot be read (403 for all but admins and the desk) says so in its group. The
present holder stays in the list when no group has it: a name from before the ids, a gone agent.
`core/work/assignees.ts` builds what is sent: `assigneeType` with `assigneeId`. A write that can change a holder also says who held the item when the form was opened
(`expectedAssignee`, qits-5133), so a change made meanwhile is a 409, shown next to the field. Only
a write that takes the item from a holder sends `overwriteAssignee=true` (`editParams`,
`reshapeParams`); an edit of other fields sends no assignee. A 400 or 503 about the assignee
(`assigneeRefusal`) shows there too. No recording holds an assignee write, so the pact binds none;
the ids read are bound once a recording has them (`heldBy`). An id is never shown.

Work whose holder is gone (qits-5036): the Orphaned tab (`work/orphaned`, `WorkOrphanedPage`), the
address qits-projects' issue about it links to, lists `ORPHANED_WORK` (`listOrphanedWork`). Its tab
has no count: the other tabs read it for the filter below, that page for itself. A 503 means "not known now" and shows the service's message,
never an empty list. It reads again after `ORPHANED_WORK_EVENTS` (`core/work/orphaned-work.ts`).

The platform's workers and the queue that gives them tickets (qits-5552): the Workers tab
(`work/workers`, `WorkWorkersPage`). Both serve every project, so the tab is the same below each one,
has no count and no holder filter. `app-queue-settings` sends only the fields that were changed;
`app-worker-entry` asks before Decommission, and in a question of its own before the end by force.
Each press on New worker has a request key of its own; Try again, offered while the outcome is not
known, sends the same one, so that it makes no second worker. The words for states and refusals are in `core/work/workers.ts`. A ticket
in a worker's entry is not in the queue's list again, and the page says "tickets" where the services
say "items" (`inTickets`). The app does not know the caller's roles: the first 403 takes the page's
controls away and says who may change it. No event
tells of a pass or of what holds an ending worker, so the page also polls both reads
(`WORKERS_POLL_MS`). On trial the queue's lists are what would be, so they can hold a "new worker"
that nobody made. New workers get the chosen harnesses in turn (qits-5618): `nextWorkerInWords` says
above the settings which worker comes next and when, or why none does. A harness that nobody is signed
in to can be chosen, and says so (`AGENT_CAPABILITIES`; the sign-in of one never probed is not known).
Below that, `app-worker-quotas` (qits-5726, words in `core/work/quotas.ts`) shows how much of each provider's
usage limits is used, and which one holds its harness back; a reason that "passed over" gives is not said again.
A worker with `waitsForQuota` "waits for quota". An answer without `quotas` shows none of it.
A qits-projects from before answers no `settings.harnesses` and no `nextWorker`, though the types say
it does: the page hides all of it then. The plain specs answer from `src/testing/workers.ts`, typed by the contract; the
screenshots and the pact use qits-projects' recordings.

A ticket nobody holds is not in progress, whatever its status (qits-5519): `WorkGraph` puts one on the
board's statuses in the schedule, and the Schedule tab lists the started ones apart ("Started, nobody
assigned"). An epic without a holder stays on the board.

"Assigned to" (qits-5498, `AssigneeFilter`, `core/work/assignee-filter.ts`; drawn by `WorkLayout` with
`app-assignee-toggles`, qits-5519) filters every work tab but Orphaned and Workers, and the tabs' counts, by holder:
a toggle button for each holder of what the tab shows (`drawnOn`), Unassigned where nobody holds some
of it, "(Orphan)" behind one that is gone.
The agents known by a token name only (`tok-workspace-…`, from before the ids) are one, "Unnamed agents".
Several can be on, none means everything; All clears them and keeps its place while hidden. The Archive
has too many holders for buttons, so there a searchable list finds them. A tab's page draws `AssigneeFilter.graph`;
an item's own page reads `SelectedWork.graph`, never filtered. A feature or a task has no holder: it
goes with its epic. Who is gone is qits-projects' answer (`ORPHANED_WORK`: it asks qits-idp for users
and qits-workspaces for agents), never worked out here; on a 503 nobody is marked, and the page says so.

The refinement room (qits-3086, ported from qits-projects-frontend's room at
`:project/work/:number/refinement`): `work/detail/<qualified id>/refinement`
(`RefinementRoomPage`), opened by the work item page's Refinement room action
(`open-refinement-room`). The address names the item, never the room: the room is looked up by it
(`WORK_REFINEMENT`, `getWorkRefinement`, `refinement: null` for none), so it outlives a room
discarded and opened again. A room is a session of the front desk (epic qits-770),
addressed by its row id (`core/refinement/refinement.operations.ts`, one pact spec beside it). Its
agent is one of the project `qits`, whatever the item's project (qits-5404), so reach it by the room's
`agentId`, never through a project; the cap on running rooms counts those of all projects. With
no room the page offers Start refining (`START_WORK_REFINEMENT`, find-or-create; a 409's `message`
said as it is). Entering a room that neither runs nor is on its way asks for its session once
(`ENSURE_REFINEMENT`). Its tabs ride in `?tab=` (`ROOM_TABS`, `switch-refinement-tab`): Item (the
description, a ticket's impetus, the Status moves through `WorkMoves` and `app-work-drop`, after
which the item's page opens, and the project's rooms, `PROJECT_REFINEMENTS`, each opening that
room's Chat, by the item's qualified id; an old address with the item's UUID still opens), Session (`app-room-session`: state,
Start, Stop, Discard asking twice, and the terminal of the session's agent at
qits-workspaces, the room's `agentId`, `roomSocket`, `TerminalSocket`; then `app-room-session-tree`,
qits-3089: that agent's sessions, `ROOM_AGENT_SESSIONS`, qits-workspaces' `listAgentSessions`, newest
first, sub-agents nested, the newest marked live while the room runs; the rows are `sessionRows`' and
carry plain data marks. A running session that names no agent, `lacksAgent`, has no socket: the
terminal's and the conversation's place say to stop and start it), Chat (`app-room-chat`: the
conversation over `ChatSocket` at the same agent; the room's prompt draft, `{"text": …}`, saved 750
ms after typing, sent over the socket, then deleted; images pasted or chosen, `source: PASTE`),
Dossier (`app-work-dossier`, editable for a ticket and for a REPORTED epic), Sketch
(`app-room-sketch`: a canvas, saved as a `SKETCH` image, opened and saved again in place) and
Designs (`app-room-designs`: the list, one opened in the `sandbox="allow-same-origin"` frame,
Rename from the version read, Delete asking twice, Add design from pasted HTML). The page reads the
room's images for Chat and Sketch. The room and the item follow `EntityTransitioned` naming the
item, and every part of the room follows the page's live stream (`ROOM_LIVE`, `followRoomChanges`,
qits-5603), or `RefinementRoomChanged` (qits-3088) while there is none,
never the room's own `/refinements/{id}/events` stream, each read again for its `kind` of this
room's `refinementId` (`roomRefresh`, `isRoomChange`): `ROOM`, `SESSION` and `CHAT` the room (its
session's state, and the chat attaching to the new `commandId`; `ROOM` also matched by the item's
ids, for a room opened or discarded elsewhere), `IMAGES` the images, `DRAFT` the Chat draft (shown
only while nothing typed is unsaved; gone empties the box), `DESIGNS` the designs and the opened
one, `SESSION` the session history, and `ROOM` or `SESSION` of any room of the project the peers
(`followProjectRooms`; the stream tells these two of the other rooms too). So the
Session tab and the session history have no Read again; the page still reads again right after
its own writes. Not ported: the old Starting tab (a legacy
container room's process log), Files, Web view, the Agents tab's Resume, Fork and plugins, the
prompt rewrite and speech input (for a session room the old page launched none of them: the desk
launches and resumes the room's session itself; qits-3089), a
sketch or design inlined into the description or dossier, and the old
`:project/epics/:epicSlug/refining` address (this app addresses work by qualified id). No
recording holds a running session, a saved `SKETCH` add or a refused ensure, so their paths are
covered by plain specs only.

Needs (epic qits-1899): the one ordering mechanism, "item B needs item A at a status". Item A may be
of another project (qits-5428): a link to it (`app-work-ref`, a wait's subject, an agent's item, an
item a release request carries) takes the project from its id (`projectOfItem`,
`core/work/work-ids.ts`), never the open one. A need can
also be a release request, a branch or a date (qits-5194; `kind`, `state` and `reason` of each,
`core/work/work-needs.ts`): the panel shows and adds all four, says when one can no longer be met,
and the work is read again after `WorkNeedMet`. An epic, a
ticket, a feature or a task carries `needs[]` (each need's item, the status it needs, where that
item stands now and whether it is `met`) and `unmetNeeds` on every work read; a need is met once
the needed item is at or past the status along the walk (DROPPED meets only a DROPPED need), and
qits-projects computes it on every read. Work lists, the board and the item page draw a "needs <n>"
badge while `n` needs are not met (`patterns/work/work-needs/work-needs-badge.ts`, `app-work-needs`,
ocean blue, dashed), its tooltip listing them (`qits-1897 at VERIFIED (now REFINED)`), apart from
the Blocked fact and an agent's wait; the word "waiting" is never used for a need. The item page's
Needs panel (`work-needs-panel.ts`, every archetype but ISSUE) lists them and adds or removes one;
each write is a `patchWork` of the whole `needs` list (`SET_WORK_NEEDS`, `[]` clears it),
after which the page reads the item and the project's work again (no event follows the edit, and
the answer omits the needs). A needed item's move is an `EntityTransitioned`, so the badges follow
it with the project's work, also when the item is of another project (`SelectedWork` compares the
event's items with the needs it holds). Campaigns, their members and milestones, and `dependsOn` are retired:
no tab, route, store or pact interaction reads them, and a CAMPAIGN row a read still carries
(until qits-1908 deletes them) is drawn nowhere (`WorkGraph`). The pact binds `needs[]` only in
the state that records one ("a ticket that needs another", from `@qits/projects-golden-masters`
2026.1106.140436 on; its interactions skip themselves on an older pin) and matches it at any length.

Given-up branches (qits-5025): the item page lists `givenUpBranches` (`app-work-given-up`, from
the item's own read, drawn only when there are any): repository, branch, short commit linking its page,
reason, who, when, and the two commands that take the branch back (`takeBackCommands`,
`core/work/given-up.ts`). It only shows them; giving one up is qits-projects' `giveUpWorkBranch`,
which no page calls. The pact binds them only in "a ticket with a given-up branch".

Work references in work text (qits-1898), with the same briefs and popover: `ui-markdown` takes the
project's slug as `workProject` and puts `[qitsWorkRefs]` (`ui/components/work-refs/`) on its
rendered HTML, so every work id in the text (a code span's too, not a link's) becomes a
reference after the render, and so do the other references (below), but never in code; without
`workProject` the HTML is exactly as rendered (dossier pages, ideas). The detail bodies (`app-{epic,feature,task,ticket}-detail`, `SelectedProject.slug()`) pass it to the
description and to `app-work-comments` (`project`), and the Schedule tab to each acceptance
criterion. Plain-text work text renders through `<qits-commit-message>`: a ticket's impetus (a
`WorkField` with `workProject`; a field without one, an id or a name, stays text) and an open
issue's description on the Desk (`app-issue-description`, `slug`; each issue's own `WORK_ITEM`
read, qits-2146).

Work references in commit subjects (qits-1897): a release request's Commits tab (`ui-branch-boxes`,
given the project's `slug` as `project`) and a pin's commits on the Changes tab
(`app-release-changes`, `slug`) draw each subject with `<qits-commit-message>`
(`ui/components/work-refs/`), so every work id in it is a work reference with the item's brief
in a popover (hover or focus; on a finger or a pen a tap, which neither presses the row nor follows a link around it). The briefs
come through this app's own projects client, not the library's default read:
`workBriefSource` (`core/work/work-briefs.ts`, `listProjectWorkBriefs`,
the ids comma-separated in one `id`, `LIST_PROJECT_WORK_BRIEFS`), provided with `QITS_WORK_LINK` (`workLink`:
the exit `open-work-ref:opened` to `work/detail/:id`, rendered through `QitsExit`,
so the link has a real `href`, records the outcome and carries `data-qits-outcome`; qits-2042) by
`provideWorkReferences()` in `app.config.ts`. A brief's panel
stays in the DOM for `aria-describedby`, so a row's `textContent` holds its text: read the message
element. `app-work-ref` behaves the same on a finger (`ui-popover`'s `tapToOpen`: the tap opens the
preview instead of following the tag, the id in the preview is the link).

Work references in titles (qits-5272): a title that is no link, and not in a button, renders through
`<qits-commit-message>`: an open issue on the Desk, an error's tickets, the work an idea inspired,
and the heading of a work item's page, its refinement room and an idea's page. A heading asks for it
with `app-page-layout`'s `titleProject` (the project's slug); without it the title is plain. A title
that is a link, an `aria-label`, a `title` attribute, an input and the document's title stay plain.

**One rule for every id in a text (qits-5272): a word is a reference exactly when the thing it names
exists, and it leads to the project that owns that thing. Anything else stays text and causes no
request.** `RefKinds` (`core/refs/ref-kinds.ts`) holds the rule and the kinds, for both
`<qits-commit-message>` and `[qitsWorkRefs]`. A new kind is one entry there: which words may be one,
how it is checked against what exists, and its exit of `open-text-ref`. Where two kinds fit, the
first one that knows the word wins, in this order:

| Kind            | In a text                                                     | Known from                 | Leads to                         |
| --------------- | ------------------------------------------------------------- | -------------------------- | -------------------------------- |
| Release request | `<short slug>-rr-<n>`, `<repository name>-rr-<n>` (old names) | `NAMED_REPOSITORIES`       | its page                         |
| Idea            | `<project slug>-i-<n>`, `idea:<uuid>` (the text's project)    | `SelectedProject.projects` | its page                         |
| Work item       | `<project slug>-<n>`                                          | `SelectedProject.projects` | its page, with its brief         |
| Workspace       | `ws-<n>`, hosting an active agent                             | `REFERABLE_AGENTS`         | its page                         |
| Repository      | its name, an old one too, or `<project slug>/<name>`          | `NAMED_REPOSITORIES`       | its page, under its current name |
| Machine         | its target's name                                             | `NODE_NAMES`               | `nodes/:node`                    |
| Feature toggle  | its slug, in a text that says "toggle"                        | `TOGGLE_SLUGS`             | `toggles/:slug`                  |
| Ad-hoc agent    | `adhoc-<word>-<word>`, with `@` or not, while active          | `REFERABLE_AGENTS`         | its page                         |
| `@desk`         | `@desk`                                                       |                            | the Desk (`/desk`)               |

- A name must be a whole word with a hyphen in it, spelled exactly (upper and lower case count), and
  not part of an address, a path or a file name (`refWords`, `core/refs/ref-words.ts`). So `nodes`,
  `public` and a bare short slug stay text.
- A repository name that several projects use means the text's own project's; else it stays text.
- The text's own project counts before the project list is in, and when its read fails.
- Each other list is read at most once, in the browser, when a text first holds a word that may be
  in it. Keep `candidate` tight: ordinary words must not cause a read. Until the list is in, or when
  its read fails, the word stays text; a text drawn already is drawn again when the list arrives.
- In code only work ids are references, and in a plain message (backticks, fences) not even those.
- Any other mention is only emphasised.

A work item becomes a `<qits-work-ref>`, the rest are `<qits-text-ref>` links. Following one does not
press the row around it. Do not put `<qits-commit-message>` inside a link: it draws links.

An agent that acted on a release request (qits-5274: asked, moved a source, approved, holds the
deploy, commented, resolved a thread) shows as `<app-agent-name>` (`patterns/agents/agent-name/`):
its readable name, linked to its page, the stored name as the tooltip. It is found by the `…AgentId`
beside the name, never by the name. `AgentNames` (`core/workspaces/agent-names.ts`) reads each agent
once (`NAMED_AGENT`), 4 at a time, in the browser, when it is first shown. Without an id, while it is
read, and when that fails, the stored name shows as text. Inside a link or a button set
`[linked]="false"`.

The ids with a number, `idea:<uuid>` and the mentions are found with `scanRefs`
(`core/refs/scan-refs.ts`, qits-3668, qits-4982), the port of the Go parser `refs/refs.go` in
qits-integrations-golib. The grammar is changed there first; its cases are copied byte for byte to
`src/testing/refs-scan.json`, which the spec runs.

Prioritising work (qits-753): the trees order siblings by `priority` (highest first, unranked
after every ranked one, then by number: `byPriority` in `core/work/work-tree.ts`). In the Backlog
(the roots, an epic's features, a feature's tasks) and on the board (the top-level epics and
tickets only) an open item carries a drag handle (`ui-drag-handle`, the finish button's twin on the
same corner); a drop is sent as `reprioritizeWork` with the sibling now directly below it
(`above`), or, dropped last, the one directly above it (`below`) (`reorderAnchor`, `WorkReorders`
in `core/work/work-reorder.ts`, `REPRIORITIZE_WORK`), and the answered priorities go
into `SelectedWork`'s read at once (`putPriorities`); a refusal reads the work again. Every work card, lane
and row the work patterns draw is a `uiReorderItem`, which needs a `[uiReorderList]` around it:
where the order is not the page's job (Acceptance, the Archive, the In Progress page's agents' lists, a work item's page) the
list is there and `reorderDisabled`, and a spec host drawing one item alone gives itself
`hostDirectives: [ReorderList]`.

Users today: the lightning menu shows the open project's release requests, read when the project opens
and again (at most once a second) after `RELEASE_REQUEST_EVENTS` about that project
(`core/projects/release-request-events.ts`; `ReleaseRequestStateChanged` is the only event a
wrapper's READY → RELEASED → FINALIZED sends; deployment events name no project, and count only
while a request is RELEASED; a rollback is `DeploymentFailed` with `status: ROLLED_BACK`). The
shell's own copy of the requests of the page's projects (`ProjectScope`: the open one, or those of the Releases list; the sidebar's line, the agents' waits)
is `ProjectReleaseRequests` (`core/projects/`, qits-2146), a `qitsResource` over that request with
those events as its `refreshOn`; the shell hands it to the lightning menu, and the Releases section's Requests
page reads it too, so the request is made once. The notifications menu reads the newest events through its own `qitsResource` on its first
opening and puts every new event at the top of its list once it is loaded. It is scoped like the
page it sits over (qits-2906, the owner's ruling: what sits under a project is that project's):
while a project is open it reads the project's Events page's first page (`eventsQuery`, i.e.
`projectEventsQuery`: `attr=projectid=<slug>&order=desc&limit=50`, the newest 20 shown) and keeps
only live frames `matchesProjectEvents` lets through (they name the project's slug; for one that names
a UUID alone, `mayMatchProjectEvents`, the list is read again, qits-4958);
while the URL names a project not yet loaded it reads nothing; a change of project reads it again
and drops the old project's arrivals; with no project open it reads the newest 20 across projects
(`limit=20`). A row's second line is what tells the event apart from another of its name
(`eventDistinction`, below), then the description, else what the event concerns
(`eventSubjects`). The bumps menu (the
lighthouse, `patterns/maintenance/bumps-menu/`) reads qits-maintenance's bump standing
(`getBumpStanding`, qits-4019) through its own `qitsResource` on its first opening and again after
`BUMP_EVENTS` (`ReleaseRequestStateChanged` among them), at most once a second. It does not
read the edge's upstream pools: only the edge answers `/upstream-pools`, and the page is to be
reached without the edge (qits-3289).
The lightning menu holds the release requests only: its runners and slots line moved to the nodes
menu (qits-4006, below).
The agents menu (the robot and "Agents" at the sidebar's foot on every page, with or without a
project open, the Nodes and the Public UI too, qits-5418; above Settings, which needs a project;
`patterns/agents/agents-menu/`; epic qits-1681; a link in it emits `chosen`, on which the shell
closes the burger's navigation) shows the ACTIVE agents of all projects, read with the shell and on
each opening, and again after `AGENT_STATUS_EVENTS` of any project (debounced 1 s): `ActiveAgents`
(`core/workspaces/`, `listAgents?state=ACTIVE`), a root service holding that `qitsResource`, which
the shell hands the menu as an input; the Agents page, an agent's page and the Assignee field show
the same read. Never read `listAgents` without `state`: it answers every agent there ever was. Every
link leads into its subject's own project (`WaitSubject.project`: the wait's `subjectProjectSlug`,
else what an item's qualified id says, else the open project's request list); a request or a run
whose project is not known yet is named and not linked. An agent's project is `projectOfAgent`: its
own, else its repository's, else its item's. Its waits' requests and items, like
`app-agent-status`'s, come from `OpenProjectWaits` (`ProjectReleaseRequests`, and the work
`SelectedWork`'s resource already holds once a work page wanted it, never read for the lines).
The agent pages (epic qits-1681) belong to the platform, not to a project (qits-5418): Agents is an
entry of the root sidebar (`open-sidebar-agents`, current on a slot's page too). `/agents`
(`AgentsPage`) lists the ACTIVE agents of all projects, each linking
`agents/<agent id>` with its waits and attention (`patterns/agents/agent-status/`), then the slots of
all projects under a Workspaces heading with the Targets link (`open-system-targets`, the System section's
Targets page, qits-2351); `agents/<agent id>` (`AgentLayout`) reads the
agent by id through its own `qitsResource`s (qits-2146: `AGENT_DETAIL`, `getAgent`, and its slot's
start by the agent, `AGENT_START`, `getAgentActiveProcess`), its waits and attention from
`ActiveAgents`, shows its item (linked), its verbs, a Workspace field
(`ws-<slot id>` → `workspaces/<slot id>`) and the tabs: the Overview at the bare address
(`AgentOverviewPage`, qits-5254: what the `qits` CLI shows above an agent's terminal, that is the work
assigned to the agent in every project, `listWork?assigneeId=`, each linked in its own (qits-5428), the release requests it takes part in,
`listReleaseRequests?state=all&agent=`, in every project, a long-running agent by its name, a chunk
at a time by `limit`, and its waits with
their start and end, which the header therefore leaves out there; anybody may read it, of an ad-hoc
agent too) and `AGENT_TABS` (`chat`, `files`, `terminal`), which follow the layout's read through `OPEN_AGENT` (`core/workspaces/open-agent.ts`:
the layout provides itself under it, so the agent is one request for the page and its tabs). The old addresses below a
project (`releases/agents/…`, `agents/…`, `workspaces[/<slot id>]`) redirect straight there, with tab, query and
fragment. An item's address `work/detail/<id>/agent[/<tab>]` (`WorkAgentLayout`,
still where the Workspace links on cards and the item page lead, as they know no agent id) finds
the item's ACTIVE agent (`ITEM_AGENTS`, `listAgents?workId=<qualified id>&state=ACTIVE`, qits-4912) and replaces itself with its page on the same tab,
or with the item. A row and the header read the needs of an agent's item themselves
(`agentItemNeeds`, `getWork`), only while it neither works nor declared a wait: the open project's work may not hold it.
A slot's page is `/workspaces/<slot id>`, its agents linking `agents/<agent id>`.
An ad-hoc agent (qits-4758, epic qits-4753; `core/workspaces/adhoc.ts`) is led by a person from a
terminal, in a workspace on their own machine. Every agent row, the agent page, the agents menu and
the workspaces mark it with who leads it and on which machine (`patterns/workspaces/adhoc-lead/`
over `ui/components/adhoc-mark/`): "you", the leader's username where qits-idp lists it
(`listUserSubjects`, admins and the desk only; read once, by `AdhocLeaders`), else "another person", never
the subject. qits-workspaces refuses the agent's verbs, Discard and the container's verbs for one. Its
leader gets `patterns/workspaces/adhoc-actions/` instead (qits-5586, `core/workspaces/adhoc-actions.operations.ts`):
Stop and Remove, on the agent's page for it and on the workspace's for all its agents, with which the
workspace ends. A refused Remove offers "The agent resolves it" first (qits-5852): the agent pushes or
discards what is left, qits-workspaces removes it then, and the agent's `removal` says that this goes on
("Keep it" or a message calls it off, typing in the Terminal tab does not) or why the agent stayed. Only the `qits` CLI creates or starts one, so a stopped one names the command. For anybody but the leader these, the tabs, Prompt agent, the start's
log and the harness setup are not either, and a line says why. It uses no slot. An agent of no item
goes by its `name`. qits-workspaces records an ad-hoc agent for `getAgent` alone, with a removal its
leader asked for, so the pact binds `adhoc` and `removal` there; no pact binds `leader` and `host`
(`LEFT_OUT_FIELDS`), and these pages have no screenshot of one; the actions
have their own (`adhoc-actions.browser.spec.ts`). Plain specs use `src/testing/adhoc.ts`.
An admin agent (`admin`, qits-5065) holds the role `qits:admin-agent`, which gives admin work and no
Docker access; only the `qits` CLI starts one. Every agent row, the agent page, the agents menu and
the workspaces made for admin agents show `ui/components/admin-mark/`. No golden master holds one, so
no page has a screenshot of it.
A workspace that runs without the agent configuration (`agentConfigurationError`, qits-5154, on the
workspace and on its agents) says so, why, and what to do, in its status strip and on the agent page
(`ui/components/agent-configuration-warning/`). The field is left out when all is well
(`LEFT_OUT_FIELDS`) and no golden master holds it, so no pact binds it and no page has a screenshot
of it.
The Agents page is the pilot of reading through `qitsResource` and of the data marks (qits-2143,
see "Reading through resources" below): it injects no store, and its staleness is its resources'
`refreshOn` (the same events and narrowing as below; its doc comment has the mapping).
The workspace pages (the Agents page's slots, a slot, an agent; epic qits-1230) read again after
qits-workspaces' lifecycle events (`WORKSPACE_EVENTS`, `core/workspaces/workspace-events.ts`) that
name their slot, item or agent (the Agents page after those of any), at most once a second (each resource's `refreshOn`,
narrowed by `concerns`; since qits-2146 every workspace page reads through `qitsResource` over
`core/workspaces/*.operations.ts` and writes through `qitsMutation`, and no workspace store is
left). The
ACTIVE agents with their waits and attention (epic qits-1681, `ActiveAgents`; the pure `core/workspaces/agent-attention.ts` turns a wait into
its subject's line and an attention into its action) read again after `AGENT_STATUS_EVENTS` (the
wait, activity and attention events, `AgentNudged` and `ACTIVE_AGENT_EVENTS`) of any project. A container
start's log is not a domain event: `ProcessLog` reads that one process's own stream on
qits-workspaces' origin (`/workspaces/api/technical-processes/{id}/events`), through `EVENT_SOURCE`.

**The agent page uses agent doors (epic qits-1667) and calls no `/workspaces/container/` URL.**
Everything it asks is addressed by the agent, never by its slot: the REST doors under
`/workspaces/api/agents/{id}` (`getAgent`, `getAgentActiveProcess`, the prompt draft,
`promptAgent`, `interruptAgent`, `stopAgent`, `restartAgent`, `discardAgent`), and qits-workspaces'
agent proxy, `/workspaces/agent/<agent id>/…` (`core/workspaces/agent-proxy.ts`), which reaches the
daemon of whichever slot the agent is placed in now: `terminal` and `chat` (WebSockets the service
joins to the agent's running harness command), `log` (its command's log), `files[/…]` and
`detection` (the daemon's `agent-worktrees/<agent id>/…`), and `prompt-refinements`; `agentRoute`
gives the daemon's generated call that address (its `path` is only what the daemon's types ask for;
none of it is sent). How the agent runs is its own `getAgent`
(`runState`, `harness`, `activity`); nothing looks the harness command up. The slot's status
strip, its container verbs and its harness install (sign-in, plugins) are the workspace page's.
The slot's hint channel (`WorkspaceHints`, `/workspaces/api/workspaces/{id}/events`) stays: it is a
REST door of qits-workspaces, not the container proxy. `agent-doors.spec.ts` beside the layout
holds it: it walks the imports of every source under `routes/agents/[agentId]/`
(the app's own, not `api/`) and fails on `workspaces/container`, `WorkspaceContainer`,
`container-proxy` or `containerRoute` in any of them, and it runs every operation the page calls,
addressed as the page addresses it, and fails on any request not to the agent's doors. The container proxy's addresses live in
`core/workspaces/container-proxy.ts`, which only the workspace page's code imports.

An agent's terminal (`agents/<agent id>/terminal`, `AgentTerminalPage`) is a WebSocket, not a domain event:
while the agent is RUNNING, its harness through qits-workspaces' agent proxy, at
`wss://workspaces.<domain>/workspaces/agent/<agent id>/terminal` (`agentTerminalSocketUrl`), opened
through `WEB_SOCKET` (`core/platform/web-socket.ts`; specs fake it); a harness started again
(`AgentStarted`) is a new socket. `TerminalSocket` sends `{"type":"data"}` and `{"type":"resize"}`
frames. Its reconnects are `ReconnectingSocket`'s (`core/workspaces/reconnecting-socket.ts`): a
server close with 1000 is final, any other reconnects (0.5, 1, 2, 4, 4 s, then `lost` until a
button, `visibilitychange` or `online`). The screen is xterm.js (`ui/components/terminal-screen/`),
loaded lazily in the browser only; its stylesheet is imported in `src/styles.css`. A browser spec
waits for the screen's text with `drawn()` (`terminalText(opened)` in a page spec,
`src/testing/browser/terminal-screen.ts`), never with a poll: the lazy import, xterm.js's parse and
its paint outlasted the poll's one second on a busy release slot (qits-3981). The tab links the
workspace's page for the harness install.

A slot's harness install is the container's, shared by every agent it hosts, so it is on the
workspace page (`patterns/workspaces/harness-setup/`, epic qits-1667; it was the Terminal tab's):
the sign-in notice (`HARNESS_REPORT`, the daemon's `availableAgents`, `authenticated: false`, read
by the harness setup and handed to `app-sign-in-notice`; Open the sign-in terminal is
`SIGN_IN_TERMINAL`, `openSignInTerminal`, whose command the screen attaches to until it ends, at
`…/workspaces/container/<slot row id>/terminal/commands/<command id>`,
`containerTerminalSocketUrl`) and the plugins on the shared agent home (`app-plugins-section`'s own
`HOME_PLUGINS`, `listPlugins`, and `PLUGIN_INSTALL`, `installPlugin`), through the container proxy
(`core/workspaces/agent-sign-in.operations.ts`, `agent-plugins.operations.ts`; qits-2146).

The Components page's backup sign-in (qits-1268, from qits-projects-frontend's backup panel) is
the same `TerminalSocket` and `ui-terminal-screen` on another socket: the githost's
`wss://githost.<domain>/githost/api/repositories/<repo id>/remote-login` (`remoteLoginSocketUrl`,
`core/repositories/remote-login.ts`), drawn by `patterns/repositories/remote-login-panel/`. An
`AUTH_REQUIRED` last backup on any repository puts an alert with "Sign in to backup remote" above
the tree; otherwise the action sits in the page header. It signs in through the wrapper when that
has a backup remote, else through a repository that asked for it (the credential store is shared).
When the session ends (a clean close, or Close) the page does what the old panel did: it reads the
repositories again (the resource's `reload()`), nudges every backup (`qitsMutation(BACKUP_SYNC)`,
`POST /githost/api/projects/{project}/repositories/backup-sync`, `backupSyncProjectRepositories` in
the githost pact; qits-3841)
and says how many were scheduled. It does not read again on a timer (qits-1270 forbids refresh
timers, and the githost emits no event for a backup's outcome), so an "Auth needed" turns into
an outcome on the next read. A refused sync is a quiet note under the terminal and nothing more.

An agent's chat (`agents/<agent id>/chat`, `AgentChatPage`) shows the agent's transcript and a
prompt box. The transcript is the agent proxy's `log` (the tab's own `qitsResource` over
`AGENT_TRANSCRIPT`, `GET …/workspaces/agent/<agent id>/log?channel=TRANSCRIPT`, the daemon's
`getCommandLog` of the agent's command), read again (`reload()`) every 3 s while the agent is
RUNNING and once more when it stops. Each read again sends the last answer's `cursor` and gets only
what is new (qits-5544): `HeldTranscript` (`core/workspaces/held-transcript.ts`), in the read's
params, holds the lines and the cursor of one agent in one slot; it adds only on `reset: false` and
replaces otherwise, as a daemon from before the cursor needs. The lines
become items in `core/workspaces/chat-model.ts`, drawn by `patterns/workspaces/conversation/`, which
tracks an item by its content (`keyed`), so an open tool result stays open when lines come in. The
live screen is the Terminal tab; Interrupt and Stop are the agent page's verbs (the old chat
Terminate is gone). The agent's own chat socket (`agentChatSocketUrl`, `ChatSocket`: it replays the
whole conversation on open and takes `{"type":"user","text":…}`) is kept in `core/`, but the tab
does not open it: `getAgent` does not say whether a harness runs as a chat, and the service starts
every agent in a terminal. `patterns/workspaces/prompt-composer/` keeps the prompt as the agent's
draft on qits-workspaces (`core/workspaces/agent-prompt.operations.ts`: `PROMPT_DRAFT` read through
a `qitsResource`, `PROMPT_DRAFT_SAVE` and `PROMPT_DRAFT_DELETE` through `qitsMutation`, `GET|PUT|DELETE
/workspaces/api/agents/{id}/prompt-draft`, a 404 is no draft; saved 750 ms after typing stops),
refines rough notes in the agent's container (`PROMPT_REFINEMENT`, `POST …/workspaces/agent/<agent
id>/prompt-refinements`, the daemon's `refinePrompt`) and sends the prompt to the agent by its id
(`AGENT_PROMPT`, `POST /workspaces/api/agents/{id}/prompt`, `promptAgent`), which resumes a stopped agent to
hear it. The tab also reads the slot's hint channel (`WorkspaceHints`,
`/workspaces/api/workspaces/{id}/events` through `EVENT_SOURCE`): `prompt-draft` adopts another
device's draft (it reads the draft again). There is no speech input. The chat operations' pact
spec makes their calls at the daemon's own address, where the agent proxy forwards them, and binds
what the daemon answers there.

An agent's files (`agents/<agent id>/files`, `AgentFilesPage`) are its worktree on the slot's daemon, through
the agent proxy (`core/workspaces/agent-files.operations.ts`: `WORKTREE_FILES`, `WORKTREE_FILE`,
`WORKTREE_DETECTION`, `listFiles`, `readFile`, `detect` at `…/workspaces/agent/<agent id>/files`,
`/files/content`, `/detection`; their pact spec makes the same calls at the daemon's own address,
where the service forwards them, and binds what the daemon answers there): the whole eager tree in
one read (a `qitsResource`, as are the detection and the open file), every gitignored directory as
a dimmed stub opened one level per press (`WORKTREE_FILES`' `fetch`, as an ignore file is read
when its list is turned on), and the detection
(frameworks, the source-to-test graph), applied only while its `generation` is the tree's. The open
file is the URL's `path` (and `lines`, the anchored range). The tree model and the filters are pure
functions in `core/workspaces/file-*.ts` (search and manual rules open the tree fully, a framework
narrows to its members; rules run framework → ignore list → manual, last match wins; an ignore list
reads the tree's own `.gitignore`/`.dockerignore` files, each scoped to its directory; a test one
link from its source leaves the tree except while searching, and the viewer links them both ways).
The slot's `files` hint reads the tree, the detection and the open file again. Lines picked in the
viewer go to `PickedContext` (`core/workspaces/picked-context.ts`), which the Chat tab's prompt
composer lists, inserts, saves in the draft (`{"text":…,"picked":[…]}`) and appends to what it
sends when not pressed in.

The workspace pages' writes (qits-1243) go through `qitsMutation` (qits-2146) over
`core/workspaces/container-actions.operations.ts` and `agent-actions.operations.ts`: a slot's
container verbs on the slot's page only (`CONTAINER_ENSURE`, `CONTAINER_STOP`, `CONTAINER_RECREATE`,
`patterns/workspaces/container-actions/`: `ensure-`, `stop-`, `recreate-container`; Stop and
Recreate are confirmed naming the slot's agents, from `listWorkspaceAgents`, and afterwards name the
agents the answer's `affectedAgentIds` lists), the agent's own verbs on the agent page
(`AGENT_INTERRUPT`, `AGENT_STOP`, `AGENT_RESTART`, `patterns/workspaces/agent-run-actions/`, epic
qits-1667: Interrupt while RUNNING, Stop unless
STOPPED and Restart while RUNNING or STOPPED, the last two confirmed; `interruptAgent`,
`stopAgent`, `restartAgent`) and Discard on the agent page (`patterns/workspaces/agent-discard/`:
confirmed, then `force` after the service's 409). A STOPPED agent says so wherever its status shows
(`app-agent-status`, `runStateLabel`). A
refusal is shown in the service's words: each write reads the error body's `message` and `code`
(its `errorConsumes`, `REFUSAL`; `runRefusal` in `core/workspaces/refusals.ts` reads them off the
mutation's `QitsApiError`), and the pact binds them on each recorded refusal. After a
write the page reads its data again. No recording holds a
successful recreate or a forced discard, so their success paths are covered by plain specs only.

**The agent doors' recordings (epic qits-1667)** are qits-workspaces' `promptAgent`,
`getAgentActiveProcess`, `stopAgent`, `restartAgent`, `interruptAgent` and `listWorkspaceAgents`,
and `affectedAgentIds` on a stopped slot, in `@qits/workspaces-golden-masters` from 2026.1029.225748
on; the stores' pact specs bind them and the specs answer with them. The one answer still borrowed:
the agent page's screenshot of a start in flight, since `getAgentActiveProcess` is recorded only with
no start running; it shows the slot lookup's recorded live start (the same `{ technicalProcessId }`).

This app has no runners page of its own (epic qits-1481, ahead of qits-workspaces-service dropping
its runner doors in qits-1532): `WorkspaceRunnersPage`, `RunnersStore` and the
`patterns/workspaces/{runner-card,register-runner-form,install-line-panel}/` it used are retired.
Beside the Agents page's Workspaces heading, Targets opens the System section's Targets page
instead (`system/targets`, the in-app exit `open-system-targets` `open`, qits-2351), where execution
targets are now managed; its old cross-origin link (`PlatformOrigins.page('system')` +
`/system/targets`) answered 404, as `/system` is qits-system's API prefix. A slot's status strip no longer names which runner it is placed on
(`patterns/workspaces/slot-status/`, `placementNote` in `core/workspaces/agent-labels.ts`): the
field it read, `workspace.runner`, is gone from what this app consumes, ahead of the service
dropping it.

**Work and Releases are of all projects (qits-5892)**, at `/work` and `/releases`, not below a project.
`ProjectScope` (`core/projects/project-scope.ts`) reads the address alone: the repeatable `project`
parameter names the chosen ones, none is all. Every list there is one read with those as its `project`
parameters, never one per project, and one live stream. `app-project-filter` writes the parameter;
links between the lists keep it (`ProjectScope.query`), one item's, request's or build's page keeps
what the list showed. A row names its project (`app-project-tag`) unless exactly one is chosen, and
its actions go by the row's own project. An unknown slug reads nothing and says so. The old addresses
below `/projects/<slug>` redirect nowhere (`ProjectNotFoundPage`); only `work/create` stays there.
In tests `mergedDoors` (`src/testing/merged-doors.ts`) answers these doors from the recordings of one
project, and `src/testing/browser/two-projects.ts` makes the lists of two.

With no project open, the sidebar shows its global sections in the project's sections' place
(`globalLinks` in `layout/shell/shell.layout.ts`), above Network access: the sections that belong
to no project. A `GlobalLink` is one of two kinds. `kind: 'exit'` is a section of this app, a
router link through its declared exit (`[qitsExit]`, a `GlobalPath` with no params), current on
every page below it (the root Artifacts of qits-2316 is gone, qits-2477): first Projects
(`open-sidebar-projects`, `exit('projects')`, qits-2532), the project picker, current on it; then Work and
Releases (`open-sidebar-all-projects`, qits-5892; their links keep the chosen projects), Events,
Agents (`open-sidebar-agents`, `exit('agents')`, qits-5418), System
(`open-sidebar-system`, `exit('system')`, qits-2344), Mirror (`open-sidebar-mirror`,
`exit('mirror')`, qits-2357) and Orchestrator (`open-sidebar-orchestrator`, `exit('orchestrator')`,
qits-2359), IdP admin and Toggles (below). Such a section may list its own pages below it
(`children`, qits-2346), as a project section does: rendered (not merely hidden, qits-2225) only
while the URL is within the section (`openGlobalChildren`), with the same markup, each its own
exit (a `GlobalPath`); the entry is then marked by `globalCurrentOf`, `currentOf`'s rule: `page`
on its own page, `true` while one of its pages below it is the current one (that page `page`).
System's are Services, Nodes, Configs, Secrets, Targets and Signing keys
(`open-sidebar-system-page`, `services`/`nodes`/`configs`/`secrets`/`targets`/`signingKeys`,
`exit('system/swarm/services')`, `exit('system/swarm/nodes')`, `exit('system/swarm/configs')`
(qits-2348), `exit('system/swarm/secrets')` (qits-2350), `exit('system/targets')` (qits-2351),
`exit('system/signing-keys')` (qits-4182));
qits-2347…qits-2356 add one each.
Mirror's are Caches and OCI upstreams (`open-sidebar-mirror-page`, `caches`/`upstreams`,
`exit('mirror/repositories')`, `exit('mirror/upstreams')`, qits-2479); Caches stays current on one
cache root's page below it. Orchestrator lists its processes (qits-2480): Garbage collection
(`open-sidebar-orchestrator-page`, `gc`, `exit('orchestrator/processes/:kind')` with `kind: 'gc'`,
the page `orchestrator` redirects to), Manifest scan (`scan`, `kind: 'scan'`) and SBOM check
(`sbomCheck`, `kind: 'sbom-check'`, qits-2490), a static list, as the shell reads no processes.
IdP admin (`open-sidebar-idp`, `exit('idp')`, qits-2481) is the idp's own admin
(qits-idp-frontend) inside this app: its pages are Clients, Users and Signed-in devices
(`open-sidebar-idp-page`, `clients`/`users`/`devices`, `exit('idp/clients')`, `exit('idp/users')`,
`exit('idp/devices')`), each a page (`routes/idp/<page>/`) that shows
`PlatformOrigins.page('idp')` + `/idp/<page>` in a frame filling the main slot
(`patterns/idp/idp-frame/`). The idp's admin pages draw no navigation of their own; this sidebar is
theirs. The door and the idp are the same site, so the frame opens signed in. With no idp origin
(the server render) there is no frame. Toggles (`open-sidebar-toggles`, `exit('toggles')`, qits-2704) comes
last, after IdP admin: qits-toggles' declared feature toggles (`routes/toggles/`), the list at
`/toggles` and each toggle's ordered rule editor at `/toggles/:slug`; it has no pages below it and
no create control, since a toggle exists only by its declaration in qits-toggles-goservice's code. A USER
rule picks people by username (qits-2725): the editor reads qits-idp's `listUserSubjects`
(`core/idp/user-subjects.operations.ts`, `USER_SUBJECTS`, qits:admin, qits:admin-agent or qits:desk-admin) beside
the toggle, and "Add a person" appends that person's subject. Each subject that is an account is
named under the rule; any other (an agent's `tok-…`, a service client) stays its id, and typing
stays the fallback. A refused (403) or failed listing hides the picker and says to type the ids.
The idp pact (`user-subjects.operations.pact.spec.ts`) skips itself until the pinned
`@qits/idp-golden-masters` records both states, and `contracts.pacts` names qits-idp-service only
once that pin has written `pacts/qits-landing-app_qits-idp-service.json`, because a declared
provider with no pact file is a publish the release refuses. Its calls, and the toggles and release-request pact specs', carry the state's own `authorization` (`src/testing/state-bearer.ts`, qits-2805): a recording made with `Authorization: {authorization}` puts the header in the pact, and the mock server refuses a call without it. `kind: 'external'` leaves the app at `href` through an
`external(...)` outcome; no global section uses it today. With a project open the list is empty.
The trail in the top bar names the sidebar's layers, not the route taken (qits-2570, which
replaced qits-2386's per-route trail): one crumb per layer of left navigation, each naming what owns
the layer, and none for the page within a layer, which the sidebar's highlight shows. `layer` in
`layout/shell/shell.layout.ts` decides it from the route alone, so the server render reads the
same. The shell draws three sidebars, and one page replaces one of them:

| Layer                                                       | Pages                                                                                                                                                                                        | Trail                                    |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| root (global sidebar)                                       | `/projects`, `/desk`, `/system/**`, `/mirror/**`, `/orchestrator/**`, `/idp/**`, `/work/**`, `/releases/**` (their one item or request after the brand), legacy `/artifacts/repositories/**` | `Qits`                                   |
| project (project sidebar)                                   | every `/projects/<slug>/**` page outside a repository (Ideas, Components, Deployments, Setup, …)                                                                                             | `Qits › <project>`                       |
| repository (repository sidebar, qits-2492)                  | `/projects/<slug>/components/<repo>/**`                                                                                                                                                      | `Qits › <project> › <repo>`              |
| UI builder (its own navigation, `SidebarOutlet`, qits-2493) | `…/components/<repo>/ui-builder`                                                                                                                                                             | `Qits › <project> › <repo> › UI Builder` |
| Nodes (its own sidebar, qits-5015)                          | `/nodes`, `/nodes/-/add`, `/nodes/-/services/**`, `/nodes/-/orphans`                                                                                                                         | `Nodes`                                  |
| Nodes, one node                                             | `/nodes/<node>`                                                                                                                                                                              | `Nodes › <node>`                         |

Every crumb but the last links its layer's landing page through `follow-breadcrumb`, which has
exactly four exits: `home` (the brand, `''`), `nodes` (the brand in Nodes, `nodes`), `project` (`projects/:slug`, the crumb keeping its
`CrumbMarks`) and `repository` (the repository's Overview); the UI Builder crumb is always last,
and is there from the server render on, not once the page fills `SidebarOutlet`. The last crumb is
text marked `aria-current` through `ui-breadcrumbs`' `current`: `page` on the layer's landing page
(`/projects` for the root, `/projects/<slug>`, the repository's Overview, the UI builder),
`location` on every other page of the layer. With no project open the brand alone is the trail:
it is then where the user is, text and not a link, shown below 768px too, and with no "…". One
exception keeps a crumb in the root layer (qits-2533): a page below a global section's page names
its thing by its decoded id (`globalLeaf`), after the brand and with no section crumb:
`Qits › <service id>`, `Qits › <node id>` (its tabs `location`), `Qits › <terminal id>` (Nodes
stays current there), `Qits › <cache repository>`. None of these pages draws a sidebar of its own
yet. The way back from a deep page (a request to its list, a contract state to Contracts) is the
sidebar's highlighted entry, not the trail: every page keeps one (`shell.layout.browser.spec.ts`
holds one table per layer with the entry each page highlights).

The brand names the UI the page is one of (qits-5015), and the button beside it opens the menu of all
of them: Qits (home), Nodes (`/nodes`) and Public (`/public`). `layout/shell/platform-uis.ts` is the one list; an entry
(`UiEntry`, `ui/components/breadcrumbs/`) is a route of this app or, with kind `external`, an
application at its own address, left for through an `external(...)` outcome (none yet). Another
application is another entry there with its outcome in `switch-ui`. `uiAt(url)` says which UI a URL is
in. A UI of its own brings its own sidebar: in Nodes the shell lists only Overview, Services, Orphans and Add a node
(`open-sidebar-nodes-page`) and the theme, in Public only Overview (`open-sidebar-public-page`) and
the theme. Below 768px, where crumbs replace the brand, the "…" menu
lists the UIs below the path.

The Nodes pages (qits-5015, epic qits-4986) are the platform's private network, from nodes-control
(`core/nodes/`, `patterns/nodes/`): the overview (`/nodes`, `NodesPage`), one node (`/nodes/<node>`,
`NodePage`) and the invite of a new one (`/nodes/-/add`, `NodeAddPage`, `?target=` preselects; `-` can
be no node's name). A node is named by its target's name in URLs and joins, as qits-system keeps those
unique. The overview shows the same pairs twice: as a graph (`ui-node-graph`, from 768px up) and as
a list (`app-node-links`), which does all the graph does. `node-links.ts` makes one entry of a pair
from both nodes' reported paths, the direct connections and the open suggestions: `direct` once
either side is, since one working direction is enough; `broken` only when neither is and a defined
connection reports a problem, or no path works; else `gateway`, `suggested` or, when a connection is
defined and nobody has reported a path, `unknown`. Dragging a card's round button to another card
means "this one calls that one directly" and opens the same dialog as the list's button
(`app-connect-dialog`): the callee's reported addresses and a port, which left empty is the
reported one. Another address is the CLI's to give. A pressed line marks its entry in the list, where
Change, Delete, Accept and Dismiss are. The app does not know the caller's roles: a 403 is told in
words (`nodes-refusals.ts`). An interface, a problem and a name come from machines and are only ever
interpolated as text. "Add a node" shows one line to copy, the invite's `line` with the join token
in it, as nodes-control answers it: never compose it here. Its checkbox sends `outside: true`, for a
machine with no way to the private network; a 409 `outside-unavailable` is told beside it. It lives in the add page's memory until
Done or a navigation: never in a URL, a storage, a log or a data mark. Staleness: nodes-control's live
stream (`followNodes`), and without it `NODES_EVENTS` (`core/nodes/nodes-events.ts`), read again
everything the page shows: one node's change can show at another (a removed one is missing in the
others' paths), so the ids are not read. The time of the last contact changes without an event and is
as old as the last read.

Since qits-5342 a node on qits-release's list (`GET /release/api/placement-nodes`) runs its releases in
containers of nodes-control, no longer as leases of its target. So for such a node the leases of the
Targets page show no running release; the containers do (`qits nodes containers list`: one per request,
the preparer, the keeper of the files and the shared image builder). A step's node is still `targetName`.

A joined node's memory, CPU and storage (qits-5331) come from `NODE_RESOURCES` (`listNodeResources`), one
call for all nodes, which each page reads once and polls (`NodeResourcesRead`). The list shows them with
the fullest file system (`app-node-usage`), the graph's cards the CPU, and the node's page all of them
(`app-node-resources`). `core/nodes/node-resources.ts` says them in words. A value's age is the service's
`ageSeconds` plus the time since the answer, never `receivedAt` against the browser's clock, and is
counted anew at each attempt to read, a failed one too: so values turn out of date (over a minute old)
also when nothing can be read any more. An old value is shown with its age, a missing one as "not
known" or a dash, never as 0%. A storage percentage is used / (used + available), as `df` has it. A
file system the agent cannot see is named as not measurable. When the read fails, one line says so and
the rest of the page stays.

The nodes' Docker subnets (qits-5336, nodes-control's contract §18) come from `SUBNET_LIST`
(`listSubnets`), one call for all nodes, which each page reads once (`NodeSubnetsRead`). The live stream
tells of subnets, settings and the progress of a switch, so nothing polls. `core/nodes/node-subnets.ts`
has the words. Which subnets overlap is the service's to say: never calculate it here. The list shows
the subnet of each joined node's swarm and one line per conflict (`app-node-swarm-subnet`); a card of
the graph in a conflict has a danger border and the row "subnet conflict", with every conflict as its
title and accessible name. Every place in the graph has room for that row (`ROOM`), so a conflict moves
no card, and no line is drawn for one: lines mean paths, and a VPN is no node. `settingConflicts` are
plans and show on the node's page alone. That page (`app-node-subnets`) lists the Docker networks and,
while the node is in no swarm, offers two steps: save a subnet (`SWARM_SUBNET_PUT`; the service stores a
conflicting one too) and Switch to swarm (`NODE_SWARM_CREATE`), which nothing here can undo. So the switch
uses only what is saved: it waits while a field differs from that or the last read failed, asks first
with the saved subnet and size, and takes the question back as soon as they or a reason against it
change. Never switch a real node for a test: the recordings prove it.

Memory for each service (nodes-65, nodes-control's contract §14.11): once a node's agent has reported
Docker, its page shows `app-node-allotments`: for each service its percentage of the usable memory, what its
containers have, the largest new job and the largest other container it can get now, and what is left for it
when the others use all of theirs (`keptPercent`). While the percentages are off, `largest` works out what
they would leave, as nodes-control then answers with the free memory alone. An administrator sets
a percentage, takes it back with an empty line, and switches the percentages of the node on and off
(`ALLOTMENT_PUT`, `ALLOTMENT_DELETE`, `ALLOTMENTS_SWITCH`). Off, nodes-control only shows them. Switching on
is asked first and names the services that have containers there and no percentage: they get nothing new
from then on. The live stream tells of a changed percentage, nothing announces a container's memory, so the
table polls as the node's memory does. A nodes-control from before 2026.1229.10055 has no `allotmentsApply` in
its node and no `load` in its resources: the page then shows neither the table (nor reads it) nor the rows
of the load. The table's own browser spec shows it (`applied`); the page's cannot, as
no recording lists the containers of one node.

Maintenance (qits-5349, nodes-control's contract §14.13): the page of a joined node shows whether it is in
maintenance and until when, what a window has stopped, the one window by hand (start or plan, change, end)
and the recurring ones (`app-node-maintenance`, `NODE_MAINTENANCE`); the list and the graph mark a node in
maintenance from its `maintenance`. Times are shown in the browser's zone, as they are typed, and name it
(`localMinute`, qits-5915). A planned start that comes while its form is open is dropped
(`startedMeanwhile`). A recurring window that holds can be ended for this time only
(`MAINTENANCE_OCCURRENCE_END`); a nodes-control without that call has no `endedAt` in its windows, and the page
then does not offer it. It sends the `startedAt` that the page shows, so that the next occurrence is never ended in
its place (`other-occurrence`), and nothing where nodes-control has no `startedAt` yet. `app-maintenance-form` is the form of both kinds. The containers run on
by default. A window that stops them is confirmed only below the list `running`, read again for the question.
While a container of qits-workspaces runs there (a workspace or the desk, `holdsWorkspace`), and for a window
that starts later, the question says that workspaces and agents pause and go on by themselves (qits-5833), and
that commands running in them are lost (`data-pause`). The live stream tells of all of it, also a window that starts or ends by
the clock, so nothing polls. The days and times of the form are still `core/system/target-maintenance.ts`'s,
the windows of targets: whoever removes those (qits-5346) moves these helpers.

Containers and orphans (qits-5341, nodes-control's contract §14). A node's page says what its machine can
do (`capabilities`: gateway, Docker, swarm manager/worker/none, KVM, architecture, when Docker last
reported; `core/nodes/node-containers.ts` has the words) and, once its agent has reported Docker
(`dockerReportedAt`: the control service places nothing where Docker never answered), the containers
consumers requested on it (`app-node-containers`, `CONTAINER_LIST`, `?node=` alone): consumer,
reference, image, state (`node away (was …)` while its node is away), health, exit code and out of
memory, memory, started, with Start, Stop and Give up (asked first: its volumes stay a week as
orphans) and Inspect, which reads one container's Docker inspect document on demand (`CONTAINER_READ`)
and shows it as it is in a collapsible block. The Orphans page (`/nodes/-/orphans`, `NodeOrphansPage`;
the sidebar's Orphans and the overview's button) lists `ORPHAN_LIST`: node (linking its page), kind,
name, size, last consumer, since, when it goes by itself (`never` for a null `deleteAt`) and state,
each with Remove (asked first; `ORPHAN_REMOVE` by node, kind and id). The writes are an administrator's:
a 403 says which roles (`EDIT_FORBIDDEN`), a `no-space` start nodes-control's own words. An orphan may
be a swarm service too (qits-5769): the question says that its volumes and networks stay, whoever
removes one that still runs types its name first (an owner's decision), and a removal waits, in words,
while the manager of its swarm does not answer. No event announces a container or an orphan: Refresh
and each write read again, and the Orphans page polls (`pollServices`). nodes-control
records the containers of a known node only as asked with `consumer` too, so the pact binds
`listContainers` by its 403 and 404 alone, the plain specs derive their rows from that recording, and
no screenshot shows a node with containers until nodes-control records `?node=` alone.

The services in the Docker swarms of the nodes (qits-5769, nodes-control's contract §16) are at
`/nodes/-/services` (`NodeServicesPage`), a block for each swarm (`app-swarm-services`, titled by its
acting manager, as Docker names a swarm by an id alone): its machines, the services that nodes-control
runs in it (`SERVICE_LIST`, `SWARM_LIST`), those it has not taken over (`unmanaged`, linking the swarm's
old page `/system/swarm/services/<name>`), and how many are orphans, with the way to that page. A
service is addressed by its id, `/nodes/-/services/<id>` (`NodeServicePage`): its state, what became of
its last change with the failed tasks and the end of their output (`app-service-result`), its tasks,
and, folded, the earlier changes (`SERVICE_RESULTS`, read when opened), the environment with the names of
its secrets, and Docker's inspect document. `core/nodes/node-services.ts` has the words and the colours: a
result that was rolled back or failed is red although the service runs. Both
pages only show, but for the removal of an orphan and the move of a service (below). A swarm that is away hides nothing: a warning names the manager, and each
service says the state from before. A node that says it is in a swarm that nobody reports is named on the
list (`unreportedNodes`). Both pages poll (`pollServices`) and follow `SERVICE_EVENTS`.
A service of the consumer `qits-deployments` leads to its component and its project's deployment requests
(`app-service-links`, `serviceApplication`). The other way, the container of a deployment request and the
deployment on a component's tile open the service's page when nodes-control has one of that name
(`app-deployment-container`, `deployedServices`; `ComponentFacts`, `SERVICE_STATES`, whose tile also says
how the service is, `serviceChip`, qits-5959); without one the container is plain text and the tile a dash. No recording of qits-deployments names a service of nodes-control's recordings, so the pages'
plain specs derive one, and the components' browser specs (`app-service-links`, `app-deployment-container`,
`app-unreported-node`) shoot and follow these links with a name or a node as their input.

_Move to another node_ on the page of such a service (qits-5941, `app-service-move`,
`core/deployments/service-moves.ts` has the words) is offered to the roles that may (`MOVE_ROLES`, read
from the token by `viewerHasRole`, `core/auth/viewer-roles.ts`). It asks the deployer for each node with
`check` (`MOVE_SERVICE`), shows its reason as it is, and confirms before the move. The move itself is the
newest one of the service in `SERVICE_MOVES`, so everybody sees it, whenever they open the page; the live
stream of the project's deployments names the application at each step. A move can go from any step to
`removing`, so the way back is one sentence and not a list. Both copies have the same name and an id, and
so a page, of their own: the old copy's page leads to the one that is to run (`SERVICE_NAMES`), also once
the old one is a 404, but only while the page stays open, as a 404 names no service. A failed move
shows until the service is changed again. `src/testing/browser/service-moves.ts` makes the recordings of
the two providers name one service.

What the containers of a thing use (nodes-146, `app-container-use`,
`patterns/observability/container-use`) is one piece for the pages of a deployment request, a workspace
and an agent: `kind` and `owned` name whose containers they are (`CONTAINER_USAGE`, qits-observability),
an agent's being those of its workspace. How many agents share the container is said, and the figures are
not split. An amount nobody measured is "not known", never 0, and a real 0 is `0 B`. `version` narrows a deployment to
one version, with the sum of all versions beside it, whose kills are not red: they may be of a version
before. A container of a node that was not heard of (`state` silent) has not ended: it is in no sum, and that
is said. It says when the figures were read. It is read on opening, and does not poll: from then on
`followUse` (nodes-153) tells what runs now, about every 5 s, and `withLive` puts that into the read, which keeps
the highest of the day, all kills, and what ended. While the stream lacks a container that the read has as running, the read
alone is shown, and `rereadForStream` reads again. Without the stream there is Read again. It shows nothing with a qits-observability from before the read (404) and
while no node measures at all (`measuredAt` null); to a caller who may not see it (403, or `deploymentsOnly`
for a workspace) it says so. An agent that has ended shows nothing: others may use its workspace now.
`openRoute` answers the read in every page that has the piece, with the recorded deployment or workspace.

The clean-up of a node (qits-5497, nodes-control's contract §20.4): below its containers, and so only once
its agent has reported Docker, `app-node-cleanup` shows what the agent removed in the last 30 days and how
much space that freed (`NODE_CLEANUP`, `getNodeCleanup`). What it could not remove comes first, with
Docker's reason, only ever as text. Each list shows its newest ten, then Show all; the answer has all of
them. The totals are the service's, and a size nobody knows is a dash, never `0 B`. Removals are not
grouped by run, as the API names none. A null `lookedAt` means that no clean-up was reported yet; older
removals show all the same. No event announces a clean-up and nothing polls: it is read on opening and with
Refresh, and "Last looked at" says how old it is.

A workspace whose container nodes-control placed (`home: nodes`, qits-5341) names its node in its
status strip and in the project's Agents page (`placementNote`), says "node away" while its runtime
detail starts so (`nodeAway`), and offers Give up placement (`app-container-actions`, confirmed with
the warning that `/workspace` is lost), which is `deleteWorkspaceContainer`: qits-workspaces has no
route of its own for it, and deleting a nodes workspace's container gives its placement up. A start no
node has the memory for (409 `NO_SPACE_AVAILABLE`) says "No space available" with the service's words,
and that nothing is queued. `home` and `node` are in `LEFT_OUT_FIELDS`: no recording of
qits-workspaces holds them yet, so no pact binds them.

The Public page (qits-5261; `/public`, `PublicPage`, `patterns/public/`, `core/deployments/public-edge*.ts`)
shows what the public ingress, the edge, serves, by public host, as qits-deployments asked it
(`PUBLIC_EDGE`, `getPublicEdge`). The edge's own state is the subject; what is declared only marks a
difference (`down`, `undeclared`, and a `refused` path that is `still served`), listed first and marked on
the row. What is unknown is never said to be down: while the edge's `state` is not `ok`, or
qits-deployments could not be read again (`known` false), every path that is not `refused` is `unknown`,
and the last answer's figures stay with its time. The old entry, qits-public, is not on it. `refused`
says that the path's application does not have it, as another one has it or a limit is reached: the row
is `not public`. The page only shows: nobody refuses a path or opens it again (qits-5278). A row is one
host, path and application (`pathKey`), as a hand-over has two for a time. qits-deployments
records `getPublicEdge` only while the edge answers, so the specs read `src/testing/public-edge.ts`, typed
by what the app reads, for the other states.

An artifact's page is below the repository that publishes it (qits-2477, which removed the root
Artifacts section of qits-2316, its store repository page and its listings):
`projects/<slug>/repositories/<repo>/artifacts/<store>/<kind>/<name>`, `<store>` qits-artifacts'
store repository (`qits` images, `npm`, `maven`, `daemons`, `docs`), as `placeOf` maps a released
artifact (`core/repositories/repository-artifacts.ts`). The repository's page and its Artifacts
list them (`open-repository-artifact`); each page's back link opens the repository's Artifacts. The
pages read the store through `core/artifacts/artifacts.operations.ts`; qits-artifacts sends no
domain event: Refresh reads again. qits-artifacts-frontend still hands its old pages off to
`artifacts/repositories/<store>/<kind>/<name>`, so those stay entries (`qitsEntry`) of the same
pages; they name no repository, so the back links hide. Every other old `artifacts/…` address
opens the front door.

`repositories/<repo>/artifacts/<store>/images/<image>` (`ArtifactsImagePage`, qits-2324) is one image of an
image store; `<image>` is one segment (a slashed name rides as `%2F`, which the router decodes and
the client encodes again). Three reads, nothing per row: `ARTIFACT_IMAGE_TAGS`
(`listImageTagSummaries`), `ARTIFACT_IMAGE_MANIFESTS` (`listImageManifestSummaries`) and
`ARTIFACT_IMAGES` (`listImages`, for the image's own row: "N tags · M manifests · <size> (union over
this image's blobs)"; when it fails the header says the size is unknown and the page stays up). The
tags newest push first (`newestPushFirst`), each with its manifest digest, referenced bytes (not
additive, which the caption says), pushed and last accessed ("Never" for null); the manifest
inventory with its tags ("Untagged" when none), media type, bytes, created and last accessed, and a
count of the untagged ones when there are some. Digests are shortened (`shortDigest`) until "Show
full digests" (`toggle-image-digests`, a stay: a page-local signal). "← Artifacts" and a non-image
store's note lead back (`leave-artifact-image`). A 404 on any read is "There is no repository
called <repo> in this store", a 400 "<repo> is not an image repository", and an image missing from
`listImages` with no tag and no manifest (the doors answer it with empty lists) "There is no image
called <image> in this repository". No event, no polling: Refresh reads all three again. The pact
reads both doors in "a store holding one artifact of every kind" and "an image with a manifest no
tag names" (with its `listImages`), each list at its recorded count (one image's, which no other
suite pushes), and in "a store with nothing published" by status only, as the empty listings above.

The per-repository cleanup page (qits-2329) is gone (qits-2477): the daily gc does that work.

`repositories/<repo>/artifacts/<store>/daemons/<daemon>` (`ArtifactsDaemonPage`, qits-2327) is one daemon of
a daemon store; a daemon name is bounded to `[a-z0-9][a-z0-9._-]{0,63}` by the wire, so it is one
plain segment. One read, nothing per row: `ARTIFACT_DAEMON_VERSIONS` (`listDaemonVersions`), "N
versions · newest first", the table in the wire's order: the version, its size (the version's own
blob, not totalled: the caption says the store page's figure is the union over the daemon), its
digest (`shortDigest`, the whole `sha256:` value in the cell's title), published and last accessed
("Never" for null; a note says a digest-addressed read does not move it). A version's button
downloads it (`download-artifact-daemon`, a stay reached on the press): `ARTIFACT_DAEMON_DOWNLOAD`
(`getDaemon`, `GET /artifacts/daemons/<daemon>/<version>`, the daemon wire, which carries no
repository segment, as a note says) through `HttpClient`, so `qitsBearerInterceptor` signs it, as a
Blob (`daemonDownloadParams`), saved through an object URL as `<daemon>-<version>`; a navigation
would carry no bearer. A failed download says so under the table. "← Artifacts" and a non-daemon
repository's note lead back (`leave-artifact-daemon`). A 404 is "There is no repository called
<repo> in this store", a 400 "<repo> is not a daemon repository", and an empty list one sentence:
the daemon has no published versions here, and an unknown daemon answers the same (200 with no
versions). No event, no polling: Refresh reads again. The pact binds `listDaemonVersions` exactly
in "a daemon with two versions" and "a daemon nothing has published" (`contract-daemon` in
`daemons`, a contract name every state cleans up), and `getDaemon` in the first by status only (its
answer is bytes). No recording holds those bytes, so the browser spec answers the download with a
failure (`download-failed`), a status only, after checking its request.

`repositories/<repo>/artifacts/<store>/maven-packages/<coordinate>` (`ArtifactsMavenPackagePage`,
qits-2325) is one maven coordinate; `<coordinate>` is `groupId:artifactId`, one segment. Two reads
in parallel, nothing per row: `ARTIFACT_MAVEN_VERSIONS` (`listMavenVersionSummaries`) and
`ARTIFACT_SBOM_VERSIONS` (`listSbomVersions`, `maven` and the coordinate; its 404 means "no SBOMs",
not a failure, and any other failure keeps the table with its SBOM column "unknown" and a Retry).
The header shows the coordinate, its groupId and artifactId apart, and "N versions · M with an
SBOM"; the versions newest publish first (`newestPublishFirst`; the store answers oldest first),
their files sorted (`sortedFiles`) and wrapped, size, published and SBOM: `app-sbom-cell`
(`patterns/artifacts/sbom-cell/`, shared with the npm package page of qits-2326, so it takes the
package type and name and the page's two stays as inputs), "CycloneDX <specVersion> · <size>" with
Download, or "—". Download (`download-maven-sbom`, `saved` / `failed` stays, a failure said on its
row) reads `ARTIFACT_SBOM` (`getSbom`) as text through the generated client (the store wants the
bearer, so no bare link) and saves it as `<artifactId>-<version>.cdx.json`,
`application/vnd.cyclonedx+json` (`core/artifacts/sbom-download.ts`, browser only). Every SBOM
read sends the name as the generated client encodes it, one segment (`eu.wohlben.qits%3Acontract-maven`,
`%40qits%2Fangular`), as the versions door's reads do; the store reads that spelling (qits-2409; the
`literalSbomPaths` rewrite qits-2325 added is gone), and the specs that read SBOMs expect it. SBOMs of
versions the store no longer holds are counted under the table. A 404 is "There is no repository
called <repo> in this store", a 400 "<repo> is not a Maven repository" (linking the repository's Artifacts), an
empty list "There is no Maven coordinate called <coordinate> in this repository"; "← Artifacts" and the
note's link lead back (`leave-maven-package`). No event, no polling: Refresh reads both again. The
pact reads the versions and the SBOM list in "a store holding one artifact of every kind" (one
version, the SBOM list a 404) and "a maven coordinate with an sbom on one of two versions" (two
versions, one SBOM, and its document by status and media type), and in "a store with nothing
published" by status only; every SBOM list's 404 by status only.

`repositories/<repo>/artifacts/<store>/docs/<site>` (`ArtifactsDocsSitePage`, qits-2328) is one docs site of
a docs store. Every site name is scoped and slashed (`@changelog/qits-qits`), and `<site>` is one
segment: `@changelog%2Fqits-qits` in the URL (the router keeps `@` literal), sent to the door as
`%40changelog%2Fqits-qits`, as the generated client encodes it. One read, nothing per row: `ARTIFACT_DOCS_VERSIONS`
(`listDocsVersionSummaries`), "N versions · newest first" from its answer, the table in the wire's
order: the version, its file count, its size (the union of the version's own blobs; one caption
says the sizes do not add up), published, last accessed ("Never" for null), published from
(`publishedFrom`: `git.repository.name` · `git.branch.name` when present · the commit's 7
characters · `release.request.qualified-id` when present; "—" for none; plain text, the store
joins to no project) and Read (`read-artifact-docs-version`, qits-3057): this app's docs reader
at that version under the address's repository (`components/<repo>/docs/<site>/-/<version>`),
only for the `docs` store (the one the reader reads) and an address naming a project and a
repository. "← Artifacts" and a non-docs store's note lead back
(`leave-artifact-docs-site`). A 404 is "There is no repository called <repo> in this store", a 400
"<repo> is not a docs repository", and an empty list "There is no site called <site> in this
repository" (the door answers an unknown site 200 with no versions). No event, no polling: Refresh
reads again. The pact binds `listDocsVersionSummaries` exactly in "a store holding one artifact of
every kind" (`contract-docs-site`, one version on `main`) and "a docs site published by two
releases" (two versions whose metadata differ, the newer never read), and in "a store with nothing
published" by status only, as the empty listings above.

`repositories/<repo>/artifacts/<store>/packages/<package>` (`ArtifactsNpmPackagePage`, qits-2326) is one npm
package; `<package>` is one segment (`@qits/angular` is `@qits%2Fangular` in the URL; the router
decodes it). Two reads in parallel, nothing per row, and no `listRepositories`:
`ARTIFACT_NPM_VERSIONS` (`listNpmVersionSummaries`, the name sent encoded, as this `/artifacts/api/`
door takes it) and `ARTIFACT_SBOM_VERSIONS` (`listSbomVersions`, `npm` and the name; its 404 means
"no SBOMs", not a failure, and any other failure keeps the table with its SBOM column "unknown" and
a Retry). Both SBOM reads send the scoped name encoded too (`%40qits%2Fangular`, above). The header shows the name in monospace, its scope and own
name apart when scoped (`splitPackageName`), and "N versions · M with an SBOM"; the versions newest
publish first (`newestPublishFirst`, a null `publishedAt` last), their dist-tags joined or "—", the
tarball's size or "not measured" (never totalled, as a caption says: each tarball is a separate
archive, and unmeasured rows cannot be summed), published or "not recorded", and the SBOM through
the shared `app-sbom-cell`. Download (`download-npm-sbom`) saves the document through
`sbom-download.ts` as `<name without its scope>-<version>.cdx.json`. SBOMs of versions the store
no longer holds are counted under the table. A 404 is "There is no repository called <repo> in
this store", a 400 "<repo> is not an npm repository" (linking the repository's Artifacts), an empty list
"There is no package called <package> in this repository"; "← Artifacts" and the note's link lead
back (`leave-npm-package`). No event, no polling: Refresh reads both again. The pact reads the
versions in "a store holding one artifact of every kind" (`contract-package`, one version) and "a
scoped npm package with an sbom on one of two versions" (`@contract/contract-scoped`: two versions,
one SBOM, and its document by status and media type, the SBOM paths encoded), and in "a store with
nothing published" by status only. Neither explorer state records the SBOM list for its npm
package (each records it once, for its maven coordinate, a 404 too), so the npm page's 404s bind
that recording's status only.

Both package pages also show qits-maintenance's SBOM status per version (qits-2490), a third read
in parallel: `MAINTENANCE_ARTIFACT_VERSIONS` (`listArtifactVersions?ecosystem=&name=`, newest
first). Maintenance's `name` is the `mt_pin` spelling, which is the pages' own: maven
`groupId:artifactId` (the coordinate), npm `@scope/name` (the package), the ecosystem the SBOM
store's type (`maven`, `npm`); checked against live `listArtifacts`. The "SBOM status" column draws
`app-sbom-status` (`patterns/artifacts/sbom-status/`, `core/maintenance/sbom-status.ts`), joined by
version (`statusesByVersion`): a chip (Pending, Ingested, Missing, Failed; a FAILED read's
`sbomError` under it and in its `title`) and **Re-read SBOM**, `MAINTENANCE_INGEST_SBOM`
(`ingestArtifactSbom` `{ ecosystem, name, version }`, `qitsMutation`, `online-only`), whose 202 reads the
statuses again (`affects`: the version PENDING again); no event follows an SBOM read and nothing
polls, so Refresh shows how it went.
A version maintenance does not know shows nothing. A 403 on the re-read (`qits:agent` may read the
statuses, not re-read) names the roles that may and takes the action off every row (the page's
`rereadRefused`, bound two-way); any other failure is said on its row. The statuses refused (401, 403) leave the column out; any other failure keeps the table with a note and its own Retry ("Retry
the SBOM statuses"). The cell declares its interaction itself (`reread-artifact-sbom`, app-wide, one
pact interaction for both pages) because no recording of qits-artifacts and qits-maintenance names
the same artifact: the pages' browser specs answer maintenance with "no released artifacts" (`[]`),
so they never show a chip; the cell's own browser spec shoots the chips and both outcomes from "an
artifact released in several versions" and "manifests that pin artifacts", and the pages' plain
specs join a derived answer (`src/testing/package-page-statuses.ts`, the recorded rows put under the
store's versions). A provider state recording the versions of a stored artifact
(`eu.wohlben.qits:contract-maven` 2100.1.0/2100.2.0) would let the pages' screenshots show them.

The System section (qits-2344) is qits-system's one swarm, which no project joins:
`system/swarm/services` (`SwarmServicesPage`, replacing qits-system-frontend's `swarm/services`);
`system` and `system/swarm` redirect to it, and qits-2345…qits-2356 add the section's other pages
under `system/...`, each listed below the sidebar's System while the section is open (Services,
Nodes, Configs, Secrets and Targets so far, `open-sidebar-system-page`; Nodes stays current on a
terminal's page too). It is an entry point (`qitsEntry`): the old page
hands off to it with a full-document load; the sidebar's System exit names `system`, which
redirects, and Services below it names it; a service's page
leads back to it by name (`leave-swarm-service`). It reads through `qitsResource` over `core/system/swarm.operations.ts`:
`SWARM_SERVICE_LIST` (`listSwarmServices`, `docker service ls` on the manager qits-system runs on,
one swarm, not per target), one table in the server's order: name (linking the service's page by
its name, `open-swarm-service`, qits-2345), state, mode, replicas, image and ports ("—" when none published); no
Updated column, as the list door answers `updatedAt: null` for every row. The state is derived
from `replicas` alone (`swarmServiceState`, `core/system/swarm-service-state.ts`): a trailing
` (…)` dropped, `R/D` with D > 0 and R = D is Running, 0 < R < D Degraded, R = 0 < D Down, D = 0
Stopped, anything else (`global`, empty) "—"; it is marked derived from `replicas`. An empty swarm
(`[]`) is one sentence; a 503 (swarm inactive, docker's socket missing or timing out: never an
empty fallback) says the swarm cannot be read right now, with Retry; a 403 names the roles.
Staleness: the resource's `refreshOn`, `DEPLOYMENT_EVENTS` (`core/updates/app-updates.ts`;
`DeploymentFailed` is also what a swarm rollback sends) → the whole list, debounced 1 s.
qits-system sends no event for a service, so a change outside a deployment (docker by hand, a
scale) is not followed: Refresh reads again. The pact reads it in "a single-node swarm" (two
replicated services, `1/1`) and "a swarm running no services" (`[]`; the interaction and the
`empty` screenshot skip themselves until the `@qits/system-golden-masters` pin records it), in its
own part of the system pact (`swarm.operations.pact.spec.ts`, `assertPactPart`).

`system/swarm/services/<id>` (`SwarmServicePage`, qits-2345, replacing qits-system-frontend's
`swarm/services/:id`, also an entry point) is one service, `<id>` its name or id (docker takes
either). One read, `SWARM_SERVICE` (`getSwarmService`, `core/system/swarm-service.operations.ts`,
its consumes in `swarm-service.consumes.ts`): "← Swarm services" (`leave-swarm-service`), the name
(else the id) with the full id in monospace; facts (mode, replicas as served, image, ports or "—",
created, updated, `formatInstant`); rollout (update order, parallelism, failure action, restart
condition, the healthcheck joined); the environment's keys only (the door never serves a value,
which the page says) and the labels as `key=value`; mounts (type, source, target, read-only; none
is "This service mounts nothing."); networks (the id shortened to 12 characters, the whole in its
title, and the VIP address); tasks in the served order, shut-down ones kept as the last rollout's
history (the caption says so): slot, node hostname (plain text: `nodeId` is always null), state,
desired state, the error (red only when non-empty), and an Image column only when some task runs
another image than the service's; no Updated column (`updatedAt` is always null). No task is "Swarm
has placed no task for this service…", a scheduling problem only when a replicated service asks for
replicas (`asksForTasks`) and "it asks for none" when scaled to 0, a 404 "No swarm service <id>.", a 403 the roles, a 503 the
swarm not answering, with Retry. Staleness: `DEPLOYMENT_EVENTS` of the application the service's
`qits.platform.deployments.app-name` label names (`concernsSwarmService`, `core/system/swarm-service.ts`;
every deployment while it has none or nothing is shown), debounced 1 s; Refresh reads again. The
pact reads it in "a single-node swarm" (`dev-qits-artifacts`, two mounts, two tasks, one Failed),
"a swarm service with no tasks" (`dev-qits-idle`, `0/0`) and "no such swarm service" (404, status
only), the last two (and their screenshots) skipping themselves until the
`@qits/system-golden-masters` pin records them, in its own part of the system pact
(`swarm-service.operations.pact.spec.ts`, `assertPactPart`).

`system/swarm/nodes` (`SwarmNodesPage`, qits-2346, replacing qits-system-frontend's `swarm/nodes`,
an entry point too) is the same swarm's nodes: `SWARM_NODE_LIST` (`listSwarmNodes`, `docker node
ls` on the manager), one table in the server's order: hostname (linking the node's page by its
id, `open-swarm-node`, qits-2347) with a neutral "this node" chip on the one qits-system runs on (`self`), docker's
12-character id (`shortSwarmId`, the whole id in `title`), role, status and availability (docker's
own words, each on a chip), manager status and engine version ("—" when empty: a worker has no
manager status). No Address column and no `address` in `LIST_SWARM_NODES`: the list door always
answers it `null`. The chips' tones are `core/system/swarm-node-tones.ts`, case-insensitive:
status Ready ok, Down failed, Unknown / Disconnected waiting, else neutral; availability Active ok,
Pause waiting, Drain and else neutral. An empty listing is one sentence ("The swarm manager lists
no nodes."), a 503 and a 403 as the services page. Staleness: no `refreshOn`. No event names a
node change (a join, a leave, a drain, a node going Down), so the page is not followed at all:
Refresh reads again; nothing polls. The pact reads it (`show-swarm-nodes`) in "a single-node swarm"
(one node, `fake-host`, the manager and Leader, `self`) and "a swarm listing no nodes" (`[]`;
the interaction and the `empty` screenshot skip themselves until the pin records it).

`system/swarm/nodes/<id>` (`SwarmNodeLayout`, qits-2347, replacing qits-system-frontend's
`swarm/nodes/:id`, an entry point too) is one node, `<id>` its id; the sidebar keeps System ›
Nodes current on it. Two reads in parallel, by the address's id, nothing per row: `SWARM_NODE`
(`getSwarmNode`, `docker node inspect`) and `SWARM_NODE_TASKS` (`listSwarmNodeTasks`, `docker node
ps`), both in `swarm.operations.ts`. The title is the hostname, "← Nodes" leads back
(`leave-swarm-node`); the full id in monospace with "this node" (neutral) when `self`; status and
availability on chips toned by `swarm-node-tones.ts` (the detail door answers the list's words,
`Ready`, `Active`, since qits-2347) and the manager status ("—" for a worker); facts: role, engine,
OS, architecture, CPUs (`8`, never `8.0`), memory (`formatBytes`), address ("—" when none) and
joined (`createdAt`, `formatInstant`; no `updatedAt`); the labels as `key=value` sorted by key,
none "No labels."; the tasks in the served order (newest first per slot, shut-down ones kept as
history, as the caption "N tasks …" says): name, slot ("—"), state as docker phrases it, desired
state, the error (red only when non-empty) and the image. No task is "Swarm runs no task on this
node.", a 404 "No swarm node <id>." (and nothing else), a 403 the roles, a 503 the swarm not
answering, with Retry; the tasks read fails on its own (its failure and Retry in the Tasks
section), the node's facts staying. Staleness: no `refreshOn`. No event names a node change or a
task moving, so neither is followed: Refresh reads both again; nothing polls. The pact reads both
(`show-swarm-node`) in "a single-node swarm" (`fake-host`, two labels, `self`, two tasks, the
second Failed and shut down), "a swarm node running no tasks" (its tasks `[]`) and "no such swarm
node" (`getSwarmNode` a 404, status only); its interactions and screenshots skip themselves until
the `@qits/system-golden-masters` pin records the node's tasks. The page is a layout (qits-2354):
its four resource tabs (`NODE_TABS`, `core/system/node-tabs.ts`: containers, images, volumes,
networks, local to the node qits-system runs on, qits-2352…qits-2355) are each an entry there, a
child route and a `switch-swarm-node-tab` exit, and read the node it read through `OPEN_SWARM_NODE`
(`core/system/open-swarm-node.ts`, its `self` deciding whether they read at all). The tab row and
the open tab sit below the labels, and the Tasks section shows on the bare node URL only.

`system/swarm/nodes/<id>/containers` (`SwarmNodeContainersPage`, qits-2352, replacing
qits-system-frontend's `NodeContainersTab` at `swarm/nodes/:id/containers`, an entry point too) is
the node's first tab, Containers. Two doors, `core/system/node-containers.operations.ts` (consumes
in `node-containers.consumes.ts`): `NODE_CONTAINER_LIST` (`listNodeContainers`, always `all=true`,
`docker ps -a` on the local daemon, newest first; its `errorConsumes` read a 409's `code` and
`message`) and, per Logs press, `NODE_CONTAINER_LOGS` (`getContainerLogs?tail=200`, by the
container's id). The remote-node rule: qits-system reaches only the daemon it runs on, so the tab
reads nothing while the open node (`OPEN_SWARM_NODE`) is not `self`, and says "Only the node
qits-system runs on can be read; this is another node."; a 409 `NODE_REMOTE` says the same (with
the service's `message`), never a load failure. The state filter ("Show", `aria-pressed`) is
Running (the default), Stopped and All, each counted from the one read and filtered client-side;
the caption follows it (`core/system/node-container-rows.ts`). The table in the server's order:
name with docker's 12-character short id (the full id in `title`), image, state on a chip (running
ok, restarting/paused waiting, dead failed, else neutral), health only while running (docker keeps
a dead container's last probe, which painted 89 of 90 exited containers "unhealthy"; `—`
otherwise and for `none`), docker's status sentence, created (`formatRelativeTime` of
`dockerInstant`, `core/system/docker-date.ts`, which reads docker's Go date `2026-11-20 21:56:36
+0000 UTC` by its numeric offset, never by `new Date()`'s leniency; the absolute instant in
`title`, `—` when it does not parse), ports and Logs. Logs opens one panel under the table ("<name>,
last 200 lines", `show-swarm-node-container-logs`), closed by Close or a second press; truncated,
empty, a 404 (the container is gone) and other failures (with Retry) each say so, and Refresh
leaves it open. `[]` under a filter is that filter's sentence, a 403 names the admin role, a 503 or
anything else says the node's containers cannot be read right now, with Retry. Staleness: no
`refreshOn`. No event names a container start, stop or death (qits-system publishes target events
only), so the tab's Refresh reads again; nothing polls. Every running row has `bash` and `sh`
(qits-2356, `aria-label` "Open bash in <name>"; a stopped row has neither): a press posts
`OPEN_SYSTEM_TERMINAL` (`{kind: 'EXEC', container: <id>, shell}`) and goes to the terminal's page
with `?node=` (`open-system-terminal`); only the pressed button is busy, one open runs at a time,
and a refusal is an alert above the table, "Could not open <shell> in <name>: <the service's
`message`>" (409 not running or the terminal limit, 404 gone). The pact (`node-containers.operations.pact.spec.ts`, its
own part of the system pact) reads the list (`show-swarm-node-containers`) in "a single-node
swarm" (one running and healthy row, one exited and unhealthy), "a node running no containers"
(`[]`) and "a swarm node this service cannot reach" (409 `NODE_REMOTE` at `no-such-node`), and the
logs (`show-swarm-node-container-logs`) in "a single-node swarm"; each skips itself until the
`@qits/system-golden-masters` pin records the list at `?all=true`. A node that is not `self` is in
no recording, so the plain spec derives it.

`system/terminals/<id>` (`SystemTerminalPage`, qits-2356, replacing qits-system-frontend's
`terminals/:id`, an entry point too) is one of qits-system's terminals: a shell in a container of
the node qits-system runs on. Three doors, `core/system/terminals.operations.ts` (consumes in
`terminals.consumes.ts`): `SYSTEM_TERMINAL` (`getTerminal`; not `attachedClients`, stale on read,
nor `socketPath`; its `errorConsumes` the `message`), `OPEN_SYSTEM_TERMINAL` (`openTerminal`, the
Containers tab's) and `CLOSE_SYSTEM_TERMINAL` (`closeTerminal`). The page reads the terminal once,
in the browser only, and only after a 200 attaches the screen (`ui-terminal-screen`, labelled with
the title) to its socket, `wss://system.<domain>/system/api/terminals/<id>`
(`systemTerminalSocketUrl`, `core/system/terminal-socket-url.ts`), through `WEB_SOCKET` and the
workspaces' `TerminalSocket` (same frames and reconnects as the agent's terminal; a close with 1000
is final, "This terminal is no longer running."). Leaving detaches; it never ends the terminal. The
title is `<shell> in <container name>` (`glances` for the overview's, `Terminal` while loading or
failed), the lede in mono the 12-character container id, `opened by <createdBy>` and the relative
`createdAt`. The back link (`leave-system-terminal`) is "Back to the containers" of `?node=`'s tab,
else "Back to the nodes"; the sidebar keeps System › Nodes current on the page (the child's
`alsoOn`). Terminate (`terminate-system-terminal`, one press) goes where the back link goes on a 204
or a 404, and says "The terminal could not be ended right now." on anything else; it is disabled
while it runs and once the socket says the terminal ended. A terminal lives in qits-system's memory
only and ends 60 s after its last viewer detaches (`qits.system.terminals.linger`) and on every
restart, so a bookmark almost always lands on a gone one: the 404 is the page's empty state, a
note ("This terminal is no longer running. A terminal ends a minute after its last viewer leaves,
and when qits-system restarts."), with no socket and no Terminate; a 403 says opening a terminal
needs an admin role; a 503 or anything else cannot read it right now, with Retry. Staleness: no
`refreshOn` (no event names a terminal): the row is read once, the socket is the live part. The
page depends on qits-system's socket admitting this app's origin: `TerminalOriginUpgradeCheck`
permits a handshake whose `https` `Origin` is `qits.<domain>` or a name under it (qits-2356), beside
the same-host rule, and refuses every other site (the CSWSH guard of a root shell). The pact
(`terminals.operations.pact.spec.ts`, its own part of the system pact) opens one in "no terminal"
(`open-system-terminal`, 201, the recorded request), reads it in "an open exec terminal"
(`show-system-terminal`) and ends it there (`terminate-system-terminal`, 204); `getTerminal` 404 in
"no terminal" and `openTerminal` 409 in "a stopped container" are read there too.

`system/swarm/nodes/<id>/images` (`SwarmNodeImagesPage`, qits-2353, replacing qits-system-frontend's
`swarm/nodes/:id/images` tab, an entry point too) is the node page's Images tab. One read,
`NODE_IMAGE_LIST` (`listNodeImages`, `core/system/node-images.operations.ts`, its consumes in
`node-images.consumes.ts`: `docker image ls` on the daemon qits-system runs on), by the layout's
node id, made only once the layout has read the node and found it `self`: the door reads the local
daemon alone and answers any other node 409 `NODE_REMOTE`. So a node that is not `self` is not read
and shows "Only the node qits-system runs on can be read; this is another node." (the wording the
node's other tabs share), and a 409 shows the same note with the door's message, never a failure
and with no Retry. The table is docker's order (newest first): repository and tag (a dangling
image's `<none>` a neutral "dangling" chip, its tag "—"), docker's short id (`imageShortId`,
`core/system/node-images.ts`: the 12 hex digits after `sha256:`, the whole id in `title`), created,
size (`formatBytes`) and in use (`inUse`: docker's string count, `N/A` "—", 0 a neutral "unused"
chip); the caption is "N images, <total>" (`totalBytes`, Σ `sizeBytes`). Created is docker's Go
date (`2026-08-18 04:46:43 +0200 CEST`, never ISO), read by its numeric offset with `dockerInstant`
(`core/system/docker-date.ts`) and drawn with `formatInstant`, "—" when it is no date; `new Date()`
reads it only by luck (never with a zone like `CEST`). No digest (`<none>` on every row: the door
does not ask for `--digests`), no `size` text and no "created since" (docker's phrase frozen at the
read). None is "This node holds no images.", a 403 the roles, a 503 (the daemon not answering) and
anything else "The node's images cannot be read right now." with Retry. Staleness: `refreshOn`
`DEPLOYMENT_EVENTS`, debounced 1 s (an image arrives when something deploys); nothing announces an
image leaving (runner housekeeping's dangling and lease image passes, a prune by hand), so "Refresh
images" reads again; nothing polls. The pact reads it (`show-swarm-node-images`,
`node-images.operations.pact.spec.ts`, its own part of the system pact) in "a single-node swarm"
(one image, `qits-ci:3e501b6`, three containers), "a swarm node holding no images" (`[]`) and "a
swarm node this service cannot reach" (the 409, binding `code` and `message`); the last two, and
their `empty` and `remote` screenshots, skip themselves until the `@qits/system-golden-masters` pin
records them.

`system/swarm/nodes/<id>/volumes` (`SwarmNodeVolumesPage`, qits-2355, replacing
qits-system-frontend's node volumes tab, an entry point too) is the node's Volumes tab. One read,
`NODE_VOLUME_LIST` (`listNodeVolumes`, `core/system/node-volumes.operations.ts`, `docker volume ls`
on the node qits-system runs on), by the layout's `:id`, in the browser only; its consumes leave out
`createdAt` (always null: no Created column) and `scope`. Volumes are local to that node: while the
open node is not `self`, the tab reads nothing and says "Only the node qits-system runs on can be
read; this is another node."; a 409 `NODE_REMOTE` (its `errorConsumes`, `code` and `message`) says
the same in the service's words, never as a failure. A volume is anonymous when its labels carry
`com.docker.volume.anonymous` (`isAnonymousVolume`, `core/system/node-volumes.ts`); anonymous ones
are hidden until "Show anonymous volumes" (`toggle-anonymous-volumes`, a stay), kept in the address
as `?anonymous=1` (merged, replacing the entry), and the caption counts the shown rows ("N volumes",
" · M anonymous hidden" while some are). Rows in the server's order: the name (mono; an anonymous
one's first 12 characters, the whole in `title`, with an "anonymous" chip), an "unused" chip
(`waiting`) when `unused`, the driver, the labels as `key=value` chips sorted by key without the
anonymous marker ("—" when none), the mountpoint. `unused` is qits-system's: no container on the
node references the volume right now, which is not "safe to delete" (nothing says it is no longer
wanted). `[]` is "This node holds no volumes.", only anonymous ones hidden "This node
holds only anonymous volumes." (the checkbox stays), a 403 the roles, a 503 or anything else "The
node's volumes cannot be read right now." with Retry. Staleness: no `refreshOn`; no event names a
volume change (a lease's work volume created or purged, a deploy's named volume), so the tab's own
Refresh reads again; nothing polls. The pact (`node-volumes.operations.pact.spec.ts`,
`show-swarm-node-volumes`, its own part of the system pact) reads it in "a single-node swarm" (three
volumes, the runner's work volume and the anonymous one unused), "a node holding no volumes" (`[]`)
and "a swarm node this service cannot reach" (409 `NODE_REMOTE`), each recorded with the node
addressed as `local`; its rows, the page's plain cases and its screenshots skip themselves until the
`@qits/system-golden-masters` pin records qits-2355's states (an older pin records "a single-node
swarm"'s volumes with one row and no `unused`).

`system/swarm/nodes/<id>/networks` (`SwarmNodeNetworksPage`, qits-2354, replacing
qits-system-frontend's `swarm/nodes/:id/networks`, `NodeNetworksTab`, an entry point too) is the
node's Networks tab: `NODE_NETWORK_LIST` (`listNodeNetworks`, `docker network ls`,
`core/system/node-networks.operations.ts`, its consumes in `node-networks.consumes.ts`, not
`ipv6`), by the layout's node id. Docker's networks are local to a daemon and qits-system reaches
only its own: the tab reads nothing until the layout has read the node, and only while it is
`self`; another node is one sentence ("Only the node qits-system runs on can be read; this is
another node."), and so is the door's own 409 (`NODE_REMOTE`, its `message` beside it, the
operation's `errorConsumes`), never a load failure. One table in the server's order: name (a
neutral "internal" chip when `internal`), docker's id in monospace, driver, scope, the labels as
`key=value` chips sorted by key (`nodeLabelPairs`, "—" for none) and created (`dockerInstant` then
`formatInstant`, "—" when unparseable); "N networks". `[]` is one sentence (a running daemon always
has bridge, host and none), a 403 the roles, a 503 or any other failure "The node's networks cannot
be read right now." with Retry. Staleness: no `refreshOn`. No event names a network change (an
overlay a deploy creates, a runner's lease bridge created or removed), so the tab has its own
Refresh (the layout's reads the node and its tasks only); nothing polls. The pact reads it
(`show-swarm-node-networks`, `node-networks.operations.pact.spec.ts`, `assertPactPart`) in "a
single-node swarm", "a node listing no networks" (`[]`) and "a swarm node this service cannot reach"
(409 `NODE_REMOTE`, binding `code` and `message`); the last two, and their screenshots (`empty`,
`remote`), skip themselves until the `@qits/system-golden-masters` pin records them.

`system/swarm/configs` (`SwarmConfigsPage`, qits-2348, replacing qits-system-frontend's
`swarm/configs`, an entry point too) is the same swarm's configs: `SWARM_CONFIG_LIST`
(`listSwarmConfigs`, `docker config ls` on the manager), one table in the server's order: name
(linking the config's page by its id, `open-swarm-config`, qits-2349), docker's 12-character id (`shortSwarmId`, the
whole id in `title`), the labels (each `key=value` on a neutral chip, sorted by key, "—" when `{}`;
they say who owns a config, where the old page showed only their count), created and updated.
Created and Updated are the door's text verbatim, through no date parser or formatter: real
docker's `config ls` writes a humanized age (`2 months ago`), not an instant (only the fake docker
ever printed a timestamp); the exact instants are the config's own page's (`config inspect`). An
empty swarm is one sentence ("This swarm holds no configs.", what the estate shows today: nothing
in it creates a config), a 503 and a 403 as the services page. Staleness: no `refreshOn`. No event
names a config change, and no deployment creates or removes one, so the page is not followed at
all: Refresh reads again; nothing polls. The pact reads it (`show-swarm-configs`) in "a single-node
swarm" (one config, `qits-edge-vhosts`, labelled `qits.platform.deployments.target=platform`) and
"a swarm holding no configs" (`[]`; the interaction and the `empty` screenshot skip themselves
until the pin records it).

`system/swarm/configs/<id>` (`SwarmConfigPage`, qits-2349, replacing qits-system-frontend's
`swarm/configs/:id`, an entry point too) is one config, `<id>` its id (docker inspects by name too);
the sidebar keeps System › Configs current on it (the section's prefix match). One read by the
address's id: `SWARM_CONFIG` (`getSwarmConfig`, `docker config inspect` on the manager, in
`swarm.operations.ts`). The title is the config's name (its id while the read is open), "← Configs"
leads back (`leave-swarm-config`); facts: the full id in monospace, Created and Updated as inspect's
exact instants (`formatInstant`, the served instant in `title`; unlike the list's humanized text),
the labels as `key=value` neutral chips sorted by key ("—" when `{}`). The data is shown verbatim
in a monospace `<pre>` that wraps: never truncated, parsed, pretty-printed or highlighted (a
config is configuration by design). The door answers `data: ""` both for an empty config and,
with `binary: true`, for bytes that are not UTF-8, which the old page read as empty: here a binary
config says "This config holds binary data, which is not shown." and only `data: ""` without
`binary` says "This config is empty.". A 404 is "No swarm config <id>." (and nothing else; the
only answer the estate gives today, since it holds no configs), a 403 the roles, a 503 the swarm
not answering, with Retry. Staleness: no `refreshOn`. No event names a config change, so Refresh
reads again; nothing polls. The pact reads it (`show-swarm-config`) in "a single-node swarm"
(`qits-edge-vhosts`, one label, one line of text, `binary: false`), "a swarm config holding no
data" (`qits-empty-config`, `data: ""`, no labels), "a swarm config holding binary data"
(`qits-binary-config`, `data: ""`, `binary: true`) and "no such swarm config" (a 404, status
only); the screenshots (`config`, `empty`, `binary`, `not-found`) open each state's `configId`.

`system/swarm/secrets` (`SwarmSecretsPage`, qits-2350, replacing qits-system-frontend's
`swarm/secrets`, an entry point too) is the same swarm's secrets, never a value (a lede says so:
the swarm returns a value to no one). `SWARM_SECRET_LIST` (`listSwarmSecrets`, `docker secret ls`
on the manager; `LIST_SWARM_SECRETS` leaves out `driver`, always empty here), one table in the
server's order: name, docker's 12-character id (`shortSwarmId`, the whole id in `title`), Used by
(each service whose spec references the secret, a neutral chip; `Unused`, a waiting chip derived
from `usedBy`, when none: qits-system reads the usage from the services' specs, never from the
secret, which it never inspects), labels (`key=value` neutral chips, "—" for none), Created and
Updated. Those two are docker's `secret ls` text ("2 months ago"), not timestamps: shown as given,
never parsed (absolute dates would need `secret inspect`, which qits-system refuses by design). The
caption is "N secrets", plus ", M unused" while any is. An empty swarm is one sentence ("This swarm
holds no secrets."), a 503 and a 403 as the services page. Staleness: `DEPLOYMENT_EVENTS` → the
whole list, debounced 1 s (a deployment changes which services use a secret); a secret created or
removed by hand (or by bootstrap) sends no event, so Refresh reads again; nothing polls. The pact
reads it (`show-swarm-secrets`) in "a single-node swarm" (`qits-dns-hetzner-token-…`, labelled and
unused, and `qits-platform-idp-signing-key`, used by `dev-qits-artifacts`) and "a swarm holding no
secrets" (`[]`).

`system/targets` (`SystemTargetsPage`, qits-2351, replacing qits-system-frontend's `targets`, an
entry point too) is qits-system's execution targets. One read, `TARGET_ROWS` (`listTargets` with
its own consumes, `LIST_TARGET_ROWS`; never `credentialVolume` or `engineId`), one card per target
in the server's order (`li[app-target-card]`, `patterns/system/target-card/`, the row as its
input): name, description and hostname; Connected / Disconnected, since when or last seen
(`formatRelativeTime`), the runner's version; a Quarantined chip with its reason and time and
Greenlight, only while quarantined; slots used of the total, and per type used, reserved and
maximum (`—`: no ceiling; `core/system/target-rows.ts`), then the release row (qits-3532,
`core/system/release-memory.ts`): the release memory the target offers to RELEASE leases, as memory
(`4000 / 8000 MB leased · 4000 MB free`, then `· 2 leases wait for release memory` from the page's
one `RELEASE_CAPACITY` read, `getTargetCapacity?slotType=RELEASE`, since a queued lease has no target
until granted), or a quiet `none`; each harness's sign-in (PRESENT / ABSENT
/ UNKNOWN, when checked), Check sign-in, the harness's sign-in flow (`app-target-sign-in`,
`patterns/system/target-sign-in/`) and its manual `loginCommand` / `kimiLoginCommand` / `agyLoginCommand` behind a
disclosure with Copy (`app-copy-text`, `patterns/workspaces/copy-text/`); the last health check and
Run health check, Details reading `TARGET_HEALTH` (`getTargetHealth`, its body typed `unknown`,
read by `target-health.ts`; a 204 is "No health check has settled yet.") on opening; the node's
memory, only while reported; whether it keeps a git mirror on its node (`gitMirror`, qits-3019:
`Git mirror: on` / `off`, `gitMirrorLine`) and Reset cache… (qits-3248, offered whether it is on or
off: asked first, saying the next clone starts from scratch, then `TARGET_MIRROR_RESET` with
`{"mirror":"git"}`); whether that mirror caches artifacts (`artifactsMirror`, qits-3004:
`Artifacts mirror: on` / `off`, `artifactsMirrorLine`) and Reset artifacts cache… beside Reset
cache… (offered whether it is on or off: asked first, saying the node's artifacts cache is deleted
and the next builds there fetch everything again, then `TARGET_MIRROR_RESET` with
`{"mirror":"artifacts"}`); whether that mirror caches container images (`imageMirror`, qits-3005:
`Image mirror: on` / `off`, `imageMirrorLine`) and Reset image cache… beside the other two (offered
whether it is on or off: asked first, saying the next build on this target pulls its base images
from the platform again, then `TARGET_MIRROR_RESET` with `{"mirror":"images"}`); Leases reading
`TARGET_LEASES` (`listLeases?targetId=`, `core/system/leases.operations.ts`) on opening ("This
target holds no leases." when none; its RELEASE leases in a table of their own, Release leases:
work key, step `ownerRef`, the MB held, state as a chip, a QUEUED one "Queued · waits for release
memory", and age from the grant or, queued, the request; the lease with `role` `PREPARER` is in no
table but a block above them, `app-target-preparer`, qits-4253: qits-release's
`RELEASE_PREPARERS`, `getReleasePreparers`, cut to the target by its name, read when Leases open and again
every 5 s while it is on a visible page (`PREPARERS_EVERY_MS`, qits-5566); state, memory, the steps that run or
wait there and the last that ended, in the words of `core/release/preparers.ts`; one that holds
memory without a step is never called idle, as an image push runs there unlisted; a 503 says so and
leaves the leases; a preparer whose target is gone has no card and is shown nowhere; on a phone
each leases table scrolls sideways in its own box, qits-4374); Edit (description, reservations, slots
ceiling, node memory reserve, release memory in whole MB, `{"releaseMemory": n}`, emptied, 0 or
**Offer none** `null`, the Git mirror checkbox, `{"gitMirror": true|false}`, the Artifacts mirror checkbox,
`{"artifactsMirror": true|false}`, and the Image mirror checkbox, `{"imageMirror": true|false}`,
in the same PATCH; Save sends only what changed, `targetPatch`), Rotate registration
token (an optional slots total 0..1024, then the new one-time install line), and Delete, asked on
the first press and sent on the second, never queued (`online-only`), a `TARGET_BUSY` refusal
opening its leases. Maintenance (qits-3705, `app-target-maintenance`,
`patterns/system/target-maintenance/`, `core/system/target-maintenance.ts`): an In maintenance chip
in the card's header while a window holds the target (`[].maintenance`, read whole), the headline
(`In maintenance until 18:00Z (kernel upgrade)`, or `until cleared`), the window's kind, who started
it and when, and whether leases drain or were ended; an ad hoc window still to start
(`[].maintenanceWindow`, read whole) said as such; Start maintenance… (no ad hoc window held: Until,
optional, in the browser's time; Reason; End running leases, unticked DRAIN) sending
`TARGET_MAINTENANCE_SET` (`setTargetMaintenance`), End maintenance (an ad hoc window held)
`TARGET_MAINTENANCE_CLEAR` (`clearTargetMaintenance`), and Schedules, read on opening
(`TARGET_MAINTENANCE_SCHEDULES`, `listTargetMaintenanceSchedules`: days, start–end and zone, next
start, reason, who added it), each with Remove (`removeTargetMaintenanceSchedule`), and Add schedule…
(days, none for every day; start and end HH:mm; zone, the browser's to begin with; reason;
`addTargetMaintenanceSchedule`). Nothing is hidden by role; a 403 says it needs an admin role. Below
the cards, Declare a target (`patterns/system/declare-target/`: name,
description, reservations, an optional slots total; on 201 the one-time install line once, with
Copy, and the note that the token works once, for 24 hours, and is lost when the page is left, that rotating
gives a new one, and that the node has to reach the private network first, as a node whose use of the shared
network is on when it is outside, qits-5481), and View install script (`TARGET_INSTALL_SCRIPT`, read on opening into a
`<pre>`). The sign-in flow: Sign in to <harness> starts one (STARTING); AWAITING_BROWSER shows the
link and the device code, AWAITING_CODE the link and a code field whose Submit posts once per
state; Cancel until it settles; a terminal state is one sentence (`core/system/sign-in.ts`); a
`SIGN_IN_RUNNING` refusal follows the sign-in its message names; SUCCEEDED reads the list once.
Every write is an outcome of its own (`declare-target`, `edit-target`, `rotate-target-token`,
`greenlight-target`, `ask-delete-target`, `delete-target`, `request-target-health-check`,
`request-target-login-check`, `start-target-sign-in`, `submit-target-sign-in-code`,
`cancel-target-sign-in`), and a refusal stays on the card in the page's words
(`core/system/target-refusals.ts`: `TARGET_NAME_TAKEN`, `RESERVATIONS_EXCEED_TOTAL`,
`MAXIMUM_BELOW_RESERVATION`, `RELEASE_MEMORY_EXCEEDS_MEMORY` and a release memory it cannot read,
said verbatim under the release memory, `TARGET_BUSY`, `TARGET_UNAVAILABLE`, `SIGN_IN_RUNNING`,
`SIGN_IN_NOT_AWAITING_CODE`, `SIGN_IN_NOT_FOUND`, a 403's admin role, a 503's commissioning).
`[]` is "No targets are declared yet." with the form still shown; a 403 names the read roles; any
other failure says the targets could not be read, with Retry. Staleness: the list's `refreshOn`,
`TARGET_EVENTS`, `TargetDeleted`, `TargetOomKilled`, `TargetMaintenanceStarted` and
`TargetMaintenanceEnded` → the whole list, debounced 1 s; what the
leases move is told by no event (qits-5566), so the list, the queued release count and an open Leases
are read again every 5 s while the tab is shown (`pollRead`, `TARGETS_POLL_MS`). A
created, patched (release memory included) or greenlit target, a rotated token and a health check's result publish no event:
the page reads the list again after each of its own writes, and Refresh covers a change made
elsewhere (the CLI, another person). A sign-in that has not settled is read again every 2 s
(`pollWhile`, above), never otherwise. The pact (`targets.operations.pact.spec.ts`, beside the
nodes menu's rows; `leases.operations.pact.spec.ts` for the leases) reads the list in "a
connected target with leases", "a declared target", "a quarantined target" and, empty, "no target";
declaring and the install script (status and media type: the recording holds the script as a JSON
string, so no screenshot shows it) in "no target"; patch, delete (204) and health in "a declared
target", the git mirror switched on in "a target without a node mirror" and off in "a target
keeping a node mirror" (no recording lists a target keeping one, so the browser spec shows only the
switch turned on), the git mirror cache reset (202) in both of those, the artifacts mirror switched
on in "a target without an artifacts mirror" and off in "a target keeping an artifacts mirror" and
its cache reset (202, `reset-target-artifacts`) in both, `[].artifactsMirror` bound only where the
list's recording holds it (those interactions skip themselves until the `@qits/system-golden-masters`
pin records qits-3004's states), with the two checks' 409 TARGET_UNAVAILABLE as refusal rows, and their 202s in "a connected
target"; `[].releaseMemory` bound in every list, null in every pinned recording, and the queued
release count (`show-release-queue`) in "a running release lease" with its bearer; no pinned state
lists a target offering release memory, patches it, or lists a RELEASE lease by `targetId`, so
those are the plain spec's (`target-card.spec.ts`); greenlight in "a quarantined target"; a rotation in "a registered runner"; a sign-in
started in "a connected target", and followed, given its code and cancelled in "a connected target
with a claude sign-in awaiting its code"; a target's leases, `listLeases` with `targetId` as a
query, in "a connected target with leases" (recorded as the index's `query` from
`@qits/system-golden-masters` 2026.1121.45745 on; the earlier recording wrote it into `path`, which
no request matches, so the row waits for one with no `?` in it). Maintenance
(`target-maintenance.operations.pact.spec.ts`): a target in maintenance listed in "a target with a
maintenance schedule" (`[].maintenance` and `[].maintenanceWindow` bound in every list), Start
maintenance in "a connected target", End maintenance, Add schedule and an empty Schedules list in "a
target in maintenance", the Schedules and Remove (204) in "a target with a maintenance schedule". The
recordings are qits-system-goservice's (`@qits/system-goservice-golden-masters`, which replaced the
retired Java service's `@qits/system-golden-masters` with the same states and more); the pact keeps
the provider name `qits-system-service`, as the CLI's does, until both move. The provider states are
named once, in `src/testing/system-states.ts`.
`system/signing-keys` (`SystemSigningKeysPage`, qits-4182) is the platform's Android signing key,
which qits-release keeps sealed and signs every release APK with (qits-4180). One read, `SIGNING_KEY`
(`getSigningKey`, `core/release/signing-key.operations.ts`, its consumes in
`signing-key.consumes.ts`: `certificateSha256`, `source`, `createdAt`, `createdBy`, never the key):
the fingerprint, Generated / Imported, created at (`formatInstant`) and by. A 404 is "No signing key
yet."; a 403 names the read roles; anything else could not be read, with Retry. **Generate…** is
offered only while the read said 404: a native `<dialog>` (`showModal()`, else its `open` attribute)
says the key is made once and never replaced (`ask-generate-signing-key` asked / withdrawn: Cancel,
Escape, the backdrop), and its Generate sends `SIGNING_KEY_GENERATE` (`createSigningKey`,
`online-only`, `generate-signing-key` generated / refused), after which the key is read again
(`affects`). **Export…** (with a key) opens a dialog asking for the fingerprint's first 8 hex
characters (any case, colons or not, `confirmsFingerprint` in `core/release/signing-key.ts`) and
saying every export is recorded (`ask-export-signing-key` opened / closed); its Export sends the
whole stored fingerprint as `confirm` (`SIGNING_KEY_EXPORT`, `exportSigningKey`) and saves
`qits-android-signing.p12` (the keystore's bytes, `application/x-pkcs12`) and
`qits-android-signing.password` (the password and a newline, as the CLI writes it) as Blobs through
`saveFile` (`export-signing-key` saved / refused; a refusal stays in the dialog). A refusal is said
in the page's words (`signingKeyRefusal`): 503 `sealing-key-missing` (no `QITS_RELEASE_SEALING_KEY`),
409 `signing-key-exists` (the key read again), 400 `confirm-mismatch`, 403 (admins only: a
person's admin sign-in or an admin agent; qits-release refuses the desk and ordinary agents). Staleness: `refreshOn`
`SigningKeyCreated` (a key generated or imported by the CLI or the bootstrap) → the key; Refresh. The
pact (`signing-key.operations.pact.spec.ts`, its part of the qits-release-service file) reads the key
in "a generated android signing key" and "no signing key" (404, status only), generates in "no
signing key" (201) and is refused in "a generated android signing key" (409, `code` and `message`),
and exports in "a generated android signing key" (`@qits/release-golden-masters` 2026.1218.200555
on). No recording holds a 503: the plain and browser specs answer it with a status and the door's
documented body. The browser spec shoots both states (`key`, `none`) and every outcome.
The Mirror section (qits-2357) is qits-mirror's pull-through caches, which no project joins:
`mirror/upstreams` (`MirrorUpstreamsPage`, replacing qits-mirror-frontend's `upstreams`), at
`https://qits.<domain>/mirror/upstreams`; `mirror` redirects to the Caches page (qits-2479, below), and one cache root's page is
`mirror/repositories/<repository>` (below). It is an entry point (`qitsEntry`): the old page hands off to it
with a full-document load, and OCI upstreams below the sidebar's Mirror leads to it. It reads
through `qitsResource` over `core/mirror/upstreams.operations.ts`: `UPSTREAM_LIST`
(`listUpstreams`, `GET /mirror/api/upstreams`, `{ upstreams: [...] }` in namespace order), in the
browser only, one table in the server's order: host (mono, the name a docker client uses, the row's
identity), namespace (mono, the local segment of `mirror.<domain>/<namespace>/<image>`), cached
images (distinct image names, 0 is normal) and registered (`createdAt`, `formatInstant`, marked
derived), with "N mirrored registries" above it and a note below that only image registries are
listed here and the Caches page shows the upstream of every cache. On a phone the table scrolls
sideways in its own box, each host on one line (qits-5061). `upstreams: []` (an
operator deleted them) is one sentence; any failure (a 5xx when the database cannot be read: never
an empty fallback) says the upstreams cannot be read right now, with Retry. Staleness: no
`refreshOn`. qits-mirror sends no event when an upstream is registered or deleted or an image is
pulled through, so none of it is followed: Refresh reads again (a known gap). The pact
(`upstreams.operations.pact.spec.ts`) reads it in "the default caches" (the
three default registries) and "a mirror fronting no registries" (`upstreams: []`, recorded from
`@qits/mirror-golden-masters` 2026.1120.232746 on; the interaction and the `empty` screenshot skip
themselves on an older pin), in its own part of the mirror pact (`assertPactPart`).

`mirror/repositories/<repository>` (`MirrorRepositoryPage`, qits-2358, replacing
qits-mirror-frontend's `repositories/:repository`, an entry point too: the old route hands off to
it, and each name on the Caches list below links here, `open-mirror-repository`) is one pull-through cache root, at
`https://qits.<domain>/mirror/repositories/<name>`. It reads `REPOSITORY_PACKAGES`
(`core/mirror/repository-packages.operations.ts`, `listRepositoryPackages`,
`GET /mirror/api/repositories/{repository}/packages`: the root's row and every package with its
versions, not paged), in the browser only, and keeps the server's order. The header is the name
(mono), the type on a chip, "a cache of <upstream>" (a null upstream, an OCI namespace whose
upstream was deleted, says it serves what is cached and fetches nothing new) and
"N packages · M cached versions · <size>" (`images` for `oci-mirror`, `coordinates` for
`maven-proxy`; binary `formatBytes`). The eviction line is the type's window from the row's
`evictionWindow` (ISO-8601, `evictionWindowWords` in `core/mirror/eviction-window.ts`: `P30D` is
"30 days", anything but whole days shown as written): "Entries unused for 30 days are evicted by the
next sweep.", or "This cache is not swept: nothing is evicted." when it is null (eviction off).
Pins are a gap the page states rather than draws: an image pin from qits-maintenance reaches the
mirror only in the body of each sweep, so for `oci-mirror` it says one sentence (a pinned tag is
kept whatever its age; the pins are not shown here), and it claims no per-version verdict (only a
`qits:system` dry run knows one). A name search (`searched`) narrows the packages table (name, versions,
size, last used, `never` when null); a package's name is a button (`aria-pressed`,
`select-mirror-package`, reads nothing) that shows its versions below (version, or for OCI the
digest shortened to `sha256:` + 12 hex with the whole in `title`; tags as chips, `—` when none;
files for `maven-proxy` only, the count with the names in `title`; size; cached; last used), the
first shown package selected until another is pressed; on a phone both tables scroll sideways in
their own boxes, each name and version on one line (qits-5061). `packages: []` (nobody pulled through yet,
every root on a fresh deployment) is "Nothing is cached in <name> yet."; a 404 (an unknown name) is
"The mirror has no cache root called <name>." with no Retry; any other failure is a load failure
with Retry. Staleness: no `refreshOn`; qits-mirror sends no event when a client pulls through, an
entry is evicted or a sweep runs, so Refresh reads again (a known gap). Its pact
(`repository-packages.operations.pact.spec.ts`, `show-mirror-repository`, its own part of the
mirror pact) reads it in "a mirror holding a pinned and an unpinned tag" (`hub`, two tagged
digests), "a maven cache holding a cached artifact" (`central`, a jar and a pom), "an npm cache
holding a package" (`npmjs`, `left-pad`), "the default caches" (`hub`, `packages: []`) and "no cache
root of that name" (404, status only); all but the npm one, and their screenshots, skip themselves
until the `@qits/mirror-golden-masters` pin records them (qits-mirror's qits-2358 release).

Below the selected package's versions, `PackageReleases` (`patterns/mirror/package-releases/`,
qits-2488) answers "are we affected by this version" where the package comes in, replacing
the retired Maintenance › Dependencies. It reads qits-maintenance twice per package shown, in the browser
only: `MAINTENANCE_DEPENDENCIES` (`listDependencies?kind=EXTERNAL&name=`, the package's name, or for
an image a glob on its upstream name, `*node`) for the pins, and `MAINTENANCE_DEPENDENTS`
(`listDependencyDependents?ecosystem=&name=`) for the released artifacts of ours whose newest
release embeds it. `core/mirror/package-releases.ts` holds the naming: npm and maven name a package
as the mirror does; an image is held under its `FROM` spelling (`node`, `library/node` or
`hub/library/node`), so the pins are cut to those names and an image's dependents are asked by the
name its pin uses, after the pins answer. "Our releases that embed <name>" groups the artifacts by
the version they embed: the artifact's name links its page in the Artifacts section
(`open-mirror-package-release`, `image`/`npmPackage`/`mavenPackage`/`daemon`, the store
repositories `qits`, `npm`, `maven`, `daemons` as `release-links.ts` addresses them), its version,
its repository, direct or transitive. "Pinned by" lists each repository's pin (version, manifest,
`behind <latest>` when pending). None either way is one sentence; a 403 says the staff roles;
another failure is a load failure with Retry. Staleness: no event follows the inventory; the page's
Refresh reads both again. Its pact interactions (`show-mirror-package-releases`, in
`maintenance.operations.pact.spec.ts`) read "an external package our releases embed" (`left-pad`,
recorded from qits-maintenance's qits-2488 release on; it and the `releases` screenshot skip
themselves on an older pin), "released artifacts, some behind", "no released artifacts" and the
external glob states.

`mirror/repositories` (`MirrorRepositoriesPage`, qits-2471, replacing qits-mirror-frontend's root
route `''`, "Cached repositories"; an entry point, where the old route hands off) lists every cache
root the mirror holds, at `https://qits.<domain>/mirror/repositories`. It reads `REPOSITORY_LIST`
(`core/mirror/repositories.operations.ts`, `listRepositories`, `GET /mirror/api/repositories`,
`{ repositories: [...] }` by name), in the browser only, one table in the server's order: name
(mono, a link to the root's page, `open-mirror-repository`), type (a chip), upstream (mono;
`deleted` when an OCI namespace lost its upstream), "Evicts unused after" (`evictionWindowWords`;
`not swept` when the window is null) and registered (`createdAt`, `formatInstant`), with
"N cache roots" above it; on a phone the table scrolls sideways in its own box, each upstream on one
line (qits-5039). `repositories: []` (only a mirror being reset: a running one re-seeds its
npm and maven caches at boot) is one sentence; any failure is a load failure with Retry.
Staleness: no `refreshOn`; qits-mirror sends no event when a root or an upstream is registered or
deleted, so Refresh reads again (a known gap). Its pact (`repositories.operations.pact.spec.ts`,
`show-mirror-repositories`, its own part of the mirror pact) reads it in "the default caches" and
"a mirror holding no cache roots" (`repositories: []`; it and the `empty` screenshot skip
themselves until the `@qits/mirror-golden-masters` pin records it, qits-mirror's qits-2471
release).

The Orchestrator section (qits-2359) is qits-orchestrator's technical processes, which no project
joins: `orchestrator/processes/<kind>` (`OrchestratorProcessPage`, replacing
qits-orchestrator-frontend's `processes/:kind` and its `''`), at
`https://qits.<domain>/orchestrator/processes/gc` (also `scan` and `sbom-check`, qits-2490);
`orchestrator` and `orchestrator/processes` redirect to `processes/gc`. It is an entry
point (`qitsEntry`), where the old pages hand off, and the sidebar's Orchestrator names
`orchestrator`, with Garbage collection, Manifest scan and SBOM check below it while the section is
open (qits-2480, qits-2490). Nothing on the page is one process's: its name, its lede and whether it
has a dry run come from `listProcesses`, and the same page serves every kind. It reads through `qitsResource` over `core/orchestrator/processes.operations.ts`, in
the browser only: `PROCESS_LIST` (`listProcesses`: the title, the lede, whether the kind exists,
`dryRunnable`),
`PROCESS_RUNS` (`listProcessRuns`, the latest 20, newest first: status, Started linking `?run=`
(`open-orchestrator-run`), took, trigger with a "dry run" chip, the summary clamped to two lines)
and `PROCESS_RUN` (`getProcessRun` with `bodies=false`, always: the old page re-read the whole run,
2.8 MB for a running gc run, every 2 s). The shown run is `?run=` (else the newest), its steps a
board in columns by dependency depth (`core/orchestrator/step-columns.ts`, ported from the old
`board/layout.ts`, no wires); a card's press opens the step below (`?step=`,
`open-orchestrator-step`, replaced, a second press closes it), whose call is one more read,
`PROCESS_RUN_STEP` (`getProcessRunStep`: request body and response, the response collapsed behind
"Show <responseBytes>"). Dry run starts `{ dryRun: true }` at once (`start-orchestrator-dry-run`),
offered only once the process is read and `dryRunnable` (gc; scan's and sbom-check's door answers a
dry start 400, qits-2490); Run now asks first (`ask-orchestrator-run`, "This is the real run, not
a dry run", or for a process without one "It has no dry run: it does the real work at once") and
its second press sends `{ dryRun: false }`
(`start-orchestrator-run`), both through `qitsMutation`, `online-only`, never disabled while a run is
active: a 409 is said in the service's words and the newest run shown, a 403 says the role, anything
else that whether a run started is not known (`explainStart`, `core/orchestrator/process-runs.ts`).
Staleness (qits-2472): `ProcessRunChanged` (a run opened or closed) of the
process reads the runs again, so a run started elsewhere (gc's deploy trigger, another operator)
appears, and a page without `?run=` shows the newest and follows it; naming the shown run, it reads
that again, without bodies (`core/orchestrator/process-events.ts`, each resource's `refreshOn`). No
event tells of a step (qits-5566): while the shown run is RUNNING and the page visible, the run alone
is read again every 5 s (`pollWhile`), and the open step's call once the run has another status for it. A failed read again keeps the run on screen and says so. The pact
(`processes.operations.pact.spec.ts`, its own part of the orchestrator pact, the only one since qits-2477,
`assertPactPart`) reads the process in "the gc process", the runs, the run and `artifacts.plan`'s
step in "a finished gc dry run", the runs in "the gc process before its first run" (`[]`), the runs
and the run in "a running gc run", and Dry run's 202 in "no active gc run" and 409 in "a running gc
run"; no recording holds a real gc start, so gc's Run now request is the page's plain spec's. The
scan and sbom-check pages (qits-2490) read the process in "the scan process" / "the sbom-check
process", the runs, the run and one step (`internal.follow`, `check`) in "a finished scan run" /
"a finished sbom-check run", and Run now's real start (`start-orchestrator-run`, 202) in "no active
scan run" / "no active sbom-check run"; their 400 for a dry start is not bound, as the page never
sends one. The process list is open-ended (`openEndedProcessList`: at least one element of the
recorded shape, no upper bound), so a provider adding a process does not break it; the mock
therefore answers every element as the first recorded one (gc), and the spec reads which process is
the kind's from the recording. Every
interaction and screenshot skips itself until the `@qits/orchestrator-golden-masters` pin records
these states.

The Network access page (epic qits-1977): `network-access` (`NetworkAccessPage`), under the shell
with no project open. qits-2361 moved it to qits-network-access' own frontend; qits-3060 (epic
qits-3038) brought it back, because network access is commissioned from inside the platform, where
this app answers. The sidebar's Network access entry below the global sections (with no project
open only, phones included: it is no project's concern, qits-2485; `open-sidebar-network-access`,
qits-2262) is its exit, marked current on the page. The page reads through `qitsResource` and
writes through `qitsMutation` (qits-2146), over `core/network-access/peers.operations.ts`:
qits-network-access' peers (`getPeers`), nodes (`getNodes`, naming a machine's node) and
private edge (`getPrivateEdge`; its 404 is "No private edge has announced itself yet.").

Its Devices are one list over two networks (qits-5348, `devicesOf` in
`core/network-access/devices.ts`): the old VPN (qits-network-access, every peer but the platform's
machines, which have a table of their own) and the new network (nodes-control's `listDevices` with
`removed=true`, `DEVICE_LIST` in `core/nodes/nodes.operations.ts`). A phone that moves keeps its id, so
it is one device, shown as in the new network; its old entry may have ended with the move, which is no
removal. Each network's service decides what the visitor sees: nodes-control answers an admin
everybody's devices and a person their own, qits-network-access answers only those with a role. Owners
are named by `People` (`core/idp/people.ts`), never by subject. New devices
go to the new network only, never to the old VPN: while the entrance is off (`getDeviceEntrance` without
a `node`), or its node is not fit (`problem`), Add device says that no new device can connect and why, and
its form and Show a link are off; while the entrance cannot be read only the form is, and Show a link stays, since the idp still
connects devices on a platform without that network. While the entrance is on, the page marks who is "still
on the old VPN". Remove is confirmed, with one sentence on what happens, then calls `revokePeer` AND
`removeDevice`: a phone that lost only its new entry would go back to the old VPN, and a 404 is "not
there". Never offer or call qits-network-access' `/moved` for a removal: it keeps a lost phone signed
in. A machine has Revoke (`revokePeer`; a 403 reads "Your credential may not revoke peers."). A device
of the old VPN managed by hand has Download WireGuard config, which reads `getPeerConfig` as text and
saves it as
`qits.conf` through an `application/octet-stream` `data:` link, `<PRIVATE_KEY>` kept. "Connect
this machine" shows the copyable `qits network-access up` and the companion's PAC URL, and points a
phone or a laptop without the CLI at Add device (qits-2262), whose heading carries a note that
configs no longer set a keepalive (`data-keepalive-note`, qits-2398): while the
entrance is on, a name checked as typed against the service's DNS-label rule (`isDeviceName`), then the
browser makes an X25519 keypair (`WIREGUARD_KEYS`, `core/network-access/wireguard-keys.ts`:
WebCrypto, a 32-byte `raw` public key and the JWK's `d`; a browser without X25519 sends nothing),
`createDevice` (`DEVICE_CREATE`, through `qitsMutation`, the list read again) gets the name and the
public key only, and `getDeviceConnection` (`DEVICE_CONNECTION`) gets the new device's config, whose
`<PRIVATE_KEY>` the page fills in memory, with its `DNS` line or without. It is shown once: a QR code
drawn in the page (`ui-qr-code`, over `qrcode-generator`, nothing external), Download .conf, Copy
and the text; Done or leaving the page drops it. The private key is in no request, no storage, no
log and no data mark. A refused add shows the service's `message` (`addDeviceRefusal`; a 409 there
is not the private edge's). Before it, for the qits app and any device without a tunnel (qits-5480),
Show a link asks the idp for a token of the visitor's own (`mintDeviceToken`, `DEVICE_LINK` in
`core/idp/device-links.operations.ts`, one hour) and shows its link once, as a QR code and as text
(`show-device-link`): the public one while the public page is open, else the private one with a
warning. Whoever has the link connects one device, so it is in no `href`, no storage and no data
mark, and Done or leaving the page drops it. A new person gets such a
link from Invite a person on the idp's Users page. The old address `onboarding` leads to this page
(qits-5483: qits-onboarding is retired). Specs fix the keypair
(`src/testing/wireguard-keys.ts`), so the QR code is the same each run; `WIREGUARD_KEYS` is allowed
in a browser spec's providers for that. The recorded configs are JSON strings read as text: a
browser spec answers them with `goldenMasterString`. nodes-control's live stream and
`DEVICE_EVENTS` (`DeviceRemoved`, `PeerRevoked`, and `NodesChanged` without the stream) read the devices
and the entrance again.

The top bar's menus, and the sidebar's agents menu, are built on `ui/components/dropdown/`
(`ui-dropdown`): the trigger and the panel are projected, `opened` fires on each opening. The top
bar holds the same five at every width (qits-2792): the nodes, version bumps, notifications, the
open project's release requests and the desk icon (`open-project-desk`; the phone's burger entry
for it is gone). The Desk is the platform's (qits-5417): its icon shows on every page, with or
without a project open, and leads to `/desk`, the open issues of all projects (oldest first; the
service lists at most the 200 newest, and page and icon, `200+`, say when more are open) and the messages to
the one delivery desk, that of `qits` (`DELIVERY_DESK_PROJECT`). `/projects/<slug>/desk` redirects.

Above both, the section "The desk" (`app-desk-conversation`, `patterns/desk/desk-conversation/`, qits-5859;
words in `core/desk/desk-conversation.ts`) shows what the desk runs, its state and why it does not start, and changes it to a new desk, whose
conversation is always empty. The choice of the harness is sent as soon as it is made, so that "New desk now" never starts
another one than the page shows; it counts from the next new desk on, the daily one included. "New desk" waits until nothing is
interrupted; "New desk now" is there in every state and asks first. It is the way back from a dead desk, so nothing in the
section may depend on the desk answering. The first 403 takes the controls away, as on the Workers tab. The desk's live stream
(`followNamedAgent`) tells its state; what an open change waits for no stream tells, so that is polled while one is open
(`DESK_CHANGE_POLL_MS`). A qits-projects from before answers no `harnesses`: the choice and "New desk now" are hidden then, as it
would take `force` for a change that waits. The plain specs answer from `src/testing/desk-conversation.ts`, typed by the
contract; the screenshots and the pact use the recordings.

The nodes menu (`app-nodes-menu`, `patterns/system/nodes-menu/`, qits-3963) reads nodes-control alone
(qits-5959), so it works while qits-system is away: `NODE_RESOURCES` (interaction `show-nodes-usage`), one
call that has every node once, from the start, since its icon's ring shows the busiest machine's CPU closed.
Its panel has a row per machine with bars for CPU, memory, the fullest file system and the memory for
containers (`useBars`, `busiestCpu`, `core/nodes/node-use.ts`). Values that are out of date say since when
and do not count for the ring; a node that has sent none says so. Leases, slots and release memory are
qits-system's: only the Targets page shows them. It reads again every 15 s while the page is visible, one request at a
time (`pollWhile`, `NODE_RESOURCES_POLL_MS`: no event tells of measurements); a 403 ends that until the menu
is opened again, and a failed read again keeps the last figures and says so in the panel. `openRoute` answers
its read as a frame read (`nodes`), which on the Nodes pages answers the page's own read of the same too. The agents menu sits at the
sidebar's foot on every page (qits-5418), below it, while a project is open, in every layer, Settings (the gear's
`open-project-settings` exit); the theme is on the project's Setup page,
or, with no project open, in the sidebar below Network access.

The Events list (`app-events-list`, `patterns/events/events-list/`, qits-2906) is what both Events
pages mount: a project's (`scope` its id and slug) and the root's (`/events`, `EventsPage`, `scope`
null), reached from the root sidebar's Events (after Projects, with no project open only,
`open-sidebar-events`): events across projects belong to the root navigation only. Across projects
the first page is `listEvents?limit=20` (`eventsQuery(null, …)`, the read qits-events records as "a
few recent events", newest first by default; interaction `show-events`, bound without `nextCursor`,
which that recording lacks), with the same filters, and the rows link nothing and name no work item
(those pages are a project's, and an event does not say which project's slug it is under).

Beside each row's name, the list shows what tells the event apart from another of its name
(qits-2908): `eventDistinction` (`core/events/event-distinction.ts`) reads the payload fields its
one table, `EVENT_DISTINCTIONS`, names for the event's name (BuildStatusChanged `previousStatus →
status` and `phase`, `status` alone on a run's first; SoftwareRelease `packageName`, `packageType`,
`version`; a deployment's application and version; and so on for every name qits-events had
stored on 2026-12-01), and for any other name the first change or state field it carries
(`FALLBACK`). The notifications panel puts the same line first on a row's second line. Nothing else
maps names to fields. The payload is a JSON string, which no pact matcher reaches into, so the
qits-events pact spec binds those fields against every recorded event its interactions answer with
(each one of a name in the table yields its line), except "a few recent events", whose payloads
qits-events writes by hand.

A project's Events page (qits-2312, `projects/<slug>/events`, `ProjectEventsPage`) reads the
project's events through its own `qitsResource` over `PROJECT_EVENTS_LIST` (`listEvents` with
`attr=projectid=<slug>&order=desc&limit=50`, plus `name`, `since`, `q`, further `attr`s and `cursor`
only when a filter sets them; built by `projectEventsQuery` in `core/events/project-events.ts`),
"Load older" through its `fetch` by `nextCursor`, and the type filter's names through `EVENT_NAMES`
(`listEventNames`). Live frames come through `DomainEvents` and are put at the top when
`matchesProjectEvents` lets them through (the project by its slug in `payloadIds().projects`, which reads
`entities[].projectId` too; for one that names its project by a UUID alone the first page is read
again and holds it if it is this project's, qits-4958); none while "until" is set, held while paused. A row names what the
payload concerns (`eventSubjects`) and links a release request and a work item
(`open-project-event-subject`); an agent is named, not linked, as no recording names one. A row's
Open link leads to the event's own page (`open-project-event`); the inline JSON stays.

One event (qits-2338, `projects/<slug>/events/<id>`, `ProjectEventPage`, ported from
qits-events-frontend's event page) reads the event through its own `qitsResource` over
`PROJECT_EVENT` (`getEvent`) and shows it only when its payload names the project
(`belongsToProject`, `payloadIds().projects`; one that names it by a UUID alone, as events stored
before the slugs do, is shown); a 404 or another project's event is "No such
event in this project.". It shows the header (name, badge, `eventGist`'s repository · gist, the
`eventSubjects` with a release request linked), the facts (cause linked,
`open-related-project-event` `cause`), the payload (`renderPayload`: sorted keys, raw when not
JSON) and the chain: `walkChain` (`core/events/event-chain.ts`, the old `ChainWalker`) walks up by
`parentId` through `PROJECT_EVENT`'s `fetch` (a 404 cause is the chain's start) and down from the
start through `EVENT_CHILDREN` (`listEvents?parentId=`), capped at 32 hops up, 8 levels down and 200
events, and `app-event-chain` (`patterns/events/event-chain/`) draws it, each other event of the
project linking its page (`open-related-project-event` `chain`). The walk is an Angular `resource()`
of its own, so its failure (with Retry) leaves the event on screen. A work item the event names is
not linked here: no recording this page reads names one.

No event view shows a UUID (epic qits-2909, qits-2959): not the Events lists, the event page with
its payload, the chain or the notifications panel. A thing with a logical id is named by the
readable twin its publisher carries beside the UUID (`repoName`, `releaseRequestQualifiedId`,
`qualifiedId`, `workQualifiedId`, `environmentName`, `targetName`, `changedByName`, …), and a
release request is linked by its qualified id, which its page takes. A thing with no logical id (an
event, run, deployment, lease, session, command, agent, wait, comment, idea or peer) keeps a UUID
that is never shown, by the owner's answer to the epic's first question. Events stored before the
twins are not migrated, so the same rule hides their UUIDs rather than resolving them:
`withoutIds` (`core/events/event-ids.ts`) leaves every value that is wholly a UUID out of a rendered
payload (`renderPayload`, which counts them for the page's "N ids with no readable name left out.",
and `eventDetail`, which also drops the envelope's `id` and `parentId`), `eventGist`'s fallback
pairs and `eventDistinction` skip one, `eventSubjects` names no request without its qualified id
and no agent without its `agentName`, and the event page names its cause by the cause's name.
Text that merely contains a UUID (a `maintenance/automations/dependency-bump/<id>` branch, an
`agent-<id>` commit author) is that thing's own name and is shown as it is.

The project's Docs section (qits-2318) is gone (qits-2486): docs belong to the repository that
publishes them. `projects/<slug>/docs` redirects to the Repositories, `docs/repositories/<repo>` to
`repositories/<repo>/docs`, and the reader's old `docs/read/<site>[/-/<version>]` and `read/**`
(`DocsReadRedirectPage`, in `docs/read/[site]/`) read the catalog (`DOCS_CATALOG`) and replace the
address with the reader under the site's publisher (`latestRepository`; `follow-moved-docs-site`),
query and version kept; a site no repository is named for says so. `readerPath` (the release
page's docs artifacts) still writes the old address, which redirects. `DOC_SECTIONS`, `kindOf` and
`shortNameOf` (`core/docs/doc-sections.ts`) group the repository's sites; the repository page lists
its categories, each opening its Docs page at `?section=` (`open-repository-docs-category`).

The Components section (qits-2491, the sidebar's Repositories before it) is at
`projects/<slug>/components` (`ProjectRepositoriesPage`), every page below it under
`components/…`; the old `repositories/…` addresses redirect, child path and query kept (one relative
redirect per page in `app.routes.ts`). While the section is open, its first entry is Search
(`app-component-search`, `patterns/repositories/component-search/`): a combobox whose list holds the
project's repositories whose name contains the typed text, ignoring case (`matchRepositories`); the
arrow keys move through it, Enter or a click opens the repository's page (`open-component-search`
`opened`), Escape closes it. It reads `PROJECT_REPOSITORY_NAMES` (`search-components`) once the field
is first focused or typed in, never on a page render.

A repository's page (qits-2478, `projects/<slug>/components/<repo>`, `RepositoryPage`, the
index of the `[repo]` folder) is where a repository's own pages and the artifacts it publishes are
reached. Three reads, each its own `qitsResource`, in the browser only: the project's repositories
(`PROJECT_REPOSITORY_PAGE`, qits-githost's `listProjectRepositoryRecords` with consumes of its own,
`REPOSITORY_PAGE`: names and archetypes; an unknown name says so), qits-maintenance's released artifacts
(`MAINTENANCE_ARTIFACTS`, `listArtifacts`, kept by `repository`: `repositoryArtifacts` in
`core/repositories/repository-artifacts.ts`, images first; a 403 says the staff roles and leaves the
rest) and the docs catalog (`DOCS_CATALOG`, `publishedBy`). Links: Contracts and Entities for a
SERVICE, UI builder for a FRONTEND or APP (`open-repository-pages`, as the card), Docs →
(`open-repository-docs`); each artifact's name opens its page below the repository
(`open-repository-artifact`: a docker `qits/<image>` the `qits` image store's `images/<image>`, npm
`npm/packages`, maven `maven/maven-packages`, a daemon `daemons/daemons`, a docs site
`docs/docs/<site>`). A repository card's name links it (`open-repository` `page`). On every page
of a repository the trail reads `Qits › <project> › <repo>` (the repository's layer, qits-2570).
Staleness: `SCMPublishCommit` to the wrapper's main
(`movesWrapper`) → the repositories; nothing announces a release's artifacts, so Refresh reads all
three again. The two lists are `app-repository-published` (`patterns/repositories/repository-published/`,
which holds the artifacts' and the catalog's reads), mounted again by the repository's Artifacts page
(`components/<repo>/artifacts`, `RepositoryArtifactsPage`, qits-2492). While a page of a repository
is open (`repositoryAt` finds one), the sidebar shows the repository's own entries in the
project's sections' place (qits-2492, `repositoryLinks` in the shell, `open-sidebar-repository-page`):
Overview, Code, Commits, Artifacts, Docs, Contracts, Entities, UI builder, Release requests,
Depends on and Dependents, below "← Components"
(`leave-sidebar-repository` `components`), the way back to the project's sidebar; the project's sections are then
not rendered (`shownLinks`). Every entry shows for every repository (each page says when it has
nothing). Its pact interactions (`show-repository`) read qits-githost's "a project with repository
rows" and "a project with a wrapper repository", "released artifacts, some behind" and "no released artifacts", "a docs catalog
naming contract repositories" and "a docs catalog of every kind".

A page of the repository with navigation of its own puts it in the sidebar instead
(qits-2493): it hands the shell a template through `SidebarOutlet` (`layout/shell/sidebar-outlet.ts`,
root), in the browser only, and clears it on destroy; while one is held the shell draws it in the
repository sidebar's place, below "← <repo>" (`leave-sidebar-ui-builder` `overview`, the
repository's page). The template is the page's and runs in its context; a choice in it that changes
what the page shows calls `SidebarOutlet.close()`, which closes the burger's navigation below 768px.
The UI builder is the one such page: Routes, Entities and Outcomes are the entries (`leftTab`, the
open one `aria-current="page"`), the open one's list indented below it; held while its bundle is
loaded only, so the server render, a bundle being read and a repository with nothing published keep
the repository sidebar, and its grid has no left column. Its plain spec renders the template beside
the page through a stand-in layout route.

A repository's code (qits-3051, from qits-githost-frontend, which no backend serves any more):
`components/<repo>/code` (`RepositoryCodePage`) draws the tree at a rev (`ui-file-tree`, the rows from
`core/code/tree-model.ts`, single-child directories folded) and the chosen file with its line numbers
(`ui-file-view`). The address is the state: `?branch=`, `?tag=` or `?commit=` (none is the default
branch; a tag is asked for as `refs/tags/<tag>`), `?path=` and `?lines=12-20` (`core/code/code.ts`,
`line-range.ts`). The Rev select (`pick-code-rev`) lists branches and tags; a file press is
`open-code-file`; a 404 on the tree is a missing rev with a way to the default branch.
`components/<repo>/commits` (`RepositoryCommitsPage`, `?branch=`) lists a branch's commits from
qits-githost (`BRANCH_COMMITS`, `listBranchCommits`: the whole history on the default branch, else
what the parent lacks; at most 1000, a cut list says so), and `components/<repo>/commits/<sha>`
(`RepositoryCommitPage`) shows one commit through `app-commit-changes` (qits-githost's
`listCommitChanges`, at most 2000 files, and `getCommitFileDiff`, a patch over 1 MiB not shown;
each says so). A githost refusal is `{error, detail}`: `githostRefusal`
(`core/githost/githost-refusal.ts`) says its code in words and the detail after it. The githost reads are `core/code/code.operations.ts`
(`getRepository`, `listTags`, `getRepositoryTree`, `getRepositoryFile`, by the repository's name and the project's slug,
`githostAddress`, once `PROJECT_REPOSITORY_PAGE` has the name). qits-githost's OpenAPI document gives those four answers no
schema, so the client types them `unknown` and `code.ts` checks them into `code.consumes.ts`' shapes
(`asBranches`, `asTags`, `asTree`, `asFile`). A released request's "View the tag in Code" and "The
released commit" open these pages (`open-release-code`); nothing in this app links
qits-githost-frontend any more. `projects/<slug>/setup/orphaned-repositories`
(`OrphanedRepositoriesPage`, from Setup's Git host section, `open-orphaned-repositories`) lists the
repositories qits-githost stores (`STORED_REPOSITORIES`, `listRepositories`) that no repository row
names (`PLATFORM_REPOSITORIES`, qits-githost's `listRepositoryRecords`); orphans are a fact of the
whole git host, not of the project. One the git host cannot read (`unreadable`, qits-4766) is marked
"Damaged", with a warning not to delete it as a leftover; its pact interaction and screenshot skip
themselves until the pin records "two repositories, one unreadable".

The reads of a project's repositories and of commits are qits-githost's since qits-3387
(`core/repositories/repository-records.operations.ts`, `core/code/history.operations.ts`; the docs
reader's since qits-3753, from the githost's "a project with a frontend repository"); so are the
repository writes since qits-3388 (`repositories.operations.ts`: create, delete, reconcile and the
project's backup sync; qits-projects stopped serving them, qits-3841). The githost follows qits-projects' rows with up to a minute of lag. So every page that
reads the rows on `SCMPublishCommit` to the wrapper's main also reads them once more a minute after
the last such event (`rereadAfterFollowLag`, `core/events/reread-after-follow-lag.ts`: one delayed
re-read per burst, no polling loop; `core/events/` is where timers may live).

A new repository (qits-3054, from qits-projects-frontend): `projects/<slug>/setup/create-repository`
(`CreateRepositoryPage`), reached from Setup's Repositories section (`open-repository-create`) and
the Components page's header (`open-components-repository-create`). It creates a repository blank on
the git host (a name), with a type and an optional component, and previews the wrapper path
(`core/repositories/new-repository.ts`). Attaching one from a clone url went with qits-projects'
route (qits-3841): the githost creates blank repositories only, so that mode says so and cannot be
sent (`ATTACH_UNOFFERED`). Add it to the project sends the githost's `CREATE_REPOSITORY`
(`createProjectRepository`) and opens the Components page (`create-repository` `created`); a refusal
keeps the form with the service's `detail` (`refused`). Setup's Reconcile from the wrapper (`RECONCILE_REPOSITORIES`,
`reconcileProjectRepositories`, `reconcile-repositories`) matches the project's repositories to the
wrapper's `.gitmodules` and lists each entry's outcome; it deletes nothing.

The agent configuration (qits-3054, from qits-projects-frontend), with no project open, from the
sidebar's Agent configuration below Network access (`open-sidebar-agent-configuration`):
`agent-configuration` lists the session surfaces (`AGENT_SURFACES`, `GET /agent-surfaces`), each
named by where it is (`core/agent-configuration/surface-names.ts`); `agent-configuration/surfaces/
<surface>` edits one surface (harness, model, effort, remote control, MCP servers, prompts,
permission mode, activity tracking) and saves it whole (`UPDATE_SURFACE`), its model and effort
controls following `AGENT_CAPABILITIES` (`harness-choices.ts`); `.../skills` is reserved and empty;
`agent-configuration/mcp-catalog` adds, edits and removes the external MCP servers
(`MCP_CATALOG`, `SAVE_MCP_ENTRY`, `DELETE_MCP_ENTRY`). The doors take `qits:admin`: a 401 or 403
says so, and the list then names the surfaces this build knows, so their links stay reachable.
qits-projects records only `getAgentCapabilities` of these, so it alone has a pact interaction; the
browser specs show the pages refused, and the plain specs show them loaded from hand-built answers
(`src/testing/agent-configuration.ts`). A repository's API documentation is no page of its own: the
Docs page renders its `@apidocs/<app>` site with swagger-ui.

A repository's Release requests (qits-2506, `repositories/<repo>/release-requests`,
`RepositoryReleaseRequestsPage`) lists only its requests, newest
first: `REPOSITORY_RELEASE_REQUESTS` (`listRepositoryReleaseRequests`,
`core/release-requests/repository-release-requests.*`) by the repository's name with
`?project=<slug>`, once `PROJECT_REPOSITORY_PAGE` holds it (an unknown name says so). The state filter is `?state=` (`requestFilterOf`): all (the default,
`state=all`, so past released requests show), open (the door's default), released (RELEASED,
FINALIZED) and rejected or withdrawn, the last two narrowed in the page; rows show in chunks of
`REQUESTS_CHUNK` with "Show more". It follows `RELEASE_REQUEST_EVENTS` naming the repository by its name and project, or by a UUID alone
(`mayNameRepository`, `core/projects/release-request-events.ts`, qits-4866). A row
names what the request carries (`requestItems`: its `sources[].name`, `main` left out unless it is
the only one; a `ticket/<id>` or `epic/<id>` branch, a second one such as `ticket/<id>-extra` too,
links to its work item, `workItem`), and
opens the request under the repository (`open-repository-release-request`,
`repositories/<repo>/release-requests/<requestId>`, `RepositoryReleaseRequestPage`), so the
repository's sidebar and trail stay. Both request routes take the request's logical id; an older
link's uuid is replaced by it (`releaseRequestIdToQualifiedId`,
`core/release-requests/release-request-id-redirect.ts`, qits-4866); every read and write after it is addressed by the logical id and
`?project=<slug>` with `-` for the repository (`addressOf`, `release-request-writes.ts`), as a
request's `repoName` is the one it was opened with. Both request routes mount one body, `app-release-request-view`
(`patterns/release-requests/release-request-view/`, the former page): set `repo`, and its back link
and the requests it names stay under the repository (`leave-repository-release-request`,
`open-related-repository-release-request`); the tabs only change `?tab=`. Its pact interactions
(`show-repository-release-requests`) read "a folded release request with two branches" and "a
project with steps running, next and waiting".

The request page's Overview reads the automations of the request's fold by their own door
(`RELEASE_AUTOMATIONS`, `listReleaseRequestAutomations`, qits-5158), on that tab only: the request
no longer carries them, and no list reads them, so a list's cog counts the `automations` quality
gate instead. The rows are used only while the answer's `foldSha` is the request's `mergedSha`
(`automationsOf`), and the pure rules (`releaseLifecycle`, `lifecycleSummary`) take them as an
argument. Before the answer, or when it fails, the Automations step shows that gate's state and
detail; it says "none apply" only when every row is NOT_APPLICABLE. The gate is not listed again
among the quality gates. The read repeats for a new fold, after an accepted re-run, after a waiver
and on `ReleaseRequestAutomationChanged`.

A type does not stop a `consumes` list from naming a path the contract lacks, because `Consumed`
leaves such a path out. `src/app/core/release/consumed-paths.spec.ts` does, for every qits-release
operation in any `*.operations.ts`: it checks each path against the generated types and names the
operation and the path (`src/testing/consumed-paths.ts`).

The request page's tabs (`?tab=`, `core/release-requests/release-tabs.ts`) are Overview, Builds,
Tests, Commits, Changes, Comments and Reports. Comments (`app-release-threads`, qits-3668) shows the
request's review threads: unresolved first, then resolved, oldest first in each, and a box that
starts one about the whole request. `core/release-requests/release-threads.ts` holds their rules,
`patterns/release-requests/release-thread/` draws one thread (`app-release-thread`) and starts one
(`app-release-thread-start`). `listReleaseRequestThreads` marks every comment it returns as read, so
the page makes that read only while Comments or Changes is open, and once for both (`threads` in
`app-release-request-view`). The tab's count comes from the request instead: the `detail` of its open
`threads-resolved` requirement. A write answers the thread or the comment; the answer goes into the
read, and the request is read again. `ReleaseRequestThreadCommented` and
`ReleaseRequestThreadResolved` name the request by its qualified id alone; the page
compares `releaseRequestQualifiedId`, as for every event (`mayNameRequest`); only the page
follows them (`RELEASE_THREAD_EVENTS`), no list does. An anchor's lines belong to its own `sha`:
never place a thread by them on another fold (`threadsOnFile`).

Tests (`app-release-tests`, qits-5226) shows the newest full test report a build stored
(`core/release-requests/test-report*.ts`): `getReleaseRequestTestReport` is read again after every
step event of the request; `listReleaseRequestTests`, up to 1.5 MB, only when the report's `stepRunId`
changed; `getReleaseRequestTest` when a test is opened. A test's `position` counts anew in every
report, so the address names it by suite and name (`?tab=tests&suite=…&test=…`, `&nth=` for a second one of
the same name). A failed test's code is found in the tree at the report's commit
(`core/release-requests/test-code.ts`); without exactly one file that fits, none is shown.
`ui-test-list` draws only the rows near the visible part (`uiNearViewport`), so a row's height is
fixed: change its classes and constants together.

Reports (qits-5227) shows what the request changes against the newest released version, then the parity
report. Each section makes its own reads and fails alone; none is a gate. Contracts
(`app-release-contracts`, `core/release-requests/contract-changes.ts`) is read once per fold. Coverage
(`app-release-coverage`, `core/release-requests/changed-coverage.ts`) reads the changed lines again only
for another report, because the service works them out for seconds. `NOTHING_UNCOVERED` with
`measuredFiles` 0 means that nothing was measured. `isGenerated` puts generated files apart by their
path; a new generator's file name goes there. The line numbers are those of the report's commit, so only
those of a report that is not outdated link to the lines (`?tab=changes&path=…&lines=6-8`, marked in the
diff by `ui-diff-viewer`'s `marked`).
Usage (`app-release-usage`, `core/release-requests/usage.ts`, qits-5539) draws the request's CPU, disk
writes a second and memory over time with `ui-area-chart`, each stacked under the rest of the node, which
shows a bottleneck. The total written is the request's alone, never compared with the node's (owner). A
request's containers on one node share one time axis. The node's writes and memory are null on a node that
cannot tell them: then the request's own is alone.
Entities (`app-release-entities`, `core/release-requests/database-changes.ts`) is compared in the app:
it reads both sides of the changed `docs/database/*.md` from qits-githost (twelve files, four reads at a
time) with `parseErDiagram`, which tells it of every line it skips: those are named, never dropped in
silence. One file holds a whole database, so the neighbours in the graph (`ui-entity-graph`'s `signs`)
cost no read. The description names no default, index or check constraint, and the section says so. Its
test data, `src/testing/database/changes/`, are two real changes cut to a few tables.

The Changes tab lists every file the fold changes (qits-5227). `listReleaseRequestChanges` answers at
most 2000 and says in `truncated` that more follow: `releaseChangePages`
(`core/release-requests/release-change-pages.ts`) reads them one after the other and starts over when
`mergedSha` or `base` differs between two pages, three times at most. The sentence above the list is
`changesLede`: `baseTag` null means that main was at no release's commit, never "not released yet";
only git's empty tree as `base` means that. The version links to its release request
(`app-released-version`) when the shell's list has it. `?files=` filters (`source`, `screenshots`,
`pages`, `all`; `core/release-requests/changed-files.ts`): without it the source files, or the kind of
the file in `?path=`. An open picture has Previous and Next and the arrow keys, through the filter's
pictures; `?files=screenshots` or `?files=pages` alone opens the first. The approval requirement
`automation:screenshot-baselines` links there. `ui-change-list` draws fifty rows at a time
(`uiNearViewport`), so never look for a row far down without scrolling to it. No recording holds a
screenshot baseline: `src/testing/browser/changed-screenshots.ts` names the recorded files so.

On the Changes tab (qits-3668) a thread is drawn under its last line in the diff, else listed above
it; pins and the files inside them have none. A patch does not name its fold: it is one of the
files' answer (`mergedSha`), and lines can be chosen only while that is the request's `mergedSha`.
The tab keeps what is typed (`ThreadDraft`, one per file), because the box is drawn anew when the
range ends on another line. No recorded thread is on a recorded diff, so only
`release-changes.browser.spec.ts` shows one there, handed in as an input.

`threads-resolved` is no approval (qits-3668): it never counts towards Approve or Decline, and while
it is open Approve is not offered (`approvalOffer`), because the service answers 409. No recorded
request carries it and no recorded thread is outdated, so plain specs show both. The browser specs
sign the comment's author in with `signedInAs` (`src/testing/browser/signed-in-as.ts`), since Edit
shows on one's own comments only. The pact asks for the empty list as this app does, by the
repository's id and `includeRead`; the recording itself was made by the CLI, without either.

Images in comments (qits-5210): every comment box (a work item's new comment and its edit,
`app-work-comments`; a release thread's reply and edit, `app-release-thread`; a thread's start,
`app-release-thread-start`) carries `uiImagePaste` (`ui/components/image-paste/`), given the project:
`project` (the page's slug), else the item's qualified id less its number, else the request's
`projectSlug`. A paste holding `image/…` files puts `![Uploading image…]()` at the cursor for each
(numbered while several are in flight, so each upload replaces its own), stores the bytes with
qits-projects' `addImage` (`ADD_IMAGE`, `core/images/`, `attach-pasted-image`; base64 of the
FileReader's `data:` URL, the file name as label) and puts the answer's `markdown` in its place; a
refusal (400, 403, 404, 413) takes the placeholder away and is said in the box's alert, in the
service's words. Comment, Reply and Save wait while an upload runs. A paste without an image is the
browser's. `ui-markdown` shows the stored image, fetched with the bearer like any platform image.
The box is told each change through `uiImagePasteText`, never a synthetic `input` event. The pact
interaction (`images.operations.pact.spec.ts`, "a project exists") skips itself until the
`@qits/projects-goservice-golden-masters` pin records `addImage`.

A repository's Docs page (qits-2336, `projects/<slug>/repositories/<repo>/docs` since qits-2486,
`RepositoryDocsPage`) lists the catalog's sites whose newest version the repository published: the catalog's
`latestRepository` (the newest version's `git.repository.name`, `publishedBy`), never the site's
name (`@contracts/qits-ci` is `qits-ci-service`'s) and never one `listDocsVersions` per site. It
finds the address's name in the project's repositories (`PROJECT_REPOSITORY_NAMES`,
`repositoryNamed`; an unknown name says so) and keeps `?section=`, which the docs app's old
repository addresses redirect to. Every repository card, the repository page and the repository
sidebar link it (`open-repository-docs`, `open-sidebar-repository-page` `docs`); "← <repo>" leads
back to the repository (`leave-repository-docs`). `DOCS_CATALOG` and `PROJECT_REPOSITORY_NAMES` are `listDocsSites` and
qits-githost's `listProjectRepositoryRecords` with consumes of their own (`LIST_DOCS_CATALOG`, `REPOSITORY_NAMES`):
the states the builder's and the cards' interactions are recorded in hold no `latestRepository`
or `lastBackup`, and a path the recorded body lacks cannot be bound.

A component's userflow traces (qits-3318, `projects/<slug>/components/<repo>/userflows/traces`,
`UserflowTracesPage`) show what each of its UI interactions sets off, read from qits-maintenance's
`listUserflowTraces?consumer=<repo>` (`MAINTENANCE_USERFLOW_TRACES`, interaction
`show-userflow-traces`), which joins the deployed pacts and the providers' golden masters. One row
per interaction (its `INTERACTIONS` title when `<repo>` is this app, `interactionTitle`; else the
slug), its routes and what it reaches (`traceSummary`); a row opens its trace in place, and
`?interaction=<slug>` is the one open (`replaceUrl`; the door's own `interaction` filter is never
sent, the page reads every trace once). Each call is `li[app-userflow-call]`
(`patterns/maintenance/userflow-call/`, recursive): method, provider, operationId, "<consumer>
reacts" for a reaction, `via`, and the marks `cycle`, `events not recorded` (`eventsRecorded:
false`: unknown, never none) and `unresolved` with the service's reason; its states link the
provider's contract state page (`open-userflow-trace-link` `state`,
`components/<provider>/contracts/<stateSlug(name)>`, the index's slug rule), its events the
project's Events page at `?name=<event>` (`events`; the Events page starts its list on those types,
`EventsList`'s `startTypes`), each with the calls reacting to it, then the calls it makes. The
answer's top-level `unresolved` is listed under "Not read". The consumes bind `traces[].calls`
whole: the tree is recursive and the page reads every level. Linked from the Docs page's
Userflows section (its heading, and the empty line at `?section=userflows`) and the UI builder's
header (`open-userflow-traces` `traces`, `core/maintenance/userflow-links.ts`); the repository
sidebar keeps Docs current on it. No event announces deployed pacts or golden masters: Refresh
reads again. The pact binds state `a consumer whose ui interaction reaches two providers and an
event` (`@qits/maintenance-golden-masters` 2026.1207.134310 on; it skips itself on an older pin);
no recording answers a consumer with no trace, so the browser spec's empty shot flushes an empty
list of that recording.

The docs reader (qits-2337, `projects/<slug>/repositories/<repo>/docs/<site>[/-/<version>]` since
qits-2486, `DocsReaderPage` in `routes/projects/[slug]/repositories/[repo]/docs/[site]/`; `<repo>` is
the address's, its back link's target) reads one site of qits-artifacts' public docs store.
The site spans segments: this app's links name it as one segment (`:site`,
its `/` escaped, an exit's param) and `docs/**` takes the split form; the page parses either off
the URL (`parseReadPath`, `core/docs/doc-url.ts`), so all three routes load the one page, and
`docs/:site/-/:version` carries an `eslint-disable` of `qits/route-matches-directory`. Its outcomes
are the `docs/:site` route's;
the one shown only on a versioned address (an unknown version's link to the newest,
`leave-docs-site` `newest`) is declared app-wide in `core/docs/reader-links.ts`. Markdown sites
(userflows, guides, changelog) read `DOCS_VERSIONS`, `DOCS_VERSION` and each `.md` (`DOCS_FILE` as
text; `core/docs/bundle-files.ts`), drawn by `ui-markdown` with each `mermaid` fence split out to
`<qits-mermaid-diagram>` (`markdownParts`) and relative images resolved to the docs store
(`bundlePathOf`); `?category=` keeps one category; the Version and Branch selects
(`core/docs/doc-versions.ts`) navigate (`pick-docs-version`). API docs draw `openapi.*` with
swagger-ui (`swagger-ui-dist`, a lazy browser-only import; its stylesheet the non-injected global
style `swagger-ui.css`, `angular.json`, served `no-cache`), `supportedSubmitMethods: []`. Contracts,
routes sites read the catalog only (`DOCS_CATALOG`) and hand off (`open-docs-handoff`): the
publisher's Contracts page or UI builder when it is the project's (the githost's
`PROJECT_REPOSITORY_NAMES`, qits-3753).
Storybook sites (any site no scoped section claims) read the versions and the version's file list
and frame its `index.html` from qits-artifacts' docs pages (`PlatformOrigins.page('artifacts')` +
`/docs/<site>/-/<version>/index.html`, the site's `/` kept, so relative assets resolve beside it;
qits-4628), with `sandbox="allow-scripts allow-same-origin"` only. Its scripts run on the registry's
origin with the viewer's session. That is accepted: only the platform's own pipelines publish
bundles. Under `ng serve` it does not open. Nothing in this app links qits-docs-frontend
any more. The release page's docs and userflows artifacts link it at the released version
(a plain in-app `href`, `readerPath`: no recording holds a docs artifact, so an exit could not be
followed by a spec); the UI builder's call popover and outbox link the provider's Contracts page
(`open-call-contract` `contracts`, `core/contracts/contracts-links.ts`), and the contracts frame has
no docs link. Its pact interactions and screenshots skip themselves until the
`@qits/artifacts-golden-masters` pin holds the reader's states.

The new release service in shadow (epic qits-3367, feature qits-3380): the release request page's
overview ends with the panel "New release service (shadow)" (`patterns/release-requests/shadow-release/`,
`app-shadow-release`). It reads qits-release-service's pairs of the repository (`SHADOW_PAIRS`,
`listShadowPairs?repoId=`), finds the Java request's pair by `java.id`, and then the mirror request
with its standing checkout (`MIRROR_REQUEST`, `getReleaseRequest`) and qits-system's targets
(`TARGET_NAMES`) to name them; a step's log is read on a press (`MIRROR_STEP_LOG`, paged by `next`).
The rules are pure functions in `core/release/shadow-release.ts`. The service publishes its events
under the prefix `shadow.` while it runs in shadow, and qits-events matches `?names=` exactly, so
the panel asks for the prefixed names (`MIRROR_EVENTS`, `core/release/shadow-release-events.ts`): the
mirror request follows the new service's events naming it (`aboutMirror`), the pair those and the
Java request's own (`aboutPair`). The answers are the service's golden masters,
`@qits/release-golden-masters` (`releaseGoldenMasters` in `src/testing/golden-masters.ts`,
qits-3669). Every state records the repository's pairs (`?repoId=`); the whole run's pairs (no
`repoId`), which the lists and the Shadow run page read, are recorded in states of their own:
`SHADOW_RUN_GREEN` and `SHADOW_RUN_EMPTY`.

The Flaky tests page (qits-4741): `releases/flaky-tests` lists the project's flaky
tests (`PROJECT_FLAKY_TESTS`, `listProjectFlakyTests`) in the order qits-release answers, the newest
failure first: the repository, how often it failed, the request it failed in last, the error lines
and the bug ticket, or that it is not filed yet. A test is flaky when it passed, failed, and passed
again on the commit it failed at; qits-release decides that, the page only shows it.

The Builds page (qits-3953, in place of the CI pages qits-3382 removed):
`releases/builds` lists every step run of the project's release requests
(`PROJECT_RELEASE_STEPS`, `listProjectReleaseSteps`) in the order qits-release answers: running,
next (`#n`, the order the leases are granted), waiting (with its reason), then the newest finished.
The page only cuts the answer into these groups (`stepSections`, `core/release/release-steps.ts`)
and never sorts. A row names its worktree by kind and where its job runs (`release 2026.1222.2044 ·
on the preparer`, `worktreeAndPlace`, qits-4253). Filters are the query (`?state=`, `?repository=`, `?request=`), sent as they are.
`builds/<stepRunId>` is one step (`PROJECT_RELEASE_STEP`) with its plain terminal output
(`app-step-log`, `RELEASE_STEP_LOG`) and Cancel or Rerun, which show the service's 409 message. The
log (qits-4008) reads page after page (`next`) until it has the whole log as far as it exists, then,
while the step lives and the page is visible, follows it: it asks again with `wait`, which
qits-release holds until the step writes lines (a chain of awaited reads, `core/events/follow.ts`).
Lines are parsed as they come, the view keeps to the newest line unless the reader scrolled up,
and a read again of the step keeps the lines and the scroll. Once the container is gone the log is
the one the service kept (`STORED`, paged by `stored:<offset>`; `cut` says where lines were left
out), read to its end; then Download log saves it as plain text. Both pages follow
`RELEASE_STEP_EVENTS` (`core/release/release-step-events.ts`: the step and request events, with and
without the `shadow.` prefix); the log takes the step's state from its page. A live
step's elapsed time ticks from `startedAt` (`ticking`, `core/time/clock.ts`). Only a step's test
count is polled (qits-5228): `ui-test-count` shows `1812 / ~4019, 2 failed` for a running step,
`1812 tests` without an expected total or past it, and for an ended step what it counted; a screen
reader reads a sentence instead, and no live region announces it (`testCount`,
`core/release/step-tests.ts`). It is on a step's row, its page (with the failed tests' names), its
chip on a request's Builds tab, and beside the step a request runs now, on its page and in the
list. `liveStepTests` reads the running steps alone (the step's page: that step alone) and lays
their counts over the page's own answer, which is not read again: the log, the scroll and what is
open stay. A new answer of the page drops the counts read before it. On a request's page
(qits-4008) the step it runs now links to its step page (`open-request-step`, the placement's
`stepRunId`), and a request whose build is red opens the failing step's output on its Overview
(`buildVerdict.stepRunId`), with a link to the step. The request's Builds tab (qits-4009,
`app-release-builds`, `worktreeRuns`) lists each fold's runs one row per worktree, named by it
(`Fold build`, `Automation: <label>`, `Source <branch>`, `Release <version>`), running first, then
waiting, then ended; "attempt k of n" only when the worktree ran again at that commit, the earlier
attempts folded under the newest (`app-worktree-run`); each step chip opens its step page
(`open-fold-step`). Inside a run every job is a group (qits-4253, `readJob`): titled by the
phases of its steps that were not skipped and its place (`Checkout · on the node’s preparer`,
`Publish · in the request’s own container`), as qits-release names a job by its first phase only;
"preparer" is explained in a popover. A job's skipped steps fold into one line, `3 steps kept from
the fold build` for those whose `detail` begins with `Kept: `, else `N steps skipped`; opened, it
links each and says the service's own sentence. A release that works in the fold build's folder
says so (`foldFolderNote`), but the step `move to the release commit` alone does not prove it: a
release moved to another node has that step too and prepares again, so the kept steps choose the
wording. The worktree state `LENT` is never shown. The recorded kept step is "a
finalized release request that kept the preparation of its fold" (pact and `builds-kept`
screenshot); the plain specs' other cases use the hand-made `src/testing/release-runs.ts`. The step page shows a skipped step's detail. Its disclosures keep their open state across live reads (held by fold and
worktree). The request lists, the lightning menu and the request page keep the
service's order and show each request's `queue` (`queueChip`, `queueForecastAt`). The pact part is
`release-steps.operations.pact.spec.ts`. The request list's rows and the request page also show
where an open request runs and what it does there (qits-3961, the service's `placement`): its node
and its container's memory (`placementNode`), and the step it runs or what it waits for
(`placementNow`, `data-placement`). The list's `placement` screenshot shows it from qits-release's
"a project with steps running, next and waiting" (its spec answers the frame's read itself, with
`'unanswered'`). The request page's `placement-running` and `placement-waiting` screenshots show it
from qits-release's own reads of the page (`getProjectReleaseRequest`, `@qits/release-golden-masters`
2026.1217.155608 on): "a mirrored release request building on release memory" (the step it runs a
link to step 104) and "a mirrored release request waiting for release memory".

## Backend origins

Where each platform application answers comes from code, not from the network: inject
`PlatformOrigins` (`core/platform/platform-origins.ts`). The app reads no `/main-navigation`.

- `api(app)`: the origin of calls, the event stream and the idp's sign-in pages. `app.config.ts`
  gives each generated client its `baseUrl` from it, synchronously, and, deployed,
  `credentials: 'include'` when it is cross-origin.
- `page(app)`: the origin of an application opened as its own page (a link).

Deployed, both are `https://<label>.<this page's hostname>` (the app lives at the apex); on the
server both are `''`, and the server calls nothing. Under `ng serve` (`environment.development.ts`,
`platformDomain`) both are `https://<label>.<platformDomain>`: there is no dev proxy. nodes-control alone answers beside the platform's own domain, at `https://nodes.<domain>` and not
`nodes.qits.<domain>` (`hostOrigin`, qits-5015). The labels
are `HOST_LABELS`, the one place a hostname is composed; a new application gets an entry there
(and in `CLIENTS` when it has a generated client). Specs provide `provideTestPlatformOrigins`
(`src/testing/`); the agent daemon's client (`src/app/api/workspace-daemon`, generated from
qits-workspace-godaemon's document) is not in `CLIENTS`: qits-workspaces proxies
`/workspaces/container/{workspaceId}/…`, so each call names its origin as `baseUrl`
(`containerRoute`, `agentRoute`). Pact
specs keep setting each client's `baseUrl` to their mock server.

### The door is private, and the service worker leaves cross-origin requests alone

The app is served from the private address (`exposure: private`, qits-2360): the door
`qits.<domain>` resolves to the tunnel, like the private apps the page calls, so none of those
calls is a Local Network Access call (Firefox reset them, Chrome asked for a permission). qits-2297's
marking and its notice are gone with that. Off the tunnel the door does not answer; a
device is commissioned from inside the platform, on this app's Network access page (qits-3060), or
with `qits network-access up`.

The app registers `sw.js` (`public/sw.js`), not `ngsw-worker.js`: its first `fetch` listener stops
every request to another origin before ngsw sees it and does not answer it, then it
`importScripts('ngsw-worker.js')`, so a cross-origin call is the page's own. `sw.js` is served
`no-cache` (`src/server/cache-control.ts`) and kept out of ngsw's asset cache (`ngsw-config.json`);
`core/updates/service-worker.spec.ts` runs it against a fake worker scope.

## Signing in: cookie deployed, bearer under `ng serve`

**Out of date (found on qits-3380):** the deployed app no longer sends a cookie. It signs in with
`@qits/angular`'s bearer sign-in (`provideQitsBearerSignIn`, the client `qits-spa`) and every call
carries `Authorization: Bearer`, as `README.md` and `app.config.ts` say. What follows is the old
design.

`sessionGuard` asks `Session` (`core/auth/session.ts`). Deployed it is `CookieSession`: a cheap
qits-projects read, and on 401 the idp's login page. The clients send the cookie
(`credentials: 'include'`, `EventSource` `withCredentials`).

Under `ng serve` the cookie never reaches localhost, so `environment.development.ts` adds
`provideDevBearer()` and `devBearerInterceptor` (`core/auth/dev-bearer.ts`):

- `DevTokens` (`dev-tokens.ts`): the idp's public PKCE client `qits-landing-dev`. Login sends the tab
  to `/idp/authorize` with the verifier in `sessionStorage` under the `state`; the idp comes back to
  `/auth/callback` (`routes/auth/callback/auth-callback.page.ts`), which checks the `state` and
  swaps the code at `/idp/token` (a form POST, no credentials, no `audience`). Tokens live in
  memory and `sessionStorage`; a refresh runs ahead of expiry and only one at a time (the idp
  rotates refresh tokens and revokes the family on reuse).
- `devBearerInterceptor`: `Authorization: Bearer` on calls to a platform host only; a 401 gets one
  refresh and one retry, then the visitor goes to sign in.
- `EVENT_SOURCE` becomes `FetchEventSource` (`core/events/fetch-event-source.ts`): `fetch()` plus
  a small SSE parser, because `EventSource` cannot send a header and the edge reads no query token.
  Specs keep faking `EVENT_SOURCE` as before.
- `WEB_SOCKET` (`core/platform/web-socket.ts`; deployed, the browser's `WebSocket`, with the
  cookie) becomes `DevWebSocket` (`dev-web-socket.ts`): a browser WebSocket cannot send a header
  either, so it offers the bearer as a subprotocol, `new WebSocket(url, ['qits.bearer', <access
token>, ...protocols])`, with the token from `DevTokens.accessToken()` (refreshed first when it
  is about to end); the socket opens once the token is at hand. qits-edge (qits-1246) takes that
  offer only from `http://localhost[:port]` or `http://127.0.0.1[:port]` (not https, not `[::1]`):
  it moves the token into `Authorization: Bearer`, forwards neither entry, and answers the
  handshake with `Sec-WebSocket-Protocol: qits.bearer`. Any other origin is a 403; a missing or
  bad token a 401. Specs fake `WEB_SOCKET`.

The environment file is the ONLY importer of this code, so the deployed bundle holds none of it.
Keep it that way: never import `dev-bearer.ts`, `dev-tokens.ts`, `dev-web-socket.ts` or `fetch-event-source.ts`
from anywhere else. `pnpm run build` then `grep -r qits-landing-dev dist/qits-landing-app/browser` and
`grep -r qits.bearer dist/qits-landing-app/browser` must find nothing.

## Telemetry

The SSR server exports traces, logs and metrics (OTLP http/protobuf) to qits-observability:
`$QITS_OBSERVABILITY_URL`, else its edge host `https://observability.qits.$QITS_DOMAIN`, else (no domain: a
server started by hand) `http://${QITS_ENVIRONMENT:-dev}-qits-observability:8080`, plus
`/observability/api/otel/v1/<signal>`. The app is private (qits-2360), so the qits-net alias does not resolve
from its container, and the edge refuses an anonymous POST to the receiver: every export, the browser's
relayed ones included, carries a `client_credentials` bearer of the app's own idp client (`resources:
idp:client`; `src/server/idp-token.ts` reads `QITS_RESOURCE_IDP_URL`, `_CLIENT_ID` and `_CLIENT_SECRET`,
caches the token, takes another 30 s before it expires, and on failure logs once per change and exports
without one). Without that client (a server started by hand) the server sends no telemetry at all
(`serverTelemetryTarget`): no SDK, `telemetry: null`, the relay 404, one `console.warn` at the start; capture
does not depend on it. `service.name` is `qits-landing`; the rest of the resource comes from
`OTEL_RESOURCE_ATTRIBUTES`, which the deployer sets. The code is in `src/server/`. It starts only when
`server.mjs` runs as the server, never under `ng serve`, the build or the tests; `OTEL_SDK_DISABLED=true`
turns it off. Nothing patches modules (the bundle holds express): server spans come from a middleware, fetch
spans from the undici diagnostics channels, and every `console` call is also a log record.

The browser half is `@qits/angular` (`initQitsIntegration()` in `main.ts`). The server serves its
contract: `GET /api/config.json` (the relay, `telemetry: null` when the server's telemetry is off; it
also carries `capture`: ingest URL `$QITS_CAPTURE_URL`, else
`https://workspaces.qits.$QITS_DOMAIN/workspaces/api/capture`, identity from the deployer's
`qits.repository.id` in `OTEL_RESOURCE_ATTRIBUTES`, `null` otherwise or without a domain, independent of
`OTEL_SDK_DISABLED`; `app.config.ts` provides `withFeatureCapture()`, qits-5088)
and `POST /api/otel/v1/{traces,logs}` (the body forwarded unchanged to the receiver, signed with
the server's bearer, and always with `X-Qits-Telemetry-Source: browser`, never the browser's own
value, so qits-observability can limit the relay to the name `qits-landing-browser`; the server's own
exports do not carry it). Each rendered page
carries `<meta name="traceparent">`, so the browser's page load joins the render's trace.

The Observability section (qits-2313): `projects/<slug>/observability` is a parent route with no
component whose pages are its children, one route per view (rules and one rule, logs, errors and one error issue, metrics, traces and
one trace; the old `slow-spans` redirects to traces, qits-2536); its own address opens `rules` (qits-3215), or `logs`
when its query narrows the logs (an old `?source=` link), the query kept (`observabilityLanding`). The
section answers a project's id in place of its slug (`projectIdToSlug`, `core/projects/project-id-redirect.ts`,
a `canActivate` on the parent): qits-observability's older ISSUEs link to `/projects/<projectId>/observability/rules/…`;
for a `:slug` that is a uuid the guard asks `getProject` for it once and
replaces it with the slug that answers (`replaceUrl`), and leaves anything else alone. A rule's page
(and a release's deployment requests) names its repository by name; `repositoryIdToName`
(`core/repositories/repository-id-redirect.ts`, qits-4893) replaces a repository's id there, as older
links have it, the same way, from the project's repositories. The sidebar's
Observability entry lists the section's pages below it while one is open, Rules first
(`open-sidebar-observability-page`).
`observability/rules` (`ObservabilityRulesPage`, qits-3215) lists the open project's metric rules
(`METRIC_RULES`, `listMetricRules?project=<slug>`), worst state first (CRIT, WARN, NO_DATA,
INVALID, OK; `byStateOrder` in `core/observability/metric-rules.ts`): state, description, repository and
rule id, what it reads, the value against the thresholds in its direction (`warn > 0.5 · crit > 1`),
since when, and where set the warming-up note, the error, the note (not when it repeats the error)
and the open issue; a row opens `observability/rules/<repository>/<ruleId>` (`open-metric-rule`). No
rule says a rule is declared in a repository's `.config/qits/observability.yml` and read at its release.
The rule page (`ObservabilityRulePage`) reads `METRIC_RULE` (`getMetricRule`) by the repository's
name and the rule's id, with the project's slug as `project` (a name is unique in its project only): the
rule, its points as a line chart (`ui-line-chart`, `ui/components/line-chart/`: a small SVG chart, no
chart library; WARN and CRIT drawn as dashed lines, each point marked in its state's colour, a point with
no data a gap, points spaced by order when their instants do not spread, as the frozen recording's),
its definition, its transitions and its open issue, linking the work item (`open-metric-rule-issue`); a
404 says no such rule is declared. Both follow `RuleStateChanged` (`RULE_EVENTS`; the list by its
`projectId`, the rule by its project, `repoName` and `ruleId`) and Refresh. The pact reads `listMetricRules`
as "metric rules of a project asked for by its slug" and `getMetricRule` as "metric rules asked for by the names of project and
repository" and, with its open issue, "a metric rule with an open issue asked for by the names of project and repository"; all, the rule pages' plain specs and
their screenshots skip themselves until the `@qits/observability-golden-masters` pin records the state.
`observability/logs`
(`ObservabilityLogsPage`) reads qits-observability's telemetry buffer through `qitsResource` over
`core/observability/observability.operations.ts` (`TELEMETRY_SOURCES`, `listTelemetrySources`;
`TELEMETRY_LOGS`, `searchTelemetryLogs`), on the `observability` host: every source's lines merged
into one tail by default (qits-2534: no `source` sent), newest first (the service answers oldest
first, at most 200), each with its service, its `service.version` and, when it has one, its trace
id, which opens its trace page at the line's own `source` (`open-telemetry-trace`, qits-2535). The
view lives in the query: `service` (→ `service`; options are every source row's
`services[].name`), `level` (→ `minSeverity`, absent: all), `q` (→ `query`), `since` (minutes →
`sinceMinutes`, absent: everything buffered), `traceId` (→ `traceId`, set by the trace page's
Logs links, qits-2535) and `fingerprint` (→ `fingerprint`, qits-2538: an error issue's lines, set by
the issue page's Show log lines, shown as a chip to clear like the trace's). A line whose
`attributes['qits.error.fingerprint']` is set links its error issue's page beside its trace link
(`open-log-error-issue`, qits-2537; `attributes` is read whole). An old link's `source` (a source key) still reads that one source, shown as
a filter to clear; choosing a service clears it. Only `qits:admin`, `qits:admin-agent`, `qits:desk-admin` and
`qits:agent` may read telemetry; a 403 says so. No domain event follows the buffer: Refresh reads
again. The source picker is one pattern the other pages show (`app-telemetry-source-picker`,
`patterns/observability/source-picker/`, the page's sources read as its input); what the pages
share of a record (time ranges, a line's time and level, a refusal, `service.version`) is
`core/observability/telemetry.ts`. `observability/errors` (`ObservabilityErrorsPage`, qits-2538,
which replaced qits-2339's groups derived from the buffer and the `error-groups.ts` they came from)
lists the error issues qits-observability stores, one per fingerprint, estate-wide: no source
picker, no `source`. It reads `LIST_ERROR_ISSUES` (`listErrorIssues`) with `?state=` (OPEN, the
door's default and sent as none, DISMISSED or ALL; a segmented control) and `?service=` (a chip to
clear), never `limit`. A row: the title (`<simple exceptionType>: <message>`, else the message;
`core/observability/error-issues.ts`), service, location, count, last seen as a relative time (the
instant in its tooltip), the state outside the OPEN lens and a "regressed" chip on an OPEN issue
with `regressions > 0`; it opens the issue (`open-error-issue`). `observability/errors/<fingerprint>`
(`ObservabilityErrorPage`, a detail page with no sidebar entry: Errors stays current) reads
`GET_ERROR_ISSUE` (`getErrorIssue`) by the path alone (the door's default `hours`, 168, is the
chart's week): title, state chip, "regressed N×"; Where (service, `firstVersion → lastVersion`,
location); When (first and last seen, absolute and relative); How often (`occurrences` and an hourly
bar chart, `hourChart`: 168 bars up to the newest hour seen, never the clock, so a screenshot is
stable; the Metrics page's bar look, `bg-accent` on a `bg-surface-muted` track, each bar's hour and
count in its tooltip); the sample message and the stack trace in a collapsed `<details>`. Show log
lines opens `observability/logs?fingerprint=<fp>&level=ERROR` (`open-error-issue-logs`, qits-2537:
by fingerprint, so an occurrence with no trace still shows; only lines still buffered do, which the
page says); Open trace, only with a `sampleTraceId`, opens its trace page at the service's buffer
source `_service/<serviceName>` (`open-error-issue-trace`); Dismiss, on an OPEN issue, posts
`DISMISS_ERROR_ISSUE` on a second press (`dismiss-error-issue`) and shows the answered state; a
refusal is said beside it (403: dismissing needs `qits:admin`, `qits:admin-agent` or
`qits:desk-admin`; `qits:agent` may read issues but not dismiss). A refused read says so, a 404
"No error issue has the fingerprint …", else Retry. Its Tickets (qits-2538), once the issue is in:
`ERROR_ISSUE_TICKETS` (`work.operations.ts`, `listProjectWork?errorIssue=<fp>` of the open project
by id; `show-error-issue-tickets`), each ticket's qualified id (linking its page,
`open-error-issue-ticket`), status and title, or "No ticket has been made from this issue yet"; a
list entry carries no `errorIssue` (only `getWork` does), the filter is the whole of it. Make ticket
(`make-ticket-from-error-issue`) opens `work/create?archetype=TICKET&errorIssue=<fp>&title=…&
description=…`, title and description from `ticketDraft` (`error-issues.ts`: service, location,
versions, first and last seen, occurrences and the first 40 lines of the stack trace); the form
makes it a bug and sends `errorIssue`. A ticket with `errorIssue` (bound in `GET_WORK`) says "Made
from error issue <fp>" above its facts, linking the issue (`ticket-detail.ts`,
`open-ticket-error-issue`). No domain event refreshes either page
(`ErrorIssueOpened` does not reach the browser, and qits-projects announces no creation): Refresh
reads the issue and its tickets again. The pact reads all four calls
in "stored error issues" (from `@qits/observability-golden-masters` 2026.1126.34016 on, skipped on
an older pin); the projects pact reads `createWork` with `errorIssue`, `getWork` and
`listProjectWork?errorIssue=` in "a ticket made from an error issue" (from
`@qits/projects-golden-masters` 2026.1126.34009 on), the same fingerprint, so the issue page's
screenshots show its recorded ticket; a regressed, dismissed-in-a-list, empty or truncated answer and an issue without a
sample trace are the plain specs'. `listTelemetryErrors` is excluded from the CLI mirror parity
(`.config/qits/release.yml`): `qits observe errors` still calls it, this app no longer does.
`observability/metrics` (`ObservabilityMetricsPage`, qits-2340, the retired frontend's `metrics`)
reads `TELEMETRY_METRICS` (`listTelemetryMetrics`) by `source` alone, never before a source is
chosen: one latest point per series; no points are gathered across reads. One card per metric name,
sorted by name; a name with
two or more series is a bar per series (sorted by the series key `name|k=v|k=v`, labelled by its
attributes and value, its length the value over the card's largest; series are never summed), one
series is its value as a large figure; the type (GAUGE, COUNTER, UP_DOWN_COUNTER, HISTOGRAM,
EXPONENTIAL_HISTOGRAM, qits-3215) is shown. A card's History (qits-3215, `show-metric-history`) puts its
name in `?history=` and reads `TELEMETRY_METRIC_SERIES` (`listTelemetryMetricSeries` by `source` and
`name`, the points the buffer keeps of each series, oldest first): one line chart per series with its
type and temporality, drawn by `historyPoints` (a cumulative counter as its rate per second between
points, a restart counted from zero; a delta counter per point; a histogram as its mean, with its latest
count; a gauge or up-down counter as its value). `temporality` is read from the series, not the cards:
`listTelemetryMetrics`' `temporality` and histogram fields join `LIST_TELEMETRY_METRICS` only once the pin
records them (a consumed path the recording lacks fails the pact). The history's pact interaction, plain
cases and screenshot skip themselves until the pin records "metric history from one platform service". The
grouping, bar geometry and value formatting (`By` in binary units, integers as integers, six
significant digits, exponential under 1e-4; `unitGloss`) are `core/observability/metric-series.ts`,
ported from the old `metric-series.ts`. `?name=` narrows the cards by a case-insensitive substring
in the browser; the door's own exact `name` is never sent. No recording holds a name with several
series, so the bars are the page's plain spec's, derived from the recorded series.
A metric whose sender declares `qits.chart=pie` and `qits.chart.levels=<a>,<b>` in its `metadata`
(qits-4268, read only by `metricMetadata` in `core/observability/metric-metadata.ts`) is a
drill-down pie instead (qits-4269, `patterns/observability/metric-pie/` on `ui/components/pie-chart`,
plain SVG): its series summed per value of the first level's attribute, a slice drilling to the
next level for that value, the last level leading nowhere, a trail back up ("all databases ›
qits_ci · qits-ci"). Slices past the largest 8 or under 2% merge into "other", which lists them as
bars. The drill is `?drill=<v1>[,<v2>]` with `?pie=<metric name>` (absent: the only pie card).
Where the series carry `application`, the page reads `DEPLOYED_APPLICATIONS` and
`PROJECT_REPOSITORY_NAMES` (`link-metric-application`) and links it to the repository that builds
it (`open-metric-application`). The grouping is `core/observability/metric-pie.ts`. No recording
holds a pie metric, so the page's pie cases are its plain spec's and the drill's browser test is
the pattern's (`metric-pie.browser.spec.ts`, inputs only).
`observability/slow-spans` is no page any more (qits-2536): Slow spans and Traces showed the same
span data, so the old address redirects (`slowSpansToTraces` in `app.routes.ts`, a `UrlTree`: a
string redirect keeps the old query and drops its own) to `observability/traces?threshold=500&
sort=duration`, keeping `source`, `service` and `since`. qits-observability still serves
`listSlowSpans` for `qits observe slow-spans`; this app no longer calls it.
`observability/traces` (`ObservabilityTracesPage`, qits-2342, the retired frontend's `traces`)
reads `TELEMETRY_TRACES` (`listTelemetryTraces`), never before a source is chosen, with the old
frontend's query names so its bookmarks forward, each sent only when it is not the door's default,
so the default read is the source alone: `sort=duration` (slowest first, sent as `sort`; absent,
newest first, sends none), `threshold` (the floor in ms: 0 "Any duration", the default and absent,
10, 100, 500 or 1000, and any other positive whole number a bookmark carries; sent as `thresholdMs`
above 0, nonsense reads as 0), `service` (the traces any of whose spans is that service's; its
options are the chosen source row's `services[].name`, the select hidden when it lists none, "All
services" clears it) and `since` (→ `sinceMinutes`); never `limit`. `view=flat` draws one row per
trace and changes no request; absent, the rows are grouped by path
(`core/observability/trace-groups.ts`, ported from the old `trace-group.ts`: keyed by `rootRoute`,
else `rootName`, else `(unnamed span)`; groups and members in the door's order, never re-sorted), each group row
its path, trace count, slowest duration, newest start, services, an "N errored" chip and an
exception marker, expanding (a signal, not the URL) to its traces. A trace's row: its duration,
root name ("(root not buffered)" when `rootMissing`), an error count chip and an exception marker,
root service, span count, services, start and its trace id, which opens its trace page at the same
source (`open-telemetry-trace`, qits-2343).
A truncated answer says "Showing the newest (slowest) N of T matching traces". An empty one says
why, in order (`core/observability/traces.ts`, with the lens parsing and the query): no source
chosen, the source holds no spans, the service is not one of the source row's (offering All
services), none reaches the floor (offering Any duration), none falls in the time range (offering
Everything buffered). The recording answers the default read only, so the other lenses, the flat
view, a truncated answer and the empty reasons are the page's plain spec's; the pact's mock
answers each array with its first recorded element, so the pact spec checks the recorded order
and the errored trace on the recording itself.
`observability/traces/<traceId>?source=` (`ObservabilityTracePage`, qits-2343, the retired
frontend's `traces/:traceId`, whose `?source=` it keeps) is one trace of one source, a detail page
with no sidebar entry (the sidebar keeps Observability current). It reads `TELEMETRY_TRACE`
(`getTelemetryTrace`) by the path's trace id and `source` alone, never `repositoryId` or
`workspaceId`, and nothing at all without a source (a sourceless read answers an empty trace, which
looks like an evicted one): it says so and offers the Traces page (`open-telemetry-traces`). Its
Logs links (the header's and the Correlated logs heading's) open `observability/logs?traceId=…`,
every source merged, so a trace across services shows all its lines (`open-telemetry-trace-logs`,
qits-2535).
An unknown or evicted trace is a 200 with no spans, never a 404: "No spans of this trace are
buffered in this source", and only then a `TELEMETRY_STORE` (`getTelemetryStore`) read, whose
`evictedSpans > 0` adds that it may have been evicted. The waterfall is
`core/observability/trace-layout.ts` (`layOutTrace`, ported from the old `trace-layout.ts`): a span
with no parent, itself as parent or a parent not in the answer is top level, the last two marked
"parent not buffered" and never re-parented; siblings by `startEpochNanos`, then `spanId`; an
iterative walk with an emitted set, so a parent cycle still draws every span once, at the top level;
bars as percentages of the window (earliest start to latest end, a zero window guarded), the indent
capped at 12 levels; per row the name, service, duration, an ERROR chip, an exception chip and its
correlated log count; a banner when no span lacks a parent (the root is not buffered). The header
holds the trace id, the source and `traceSummary` (spans, services, total duration, error spans).
Choosing a row puts its span in `?span=` (`replaceUrl`; the first row when none), so Refresh keeps
it; its detail shows the ids, service, kind, duration, start (`lineTime`) and offset, status and
message, scope, `service.version`, attributes, resource attributes and events (an exception's type,
message and stack trace, else the event's attributes). Below, the correlated logs, oldest first:
level, offset, body and the span's name, or "its span is not buffered". A 403 says so, else Retry;
Refresh reads again, no polling. The pact reads both in "telemetry from one platform service"; no
recording holds an empty trace, a missing root, an orphan or a cycle, so those are the plain spec's
and `trace-layout.spec.ts`'s, and the no-source page is the route's no-data screenshot.

The Deployments section (qits-2315): `projects/<slug>/deployments` is a parent route with no
component, like Observability; its own address redirects to `requests` by a relative `redirectTo`,
and the sidebar's Deployments entry (between Components and Observability) lists its pages below
it while one is open (`open-sidebar-deployments-page`). `deployments/requests`
(`DeploymentRequestsPage`, the retired qits-deployments-frontend's `deployment-requests` page)
reads qits-deployments' `listDeploymentRequests?projectId=` through `qitsResource` over
`PROJECT_DEPLOYMENT_REQUESTS` (`core/deployments/deployments.operations.ts`), on the `deployments`
host: every request the platform has not finished with and the ten newest settled ones, split by
`isCompletedRequest` (`core/deployments/deployment-requests.ts`, the server's `RequestLifecycle`
rule, with `isPendingGate`, `isRefused`, `isHeldForApproval` and `isInFlight`) into Pending and
Completed, one "No deployment requests yet" when there are none. Each row's Open leads to the
request's own page (`open-deployment-request`), as the release request page's lifecycle's "the
deployment" does (`open-release-deployment-request`). Only `qits:admin`, `qits:admin-agent`,
`qits:desk-admin`, `qits:desk`, `qits:agent` and `qits:system` may read the requests; a 403 says
so. Staleness: the resource's `refreshOn` (`DEPLOYMENT_REQUEST_EVENTS`, narrowed by
`affectsDeploymentRequests`): a deployment event (`DeploymentQueued`, `DeploymentStarted`,
`DeploymentActive`, `DeploymentFailed`), which names no project, when its `applicationName` is on
screen or a request is pending; `DeploymentRequestDeclined` when its `deploymentRequestId` is on
screen; `SoftwareRelease` when it released, in this project, a repository (`repoName`) that a request on
screen or one of the project's release requests names (`ProjectReleaseRequests`). A gate that settles as a refusal or a
hold sends no event: Refresh reads again. The pact (`@qits/deployments-golden-masters`, states "a
project with deployment requests asked for by its slug" and "a project with no deployment requests
asked for by its slug") skips itself on an older pin. Everything the section reads names an application
by its name and tier, a repository by its name and its project's slug, and a tier by its name
(qits-4898); it reads no id of theirs.

`deployments/requests/<id>` (`DeploymentRequestPage`, qits-2322, the retired frontend's
`deployment-requests/<id>` page) is one request end to end; the sidebar keeps Deployments ›
Requests current, and the trail reads `Qits › <project>` (the project's layer). Its doors: `DEPLOYMENT_REQUEST`
(`getDeploymentRequest`, the request and its deployment, `null` when none was queued), which alone
can fail the page (403 names the roles, 404 says "No deployment request <id>.", else Retry);
`TIER_DEPLOYMENTS` (`listDeployments?environmentId=`, by the tier's name), which
decides the lifecycle's middle tile only; and the shell's `ProjectReleaseRequests` (no new
qits-projects interaction), which decides the merge tile only. The lifecycle is `requestLifecycle`
(`core/deployments/deployment-requests.ts`): Released (always), Running in <tier> (the tier's newest
ACTIVE deployment of the application by `createdAt`, not the request's own; stopped with why once
the request is completed and not serving), Merged to main (by version among the release requests of
its repository, when that is this project's); a side read that failed or is still on its way says so on its tile. Writes: while
held, Approve (`APPROVE_DEPLOYMENT_REQUEST`, no body) and Decline with an optional note
(`DECLINE_DEPLOYMENT_REQUEST`, `{ note }`; final, the release request ends WITHDRAWN), each
confirmed on a second press through `qitsMutation`; the answer is the read's envelope and takes the
shown one's place (`read.set`), a refusal (409, 404, 502) is said beside the buttons, and a 409
(somebody settled it first) reads the request again. Staleness: the request's and the tier's
`refreshOn`, `DEPLOYMENT_REQUEST_EVENTS` narrowed by `affectsDeploymentRequest` (a deployment event
of its `applicationName`, a `DeploymentRequestDeclined` of its id, a `SoftwareRelease` of its
repository in its project), debounced 1 s; the same gap: a gate settling as a refusal or a hold sends no event, and
Refresh reads all three again. The pact adds "a deployment request that deployed", "… held for
approval" (with `approveDeploymentRequest`), "… held for decline" (with `declineDeploymentRequest`
and its recorded note) and "the deployments of an environment asked for by its name".

A held deployment can start by itself (qits-5209): once a release request is FINALIZED, or once a
toggle has a value. `app-deployment-auto-start` (`patterns/deployments/deployment-auto-start/`), the
row "Automatic start" of the request's page, draws `autoResolve` by its `state`: `null` the form,
`WAITING` what it waits for with Change and Remove (`follows`, the successor of a replaced release
request, is the one that counts and is linked; `detail` is why the last try failed), `IMPOSSIBLE` why
and the form again, `MET` "Started by itself: …" in place of "Approved by …" and of the gate's detail,
which says the same, `NOT_USED` nothing. It never blocks Approve or Decline. It writes through
`SET_AUTO_RESOLVE` and `REMOVE_AUTO_RESOLVE` (`set-auto-resolve`, `remove-auto-resolve`), whose answer
is the read's envelope; a refusal is shown in the service's own `message`, and after a 409 the page
reads the request again and keeps the message, also when the request is no longer held. The toggles to
choose from are `TOGGLE_LIST`, read only when the toggle is chosen; a 403 there leaves the release
request possible. A toggle is read for "everybody else", so rules that name users do not count, which
the page says. A release request's link opens in the release request's own project
(`releaseRequestProjectSlug`, the successor's too), which the text names when it is not the
deployment's ("shop-web-rr-12 in shop"); while it is `null` the id is no link. `gateLabel` reads "Held, starts by itself" while it waits, on the
lists too. A start by itself sends `DeploymentQueued`, which the pages follow; no event says that a
condition was set or became impossible (Refresh).

`deployments/requests/by-release/<repository>/<version>` (`DeploymentRequestsByReleasePage`, qits-2323,
the retired frontend's `deployment-requests/by-release/…` resolver, declared before
`requests/:requestId`) is the requests one release produced, where the release request page's "The
deployment of this release" leads (`open-release-deployment-requests`, an in-app exit; `releaseLinks`
gives it no `app`). One read, `RELEASE_DEPLOYMENT_REQUESTS` (`listDeploymentRequests` with
the project's slug as `projectId`, the repository's name as `repoId`, `version` and always `includeVariants: true`, so variants' requests and redeploys show):
exactly one opens its page in the URL's place (`follow-release-deployment-request`, `replaceUrl`);
several are a table, newest first, with the Requests page's columns and a Variant column, a main
row naming each declared variant no row deploys yet as still to come (`variantsToCome`); none says
the release may deploy nothing or has not reached qits-deployments yet, with Look again. The heading
is `<repository>@<version>`, named from `PROJECT_REPOSITORIES` (by name), else as the
address has it. 403 names the roles, else Retry. Staleness: the
list's rule (`affectsDeploymentRequests`, the release's the one repository). The pact adds
"a release with a variant", "a release with no deployment requests" and "a release with
one deployment request", each "asked for by its repository name" (the last two, and their browser tests, skip themselves until the pin
records them).

A repository's maintenance (qits-2489, which removed the project's Maintenance section of
qits-2317 and folded qits-2334's repository page into the repository) is its sidebar's last two
entries, keyed by the repository's name (`qits-ci-service`, never the application), no project
filter, every qits-maintenance read in the browser only.

`components/<repo>/depends-on` (`RepositoryDependsOnPage`) is what it depends on. It reads
`MAINTENANCE_REPOSITORY` (`getRepository`) only, again after `BUMP_EVENTS` naming the repository
(`namesRepository`, `core/maintenance/repository-maintenance.ts`: its payload's `repository`,
`repositoryName` or `repoName` is the name, or it names none by name), never on a timer; Refresh
reads it. The heading is the name, the status as a chip (any word, `repositoryStatusTone`), the
last scan and `message` as plain text; no Groups panel (every group is NONE or RETIRED since
qits-1133). Pins: Internal and External tables (`patterns/maintenance/pin-table/`, `pinTables`),
pending first by the service's `pending`, and REACTOR and UNRESOLVED pins in a collapsed
`<details>` with their count; under each table only its behind transitives (by `via`), captioned
with the total ("817 transitives, 11 behind"). No Recent bumps panel (qits-4336): its source,
qits-maintenance's bump table, is no longer written since bumps run as release requests. A 404 on
`getRepository` is "No repository <name> in the inventory." and nothing else; a 403 a refusal.
The pact (`show-repository-depends-on`) reads it in "a repository with pins and bumps" (`contract-javalib`), "a repository with nothing pinned"
(`contract-service`) and "no such repository" (`contract-unknown-service`, `getRepository` a 404
binding the status only).

`components/<repo>/dependents` (`RepositoryDependentsPage`) is who depends on it. Dependents:
`MAINTENANCE_REPOSITORY_DEPENDENTS` (`listRepositoryDependents`), one group per published artifact
(name, ecosystem, latest; `artifactGroups`), each dependent's repository linked, embedded version,
direct or transitive, current or behind (`currencyOf`), the behind ones first: a behind row is a
bump that dependent owes. Downstream: `MAINTENANCE_REPOSITORY_DOWNSTREAM`
(`getRepositoryDownstream`), depth, repository (linked), archetype and `via`, counted in the
caption, every row as the inventory gives it. Both are read once. Releases: the repository's id
from `PROJECT_REPOSITORY_PAGE` (an unknown name says so), its requests from
`REPOSITORY_RELEASE_REQUESTS` (`state=all`, as its Release requests page reads them, again after
`RELEASE_REQUEST_EVENTS` naming it), the newest ten RELEASED or FINALIZED with a version
(`releasedVersions`), each version opening its adoption page (`open-repository-adoption`); the
newest one's journey is read once (`MAINTENANCE_ADOPTION`) and said as "n of m downstream carry
<version>" (`adoptionSummary`). Each section has its own one-line empty text and Retry; a 403 on a
qits-maintenance read is a refusal; Refresh reads everything again. The pact
(`show-repository-dependents`) reads the dependents and downstream in the three repository states
above and the journey in "a release some consumers adopted".

Every repository name of an adopter or a dependent links that repository's Depends on through
`MaintenanceRepositoryLinks` (`core/maintenance/repository-links.ts`,
`open-repository-depends-on`).

There is no bump page (qits-4336): `components/<repo>/bumps/<bumpId>` (`RepositoryBumpPage`,
qits-2332) and its old address `maintenance/bumps/<bumpId>` (`BumpRedirectPage`) are gone with
the reads behind them (`getBump`, `listBumps`), because qits-maintenance's bump table is no longer
written; both addresses fall to the catch-all route.

`components/<repo>/adoption/<version>` (`RepositoryAdoptionPage`, qits-2333, the retired
frontend's `adoption/…`) is how far one release of the repository got downstream, a detail page
below Dependents (the sidebar keeps Dependents current; the trail names the repository's layer). One read, `MAINTENANCE_ADOPTION` (`getAdoptionByRelease`, `?repository=&version=`, no
project filter: the service traces the whole closure per request, so the page stitches nothing).
The header names the release and its packages (`ecosystem name`, comma-joined); the caption counts
the repositories downstream and those carrying it. The chart is a DAG drawn left to right by the
pure `adoptionChart` (`core/maintenance/adoption-chart.ts`, its own spec): one column per distinct
depth, one fixed 240x116 card per repository however many parents reach it, rows at the mean row
of the parents (ties by name), an edge only to a parent that is drawn, every depth-1 card off the
release; the edges come from the same arithmetic. `app-adoption-graph`
(`patterns/maintenance/adoption-graph/`, qits-5149) draws it on an `ngx-vflow` canvas for reading:
a drag pans, a pinch, Ctrl and the wheel or its buttons zoom, the wheel alone scrolls the page, and
no card moves or connects. A card's chip is ADOPTED (with `adoptedVersion` and when) or PENDING, quiet
and neutral, never an error. An adopter whose `repositoryStatus` is `OK` links its Depends on;
`ABSENT` says "absent". No adopter is "This release reached no repository."; no package a notice
that the service holds no bill of materials for it. A 403 is a refusal, else Retry. Staleness:
`ADOPTION_EVENTS` (`SCMRelease`, `SoftwareRelease`, `core/maintenance/adoption-events.ts`),
debounced 1 s; Refresh reads again. A release request's "Adoption of this release" leads here
(`open-release-adoption`, an in-app exit; `releaseLinks` gives it no `app`), in place of the
retired release train link. The pact reads it in "a repository with downstream components" (both
adopters PENDING, the fixed version 2026.905.1), "a release some consumers adopted" and "a release
nobody consumes" (from `@qits/maintenance-golden-masters` 2026.1119.183438 on). A release with no
package is no recording's: the plain spec derives it.

The old `projects/<slug>/maintenance/…` addresses are entry points (`qitsEntry`):
qits-maintenance-frontend's and the maintenance service webui's `DependenciesRedirect` hand off to
them. `maintenance`, `maintenance/dependencies` and `maintenance/artifacts` open the Components,
the query dropped (`replacedBy`: the listings they filtered are gone; the external-package
question is the Mirror package page's `PackageReleases`, the internal one the producing
repository's Dependents); `maintenance/repositories/<name>` opens `components/<name>/depends-on`
and `maintenance/adoption/<repository>/<version>` `components/<repository>/adoption/<version>`
(`movedTo`).

## Styling

Styling uses Tailwind (v4, set up in `src/styles.css` and `.postcssrc.json`): utility classes in
the templates, and no component `styles:` or `styleUrl` blocks. A component's own host styling goes
in `host: { class: '…' }`. Tailwind finds the classes in the inline templates by itself; a class
written as a string built at run time is not found, so write every class out in full.

**Colours come from the semantic tokens of `@qits/ui-components/theme.css` (qits-2085), imported
by `src/styles.css`, and only from them** (qits-2086): `bg-surface`, `text-fg-muted`, `border-line`,
`bg-accent-soft`, `text-danger`, … or `var(--color-surface)` where a utility cannot reach. The
library's README holds the token table, each with its light value, dark value and role; choose a
token by its role, not by its light value. Never a palette step (`bg-cinnabar-600`,
`text-gray-500`), `white` or `black`, a literal (`#fff`, `oklch(…)`), an app-local token or a
`dark:` variant: the tokens already switch with the scheme. A role no token names is added to
qits-ui-components-jslib, with a light and a dark value, never here. `qits/theme-colors` is
`error` in `eslint.config.mjs`; it does not read the global `src/styles.css` or a hex inside a plain
TS string, so keep those clean by hand. The one computed colour is `tagColour()`
(`ui/components/tag/tag-colour.ts`), a hashed hue written as `light-dark(…)`. The one `dark:` variant is the xterm terminal's box
(`ui/components/terminal-screen`), which stays dark in both schemes because xterm's ANSI palette
assumes a dark background.

**Light, dark or System** is the reader's choice, from the Theme radios (`app-theme-choices`) on
the project's Setup page, or in the sidebar below Network access with no project open (qits-2792;
the top bar's theme menu is gone) (`$core/appearance/theme-preference`, `localStorage` key `qits.appearance.theme`): it sets
`data-theme` on `<html>`, and System removes it so `prefers-color-scheme` decides. The inline
script in `src/index.html` applies a stored choice before the first paint; the server render is
always System. Code that paints for itself (the xterm terminal, mermaid) follows the scheme as it
changes. Every screenshot is taken, and frozen, in both schemes (`colorSchemes` in
`src/testing/browser/setup.ts`).

## Empty texts wait for the answer (qits-5076)

A list has no entries while it loads and after a failed load too, so its empty text ("No targets
are declared yet.") may only show once the read is `loaded`. Put `uiEmptyText`
(`ui/components/spinner/empty-text.ts`) on the text's element inside the list's `ui-spinner`: it is
invisible until then and keeps its place, so nothing moves. A list without a spinner of its own
gives its state, `[uiEmptyText]="state()"`. The lint rule `app/empty-text-waits`
(`scripts/eslint/empty-text-waits.mjs`, specs in `src/testing/empty-text-waits.spec.ts`) reports one
that does not wait; its comment says what it reads as an empty text and what it leaves alone. It
reads one component at a time: a list handed to a component that makes no read and has no spinner is
not checked there.

## Pact contracts (epics qits-546, qits-112)

This app is a consumer of several providers. What it relies on from each is written down as a Pact V4
file in a folder of that provider's, and published as a jar the provider verifies in its own gate:

| Provider                     | Store and pact spec                                                                                                                                   | Pact file                                                  | Golden masters                            |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------- |
| qits-projects-goservice      | `core/*/*.operations*.ts`, `core/work/*.store*.ts`                                                                                                    | `pacts/qits-landing-app_qits-projects-goservice.json`      | `@qits/projects-goservice-golden-masters` |
| qits-githost-goservice       | `core/loc/loc.operations*.ts`, `core/githost/raw-images.operations*.ts`, `core/code/code.operations*.ts`                                              | `pacts/qits-landing-app_qits-githost-goservice.json`       | `@qits/githost-golden-masters`            |
| qits-workspaces-goservice    | `core/workspaces/{workspaces,agents,agent-prompt,agent-actions,container-actions}.store*.ts`                                                          | `pacts/qits-landing-app_qits-workspaces-goservice.json`    | `@qits/workspaces-golden-masters`         |
| qits-workspace-daemon        | `core/workspaces/{agent-chat,agent-files,agent-sign-in,agent-plugins}.store*.ts`                                                                      | `pacts/qits-landing-app_qits-workspace-daemon.json`        | `@qits/workspace-daemon-golden-masters`   |
| qits-system-goservice        | `core/system/{targets,target-maintenance,swarm,swarm-service,leases,node-containers,node-images,node-volumes,node-networks,terminals}.operations*.ts` | `pacts/qits-landing-app_qits-system-goservice.json`        | `@qits/system-golden-masters`             |
| qits-artifacts-goservice     | `core/ui-builder/docs.operations*.ts`, `core/artifacts/artifacts.operations*.ts`                                                                      | `pacts/qits-landing-app_qits-artifacts-goservice.json`     | `@qits/artifacts-golden-masters`          |
| qits-network-access-service  | `core/network-access/peers.operations*.ts`                                                                                                            | `pacts/qits-landing-app_qits-network-access-service.json`  | `@qits/network-access-golden-masters`     |
| qits-observability-goservice | `core/observability/observability.operations*.ts`                                                                                                     | `pacts/qits-landing-app_qits-observability-goservice.json` | `@qits/observability-golden-masters`      |
| qits-deployments-service     | `core/deployments/deployments.operations*.ts`                                                                                                         | `pacts/qits-landing-app_qits-deployments-service.json`     | `@qits/deployments-golden-masters`        |
| qits-maintenance-service     | `core/maintenance/maintenance.operations*.ts`                                                                                                         | `pacts/qits-landing-app_qits-maintenance-service.json`     | `@qits/maintenance-golden-masters`        |
| qits-orchestrator-goservice  | `core/orchestrator/processes.operations*.ts`                                                                                                          | `pacts/qits-landing-app_qits-orchestrator-goservice.json`  | `@qits/orchestrator-golden-masters`       |
| qits-mirror-service          | `core/mirror/{upstreams,repositories,repository-packages}.operations*.ts`                                                                             | `pacts/qits-landing-app_qits-mirror-service.json`          | `@qits/mirror-golden-masters`             |
| qits-toggles-service         | `core/toggles/toggles.operations*.ts`                                                                                                                 | `pacts/qits-landing-app_qits-toggles-service.json`         | `@qits/toggles-golden-masters`            |
| qits-idp-service             | `core/idp/{user-subjects,device-links}.operations*.ts`                                                                                                | `pacts/qits-landing-app_qits-idp-service.json`             | `@qits/idp-golden-masters`                |
| qits-release-service         | `core/release/*.operations*.ts`, `core/release-requests/*.operations*.ts`                                                                             | `pacts/qits-landing-app_qits-release-service.json`         | `@qits/release-golden-masters`            |
| nodes-control-goservice      | `core/nodes/nodes.operations*.ts`                                                                                                                     | `pacts/qits-landing-app_nodes-control-goservice.json`      | `src/testing/foreign/` (a copy)           |

nodes-control is a service of another project. A repository of the project `qits` names no package of
another project in `package.json` or `pnpm-lock.yaml` (qits-5163), so its golden masters are a
committed copy, read by path; `src/testing/foreign/README.md` names the release they come from and
how to refresh them. The provider still verifies the pact in its own releases.

The app names a repository to qits-githost as a person does (qits-4946): the project's slug, and the
name as `{repoId}` with `?project=<slug>` (`githostAddress`, `core/repositories/repository-ref.ts`; its
`RepositoryRef` is the key of every join, its `sameRepository` the `equal` of every computed one). It
matches the githost's events by `repoName` and `projectId` (the slug) together, else by `repoId`
(`namesRepository`). An agent is matched to its item by `entityId`, the item's qualified id (qits-4912);
one without it (dispatched while qits-projects was away) is matched to no item, and is still shown by its slot.

The githost pact has one interaction per kind of list a card meets, each from its own provider
state: a repository counted (the card's language table), one counted at an older commit (`STALE`,
shown like a counted one), one never counted (`PENDING`, left out; "Counting lines…" when nothing
is counted), one without a commit ("No lines yet"), and a mix of counted and never counted. One the
git host cannot read (`UNREADABLE`, qits-4766) adds its last count, if any, and every view says so:
the tile `loc: unreadable`, the language table a line below its rows. A row counts for the repository
its `projectSlug` and `repository` name (`linesByRepository`, qits-4946), never by the name alone: two
projects may each have a repository of one name ("two projects with a repository of the same name"). The
card shows CODE languages only; data (JSON, YAML, …) and docs (Markdown) are left out. The plain and
screenshot specs cover the same cases from the same golden masters.

A changed image (png, jpg, jpeg, gif, webp; not SVG) on a release request's Changes tab or in an
opened commit shows as the image, before and after (`ui-image-diff`, qits-734), instead of its text
diff: `RawImages` (`core/githost/raw-images.ts`, a root service of `qitsResource`s over `RAW_FILE`,
qits-2146) reads qits-githost's `getRaw` through the generated client
as a Blob (so it carries the cookie or the dev bearer), at full commit shas: the fold's `base` and
`mergedSha`, a pin's two shas in the sibling (by its `repositoryName`, a repository of the request's project; none is read when it is null), a commit's `parent` and itself. Its
pact interaction (`raw-images.operations.pact.spec.ts`, state `a repository with an image on main, asked for by its name`)
binds the status and an `image/png` body, not the bytes. Each githost pact spec owns its
operations' part of the file (`assertPactPart`).

`ui-image-diff` compares a two-sided change itself (qits-3407), all inside the component: one row
above the images states pixel size and byte size as before → after, and four tabs open once both
sides have loaded, first on Side by side. The next image in the same place keeps the chosen tab once it
has loaded (qits-5227); nothing else remembers it. Delta decodes both Blobs on a canvas
(`image-rasters.ts`, `ImageRasters`, which a jsdom spec replaces) only when first opened, and
compares them exactly in the pure `image-delta.ts` (different sizes anchored top left, a pixel only
one side covers differs; not offered above 16 MP); the differing pixels are a mask PNG drawn as a
CSS mask over `bg-danger`, so the highlight follows the scheme. Overlay's divider is a
`role="slider"` dragged by pointer (with capture) or moved by keys. Metadata reads a PNG's IHDR
(`image-metadata.ts`) and shows blob ids only when a caller passes `ids` (neither call site does yet).

A changed frozen page (`.baselines/….html.ref`, qits-5501) shows in the same viewer, in both places.
`ChangedPictures` (`core/githost/changed-pictures.ts`) hands both views their sides: an image as
`RawImages` has it, a page with the fonts it names put into it by value, each read through its own
reference at the same commit. `ui-page-frame` draws it in an `<iframe sandbox="allow-same-origin">`,
never with `allow-scripts`, inert, in the window its file name says (`phone`, `tablet`, `desktop`,
else 800 x 600), as tall as the page and scaled to its column. Delta draws both documents to pixels as
SVG images (`ImageRasters.draw`; a browser that refuses says they could not be compared). A page has a
fifth tab, HTML: the markup's line diff, made here (`line-diff.ts`, a line per tag), as git holds only
the digests. The references of `manifest.json` and the fonts keep their text diff.

A manifest a dependency bump in the fold moved (qits-2913) shows on the Changes tab as what the
bump moved, instead of its text diff: `app-release-changes` reads qits-release's
`listReleaseRequestDependencyChanges` once per fold (`RELEASE_DEPENDENCY_CHANGES` in
`changes.operations.ts`, interaction `show-release-request-dependencies`), and when the chosen path
is the `manifestPath` of one or more dependencies it draws `app-release-dependency-changes`
(`patterns/release-requests/release-dependency-changes/`): per dependency its name, `from → to`
and upstream repository, and the versions the upstream released in between, as text
(qits-release answers names alone, no request or ticket to link, qits-5158); an external dependency
(no upstream repository) shows only its two versions.
"Show the text diff" and "Show the dependency changes" switch between that view and the diff
(the first is the outcome `show-dependency-text-diff`). A
`pom.xml` or `package.json` waits for the read before its diff is asked for; an empty answer's
`detail` (no bump, qits-maintenance not answering) shows above the diff, and a failed read leaves
the diff as it was. The pact binds state `a release request carrying a dependency bump` of
`releaseGoldenMasters`.

- **Pacts name both sides by repository name**, never by application name, so a component's
  frontend and backend stay distinct: consumer `qits-landing-app`, provider
  `qits-projects-goservice`, file `pacts/<consumer>_<provider>.json`. The same names go into
  `comments.references` (`qits-call.app`, `qits-trigger.app`).
- **Stores and operations are the only users of a generated client.** A guard or component asks a
  store, or reads a `qitsOperation` through `qitsResource` (below); it never calls `src/app/api/`
  itself. So the pact specs next to the stores and the operations files are the whole of what this
  app relies on from that provider: `src/app/core/projects/projects.store.pact.spec.ts`.
- **Reading through resources (qits-2143, the pilot).** `@qits/angular`'s `qitsResource` reads one
  backend operation per signal, declared once in a `core/<domain>/<x>.operations.ts`
  (`qitsOperation`: provider, operationId, method, the client function and its `consumes` from the
  `*.consumes.ts` beside it), with its own `<x>.operations.pact.spec.ts` (`addGoldenInteraction`
  with the operation's `operationId` and `consumes`; the provider as a literal, which
  `qits/pact-names` can read, checked against the operation's). The Agents page was the pilot
  (qits-2143); qits-2146 then moved every route over, group by group. Data the shell or several
  routes share is one `qitsResource` in a root service in `core/<domain>/` (`SelectedProject`,
  `ProjectReleaseRequests`, `ActiveAgents`), never a store. Both rules now hold for all of
  `src/app/**/*.ts`: `eslint.config.mjs`'s `dataMarks()` turns on `qits/reads-through-resources`
  app-wide, and `qits/data-through-fields` for every component, whose templates carry the data
  marks (`QitsEntityList`, `QitsEntity`, `QitsField`). What a component shows of a shared service
  is data the rule cannot trace, so the shell marks it with plain attributes (`sourceMark`,
  `itemMark`; the project crumb's `CrumbMarks`), and the agents menu takes the service's resource as an
  input. A
  resource's `refreshOn` needs `QITS_DOMAIN_EVENTS`, which `app.config.ts` provides as
  `VisibleDomainEvents` (`DomainEvents` held while the tab is hidden, qits-5108) and the browser
  specs' `provideAppRoute()` as `DomainEvents`. A loading resource is a pending task, so
  `openRoute`'s `settled()` stops waiting for stability while a request is open.
  **A read again that fails** keeps the older answer, and the shell's one toast says so
  (`app-stale-note` over the library's `QitsStaleReads`, qits-5567), with its time, why, and Retry. A
  page does nothing for it. One that says it itself (reads `reloadError()` and shows it) makes the read
  with `showsReloadError: true`, or both would say it. `app/failed-read-says-so`
  (`scripts/eslint/`) reports such a read whose file never reads `reloadError()`, and a direct
  `const { data } = await OPERATION.fetch(…)`, which drops its error.
  Group 2 (the repositories routes) adds what a store kept by key: `ResourceFamily`
  (`core/resources/resource-family.ts`) makes one `qitsResource` per key on demand (a docs site's
  versions, one file of a bundle), outside a reactive context, in a root service (`ContractsCatalog`,
  `RoutesBundles`, `ContractsBundles`, `LinesOfCode`). A page over a published docs file
  (`getDocsFile`) marks its source, each entry by its key in the file, and each value as its field or
  derived paths, as plain attributes (`CONTRACTS_MARKS`, `BUILDER_MARKS`). Plain specs of a page over
  those services run the root effects that start the next read (`TestBed.tick()`), and do not wait
  for `whenStable()` while a read is still open.
  Group 3 (ideas, desk, events, observability) reads in the components themselves: the idea pages
  over `ideas.operations.ts`, the Desk over `desk.operations.ts` (`DESK_TRIGGER_MESSAGES`), its open
  issues over `work.operations.ts` (`OPEN_ISSUES`, each issue's `WORK_ITEM` in
  `app-issue-description`, writing through `ADD_WORK_COMMENT` and `MOVE_WORK`). A write's
  refusal is its `QitsApiError` (status and body) read by the domain's refusal helper.
  Group 4 (the agent and workspace routes) reads in the components too, over
  `core/workspaces/*.operations.ts`, one operations file (and pact spec) per former store. What a
  layout and its child routes share lives as long as the layout, not in a root service: the agent
  layout reads the agent and provides itself as `OPEN_AGENT`, which the Chat, Files and Terminal tabs
  inject. A pattern that shows a page's read takes the resource as an input (`app-container-actions`'
  `hosted`, `app-sign-in-notice`'s `report`). Reads made on a press rather than shown on arrival (a
  gitignored stub opened, an ignore file read when its list turns on) call the operation's `fetch`.
  Group 5 (the release request routes) reads in the components over `release-request.operations.ts`,
  `changes.operations.ts`, `ci.operations.ts`, `targets.operations.ts` and
  `raw-images.operations.ts`. The request's page reads the request and every read after it itself,
  addressed by primitive `computed`s so a refresh that keeps the fold reads nothing else again, and
  provides itself as `OPEN_RELEASE_REQUEST`, whose `put` shows the request a pattern's
  `qitsMutation` answered (`release-request-writes.ts` builds the writes' params and reads their
  outcomes). The shell hands the lightning menu `ProjectReleaseRequests`' resource; the Release
  Requests page reads it from the service and draws each row as `li[app-release-request-row]`, a
  pattern whose input is the client's entry, so its marks are traced. A pin's expansion and a run's
  full reports are a `ResourceFamily` in the component; changed images a root `RawImages`. Inside
  an `@for` over a helper's rows, the rule reads each row as an entity root, so a mark over values a
  helper computes is a class constant (`marks.x`), which the rule trusts.
  Group 6 (the work routes, the last) leaves no store that calls a client. The open project's work
  is `SelectedWork`'s root `qitsResource` over `PROJECT_WORK` (`project-work.operations.ts`), read
  once a work page `want()`s it (`OpenProjectWaits` reads what it holds without asking); the moves
  and the Acceptance list's delayed finishes are `WorkMoves` (root, `qitsMutation` over
  `MOVE_WORK`, the pending finishes UI state in `PendingFinishes`), which write
  the answered status into that read (`put`). The wrapper closings, the archetype registry and the
  open workspaces and ACTIVE agents are root services too (`WrapperClosings`, `Archetypes`,
  `WorkspaceActivity`), each read once wanted. A root resource whose events matter only while a page
  shows it is followed by that page (`followTransitions`, `follow`: `refreshOn` from
  `core/events/` calling `owedReload`, which reads once more after a read still on its way),
  not by its own `refreshOn`, which would subscribe for the app's life. The work item page reads
  the item, its thread and its dossier itself (`work-detail.operations.ts`) and hands each read to
  the body's patterns, which mark what they show; the Schedule tab's criteria are a root
  `ResourceFamily` (`WorkCriteriaReads`). The board's cards draw `WorkNode`s of `SelectedWork`'s
  graph, which the rule does not trace, so they write their marks as plain attributes
  (`core/work/work-marks.ts`: `data-qits-source` `PROJECT_WORK`, `data-qits-item` by id, each value
  its `data-qits-field` or `data-qits-derived`), as the shell does.
- **The pact binds only what the app reads, and the compiler keeps it honest.** The golden master
  holds qits-projects' whole answer. `src/app/core/projects/projects.consumes.ts` lists, per call,
  the body paths the store reads (`as const`). The store wraps every client call in
  `consume(call, LIST)` (from `@qits/angular`), so its `data` is typed to those paths only: reading any other field, in the
  store or a template, fails the build. The pact spec passes the same lists as `consumes`, so the
  pact holds exactly those fields. To read another field, add it to the list; the pact changes
  with it. An empty list (`SESSION_CHECK`, and every error answer) binds the status only.
- **The pact spec uses `@pact-foundation/pact` (PactV4).** Each test drives one store method against
  the pact mock server, through a real `HttpClient` (`withFetch()`), and checks what the store made
  of the answer. The mock server answers with qits-projects' golden master and fails the test when
  the store's request does not match.
- **Answers come from the golden masters, never from a hand-written body.**
  `@qits/projects-goservice-golden-masters` is a devDependency, so qits-maintenance bumps it.
  `src/testing/golden-masters.ts` reads it. Plain specs (`projects.store.spec.ts`, `app.spec.ts`,
  `session.guard.spec.ts`) keep `HttpTestingController` and `flush(goldenMaster(...))`. A spec that
  needs a different answer derives it from a golden master and says how in a comment.
- **The generic part lives in `@qits/angular`**: `consume` and `Consumed` in the main entry, and
  the golden-master reader, `addGoldenInteraction` (with its required `consumes`) and
  `assertPactFile` in `@qits/angular/testing`. `src/testing/golden-masters.ts` only binds them to
  `@qits/projects-goservice-golden-masters`.
- **ESLint enforces the layout**: `eslint.config.mjs` turns on `@qits/angular/eslint`'s
  `recommended` rules (generated clients only in stores, every client call wrapped in `consume`,
  a pact spec beside every store, pact names are repository names). `pnpm run lint` runs prettier
  and ESLint, and the release check runs `pnpm run lint`.
- **Matchers come from the index's `frozen` lists**, never from a value's shape: `frozen.ids` a uuid
  regex, `frozen.instants` an ISO-8601 regex, every other leaf a type match, a recorded `null` exact
  `null`. `frozen.listFilteredTo` is "at least the recorded count"; every other array is "exactly
  the recorded count". Pact has no "type or null", so an array whose elements differ in which
  fields are null (repositories: the PROJECT one has no `component`) becomes `arrayContaining` with
  one variant per shape.
- **The interaction catalog is `src/app/interactions.ts`.** Every UI interaction that calls a
  backend has a stable slug there. `qits-trigger.interaction` names it, and a slug that is not in
  the catalog does not compile. Never reuse a slug for a different interaction.
- **Provider state params**: an id in the request path is a provider-state expression
  (`${projectId}`), but only when the path has a `{param}`. On a parameterless path pact-jvm
  resolves the expression to a path that misses the route.

### Keeping the committed pact current

The pact spec writes to a fresh temporary directory (pact-js merges into an existing file, which
would keep an interaction no test makes anymore). `afterAll` compares the result with the committed
file, ignoring `metadata` (library versions) and interaction order, and fails on any other
difference. If the change is intended, regenerate the file in the same change:

    QITS_GOLDEN_UPDATE=true pnpm test

The QA step runs `pnpm test`, so a stale committed pact fails the release request. `pacts/` is in
`.prettierignore` because pact-js owns its layout.

The lockfile holds the pact native core for glibc (workstations) and musl (the `node:24-alpine` CI
image). Keep both when you update `@pact-foundation/pact`.

### Which routes an interaction happens on (qits-1946)

Every interaction names the routes its call happens on, as `comments.references.qits-trigger.route`
(the matched route patterns, `projects/:slug/repositories`, sorted and joined with `, `). They come
from the route ledger `src/testing/browser/routes.json`, which the browser run writes: the
golden-master guard notes which recorded answer each page spec (`*.page.browser.spec.ts`, which opens the
app's routes at the page's URL; a layout spec's or a pattern spec's routes are not kept) showed on which route, and `setup.ts` sends that to
the `goldenMasterRoutes` command after each spec file, which rewrites the spec's section.
`src/testing/golden-masters.ts` hands the ledger to `addGoldenInteraction` (`useRouteLookup`). `npm
run test:browser` rewrites the ledger, and so does the screenshot-baselines automation, which
commits it beside the baseline references (`.baselines/`). The ledger itself stays committed. A changed page spec or route changes the ledger, and a changed
ledger changes the pacts: regenerate them in the branch (`QITS_GOLDEN_UPDATE=true pnpm test`),
because golden-recordings re-runs only when a golden-master pin moves. A run filtered to some tests
(`-t`, `.only`) replaces a spec's section with what those tests showed, so run whole spec files
before keeping a ledger change.

A page that answers no backend request has no section. Never edit
the ledger by hand: QA re-runs the browser suite and fails a ledger that differs from what it writes
as stale `screenshot-baselines`, and the pact specs fail a pact whose routes differ from the ledger.
Either is fixed by running the generator, not by editing its output: `qits release-request
regenerate --kind screenshot-baselines` for the ledger, `QITS_GOLDEN_UPDATE=true pnpm test` for the
pacts.

The screenshot freezes `src/testing/browser/freezes/` are written by the same browser run (ticket
qits-1947): `freezeScreenshots({ routes })` in `setup.ts` and
`screenshotReferences({ freezes: true })` in `vitest-browser.config.ts` keep every passing
screenshot as an HTML file (the element, its CSS, the route and the recorded answers its test
showed) under the spec's path, and `manifest.json` names the route tree, every freeze and the
freezes of each route (page specs only, as in the ledger). It may store repeated `records`,
`triggers` and `dataMarks` lists once, in a top-level `shared` that a freeze indexes (qits-5383).
They are gitignored working-tree files since qits-3013: `pnpm run test:browser` rewrites them, and
the screenshot-baselines automation uploads them and commits their references under `.baselines/`.
A changed page, component or style changes its freezes: QA
fails a freeze that differs from what the run writes as stale `screenshot-baselines`. Never edit a
freeze or its reference by hand; run `qits release-request regenerate --kind screenshot-baselines`.

The UI builder (qits-1951, `projects/<slug>/components/<repo>/ui-builder`, linked from the cards
of FRONTEND and APP repositories; its Routes, Entities and Outcomes in the shell's sidebar since
qits-2493, see the repository sidebar above) reads a frontend's published freezes back through
`RoutesBundles` (`core/ui-builder/routes-bundles.ts`, `qitsResource`s over `docs.operations.ts`): the `@routes/` site whose newest version's
`git.repository.name` is the repository, its `manifest.json` (`asManifest` expands its `shared`
lists, qits-5383), and a freeze's HTML and the bundle's
`assets/*` on demand. The site and the file path go out as the generated client encodes them, each
one segment (`%40routes%2Fqits-landing`, `work%2Fboard-desktop-light.html`), which the docs store
reads (qits-2409; the `literalDocsPaths` rewrite is gone), and the specs expect that spelling. A freeze is drawn in `<iframe sandbox="allow-same-origin" [srcdoc]>`, never with
`allow-scripts`, its asset references inlined as `data:` URLs. The pact binds `getDocsFile` by media
type only; a path from a provider state matches any path its encoding leaves unchanged, and only the
encoded path when encoding changes it (`@qits/angular` 2026.1121.214147), so its spec makes one docs read per test
(`docs.operations.pact.spec.ts`, one part per reader).

An app that opts in to offline shots (qits-2153, `freezeScreenshots({ offline: true })` in its own
`vitest-browser.config.ts`) publishes a manifest with `offline: true` and a `connectivity` on each
freeze: the `network` it was shot on (`ONLINE` or `OFFLINE`), its `outbox` (each queued mutation's
`operation`, `state` PENDING / SENDING / CONFLICT / FAILED, `recordId` and, on a conflict, the
server's `currentVersion`), and the reads it answered from the cache (`cached`, with `cachedAt`).
`asManifest` keeps them typed (`FreezeConnectivity`); a malformed `connectivity` reads as absent and a
malformed outbox or cached entry is dropped. The builder then shows an **Online / Offline** switch
beside Light / Dark, only for such a bundle (this app's own has none): it narrows the route's state
tabs to the freezes shot on that network (`stateNetwork`; a freeze without `connectivity` is ONLINE),
is Online by default, follows the network of a state the URL or a tab opens, opens the other
network's first state when switched, is disabled for a network the route has no state on, and is
carried in the URL as `network=offline` while Offline only. A data mark whose `source` the shown
freeze answered from the cache says **from cache, as of** `<instant>` (`formatInstant`) in Selected
data, on the line above the frame while its data is highlighted, and in the tooltips of its
highlight buttons (◎ and the item's marks). A freeze with an outbox lists it, oldest first, in a
**Sync** section above Calls and states: the entry's state as a chip, its mutation (the call row's
popover when the freeze records it, else its provider's contracts in qits-docs), its record and,
on a conflict, the server's version. No qits-artifacts recording holds an offline bundle, so plain
specs cover it with a hand-built manifest; the browser specs' bundles have no `connectivity` and draw
as before.

The builder's entities (qits-1950) come from the services' entity maps through `ContractsCatalog`
(`core/ui-builder/contracts-catalog.ts`): every `@contracts/` site whose newest version's
`git.repository.name` is in the page's scope, its `entities.json` (a 404 is "No entity map
published", not an error). `joinEntities` (`entity-map.ts`) matches the manifest's records on
(provider, operationId) to the maps' operations and derives each verb from method and path; only
`domain` entities are shown. Its part of the docs pact spec owns the docs operations' interactions
for `show-ui-builder-entities` only (`assertPactPart` by interaction), the routes part the rest.

The builder marks what it shows of the docs files it reads (qits-2220, `builder-marks.ts`, plain
attributes as on the contracts pages): the manifest's routes by `fullPath` (tree rows, the Outcomes
tab, the path heading; a row's state count derived from `freezes`, its ◆ from `outcomes`),
each state tab's freeze by `file` (`name`, the chip's `kind`), and each entity of `entities.json` by
`entity` (the Entities tab, the entity aside, the route's entities); a count over a file is derived
from its top-level key (`routes`, `entities`). The frame, the switches, Selected data, the outcome
rows and the chrome of call and Sync rows render marks or recorded answers and carry none. Its own
freezes therefore read `getDocsFile` in several states: `recordFor` pins an itemless mark to the
one answer holding the top-level key of each of its paths, and each call row lists (and its ◎
outlines) only the marks pinned to its record, plus those pinned to none.

A pick looks below a link stretched over the clicked place (`elementAt`, qits-4747: an element hit
outside its own boxes). A read recorded in several states is pinned first by the request it answered:
a freeze's record names its GET `paths`, and the one naming the item around the mark is it (each
project card's own work read). Inside another read's item (`itemAround`) a path is read from the
whole answer. A long list or object shows its size and opens to its JSON (`valueAt`'s `long`,
qits-4765). The highlight lies inside an element where a clipping ancestor would cut it
(`cutsHighlight`).

Every data mark in the frame is outlined before anything is picked (qits-4780,
`core/ui-builder/frame-wireframe.ts`, in the same `<style data-qits-builder>` as the highlight): a
list dashed, an item solid, a field or derived value dotted, with a legend in the same lines beside
the Original | Pitched tabs. While Pick data is on, a mouse move marks the one element a click would
pick (`data-qits-builder-hover`, found as the click finds it, not by `:hover`). The highlight's
`!important` wins over the wireframe. With the pitch diff on, only the hovered mark is outlined and
the legend is hidden. An attribute the builder writes into the frame must start with
`data-qits-builder`: the diff leaves those out.

The builder's Agent action (qits-2157) opens `app-agent-dialog` (`patterns/agents/agent-dialog/`),
a native `<dialog>` for the `ui-builder` named agent (qits-2154; one for all projects, as the desk is,
qits-5404: every project's doors answer it): its state from
`NAMED_AGENTS` (`core/named-agents/`, qits-projects' `listAgents`, read again after a
`NamedAgentStateChanged` of that `agentName`, whose own state and command show at once; the event's
project is always `qits`, so never narrow by it), its terminal at
the agent's own door of qits-workspaces, by its `agentId` (`agentTerminalSocketUrl`,
`TerminalSocket`; closing only detaches; an agent without one has no terminal), and a prompt field posting `PROMPT_NAMED_AGENT` with the `<opened-context>` block of
qits-2156 before the text (`openedContext`, `core/ui-builder/opened-context.ts`, pinned byte for byte
by its spec). Typing in the terminal carries no context: only the prompt door can prefix it.

The agent's pitches (qits-2158, the doors of qits-2155) show on **Original | Pitched** tabs above the
frame: page-local signals, back to Original (diff off) whenever `freeze().file` changes. Pitched reads
`PITCHES` (`core/ui-builder/pitches.operations.ts`, qits-projects' `listPitches` by `?project=` only,
as recorded) and narrows it client-side (`screenshotPitches`, `pitches.ts`) to the open repository
(by id once `PROJECT_REPOSITORIES` names it, else by `repositoryName`) and `screenshot ===
freeze().file`, unarchived, newest `updatedAt` first; the shown pitch stays shown when a newer one
arrives. Its versions come from `PITCH` (newest first, `formatInstant`), its HTML from
`PITCH_VERSION`, the newest as `latest` (the one path the pact binds), an older one by number. The
HTML is unsanitised: it goes through the same `bypassSecurityTrustHtml` → `[srcdoc]` of the same
`sandbox="allow-same-origin"` frame (both copies, same `(load)` → `frameLoaded`), never
`allow-scripts`, never `innerHTML`, so highlights, Pick data (still the freeze's records) and link
holding work on it. `PitchChanged` of the project, repository and screenshot reads the list again; of
the shown pitch its versions; `VERSION_ADDED` its `latest` HTML only while the person is on the
newest. "Pitched against manifest <v>; …" shows when `manifestVersion` differs from the bundle's.
The **Diff** toggle (`pitch-diff.ts`) parses the original freeze with `DOMParser`, marks the frame's
elements `data-qits-builder-diff` and injects `<style data-qits-builder-diff-style>` beside the
highlight style (`drawDiff`, after each load and on each flip), and lists what the pitch removed.
No recording pitches a screenshot of `@routes/qits-landing`, so the browser spec shows only the
empty Pitched tab; a drawn pitch and its diff are the plain spec's (the recording moved onto the
spec's screenshot).

A service's contracts bundle has pages of its own (qits-1994): `projects/<slug>/components/<repo>/contracts`
(its provider states, filtered by name), `contracts/<state slug>` (params, dependencies, each operation
with its recorded response), `entities` (its `entities.json` by marking) and `entities/<class name>`
(DTOs and operations with their link kinds, the states recording each operation). The bundle is the
`@contracts/` site whose newest version names the repository (`ContractsCatalog`'s catalog and maps);
`ContractsBundles` (`core/contracts/contracts-bundles.ts`) reads its `golden-masters/index.json` and
each recorded response, one `qitsResource` per file, shared with the call popover. Links to them come from
`core/contracts/contracts-links.ts`. No qits-artifacts recording holds an index, so the loaded
contracts pages are covered by plain specs answering with qits-projects' own published index
(`projectsGoldenIndex()`); their browser specs show the bundle with its index refused.

A bundle may publish no `golden-masters/` at all (a consumer-only service, qits-3877): its index
answers 404, which `ContractsBundles.indexRead` reports as `none` and every reader takes as an
index listing no state (`heldIndex`, `NO_STATES` in `contracts-view.ts`; the call popover and the
UI builder already treat anything unloaded as no states), never as an error and never read again. A
failed index read is any other error status. The excluded outbound calls (qits-3877) are the
frame's third tab, `contracts/excluded` (`ExcludedCallsPage`, routed before `contracts/:state`,
`section="excluded"` keeps the Contracts tab from being current there): the guard's report
`excluded-calls.json` (`readExcluded`, `asExcludedReport`: call site, places, kind, reason, count,
stale ones last) and `contracts.json`'s `excluded` block (`readSummary`, `asExcludedSummary`: the
call-site count and the mirror's left-out provider operations, `*` as "all operations"), both in
`core/contracts/excluded-calls.ts`. A 404 on either is `none`. The contracts list and the excluded
calls page hand the frame `excludedCount` (call sites plus mirror rows), shown as a count on the
tab when above zero. Their recordings are qits-artifacts-goservice's
(`@qits/artifacts-goservice-golden-masters`), read through `artifactsGoldenMasters` only for the
states the older `@qits/artifacts-golden-masters` does not record (`stateByState`).

The two entities pages draw a graph of tables (qits-5221), read from the bundle's
`database/index.json` (`asDatabaseIndex`, `core/contracts/database-diagram.ts`) and the
`database/<file>.md` of a unit, whose fenced `erDiagram` text `parseErDiagram`
(`core/contracts/er-diagram.ts`) reads into tables, columns and relations. It knows the form
`qits database diagram` writes and skips any other line. Both pages read every unit
(`ContractsBundles.readUnits`). Which entity a table stores is what the diagram's comment and
`entities.json` say (`tableEntities`: the class, else the table's name), never the index: its
`entities` list is `null` in many published bundles, which stay as they are. The entity page draws
its entity's table, from the unit that shows it, among the ones a foreign key joins it to; the
entities page draws every unit and narrows it by the URL's `table`,
`steps` and `marking` (`narrowTables`; the marking is the entity map's, the diagram file knows only
`service`). `<ui-entity-graph>` (`ui/components/entity-graph/`) draws both on an `ngx-vflow` canvas
for reading. `entity-layout.ts` computes every place from the cards' rows; nothing is measured but
the canvas's width. Tables stand in columns by their distance from a middle table, shared between its
two sides by height, whichever way the foreign keys point (`sharedSides`, one rule for both pages).
On a phone there are two columns: what is further out stands in the second as well. The first view
always shows the drawing's whole width. Lines run in the channels between columns, each on a track of its own. No card overlaps another, no line runs
over a card or along another line: `entity-layout.spec.ts` holds that for each table of the real
files in `src/testing/database/` (copies of services' `docs/database/`, never edited), and for each
narrowing. A row's height is in the layout and in the template: change both. A card without an
entity page has a dashed border and no link. A 404 on the index, no unit showing the entity or a
file that draws no table is a sentence, never the file's text; a unit that
cannot be read leaves the others as they are. No qits-artifacts recording holds a bundle's `database/` files yet: the pact binds the index as the JSON `entities.json` read and the
diagram as the docs store's Markdown answer (`a repository with published changelogs`), and the
browser specs answer them with the real files (`testing/browser/database-files.ts`).
A test's bundle file is a copy of a published one, not made up in the shape the code expects.

Every release publishes the freezes as the docs site `@routes/qits-landing` (ticket qits-1948,
`contracts.routes` in `.config/qits/release.yml`), only when they changed: the release step hashes
the directory and prints `unchanged since <version>` when the newest version holds the same
content. The release pulls the freezes from the blob store first (they are not in git), so the tree
it hashes and publishes is the one the references at the tag name. QA never publishes them. The docs frontend lists the site under Routes.

### Publishing: only when the pact changed

Every pact sits flat in `pacts/`, named `<consumer>_<provider>.json` by repository name.
`release.yml` declares one `contracts.pacts` entry per provider, keyed by the provider's repository
name (`qits-projects-goservice: { packages: [maven] }`), and carries no `release:` override — the `app`
archetype's release step runs as is. qits-ci packs only `pacts/*_<provider>.json` into that
provider's jar (at `pacts/<file>` on the classpath), names it by the two repository names
(`eu.wohlben.qits:qits-landing-app-pacts-qits-projects-goservice`, `…-pacts-qits-githost-goservice`) and
publishes it only when those files changed. So a change to one pact does not republish, and bump,
the other provider's jar. There is no
repository-side gate, jar builder or PUT sequence left to maintain: `.config/qits/pacts.sh`,
`.config/qits/pacts-jar.mjs` and `.config/qits/published-tree-changed.sh` are gone.

## Screenshot tests (`*.browser.spec.ts`)

Components are also tested in a real browser (Chromium, through Playwright and Vitest browser mode),
and each test compares a screenshot with a committed reference. `pnpm run test:browser` runs them;
`pnpm test` (jsdom) leaves them out. The release check runs `pnpm run --if-present test:browser` in a
step image that has Chromium, so a changed pixel fails the release request.

- **The backend answers are the providers' golden masters, and nothing else**, in every
  screenshot spec except the dumb components' (`src/app/ui/`, synthetic inputs). The reader uses
  `node:fs`, so it runs on the Node side: `vitest-browser.config.ts` gives the browser a
  `goldenMaster` command, which reads only a (state, operation) the committed pact uses
  (`pactedGoldenMasters`), so the provider verifies every body a screenshot shows. A spec calls
  `goldenMaster(state, operationId, provider?)` from `src/testing/browser/golden-master.ts`
  (provider `qits-projects` unless named), which registers the body as a frozen recording, and
  `flush(...)`es it, or a part of it, as it is. `guardGoldenMasters()` (`setup.ts`) fails a 2xx
  answer that is not a recording; an error answer is only a status and may carry anything. No
  `useValue` for a store or a `$core` token (only `EVENT_SOURCE`, a transport seam, and
  `WIREGUARD_KEYS`, the browser's key maker), no
  `patchState`, no copies or spreads (lint `qits/browser-spec-data-from-golden-masters`). A case
  no recording holds gets a new provider state in the provider and a pact interaction here. The
  release requests are the exception (qits-5158): qits-release records no conflicted, frozen,
  obsolete or released-with-artifacts request, so `src/testing/browser/release-requests.ts` makes
  those from a recorded, pacted answer with fields typed by the contract changed, and registers them
  as recordings of the operation they answer (an empty list under no state). The lint names its functions
  (`RELEASE_REQUEST_ANSWERS`, `eslint.config.mjs`); a case goes once qits-release records it. One
  reader is not gated by a pact (qits-2044): `qits-idp`, whose `issueToken` answer the sign-in
  callback's spec gives `@qits/angular`'s `QitsTokens` through `QITS_SIGN_IN_FETCH`; the swap is the
  library's, not a store's, and qits-idp records no code issued to this app's client. The
  two providers' frozen ids are unrelated, so the card spec puts qits-githost's recorded entries
  under the project's recorded repository ids and says so.
- **A page is shown as a person sees it**, inside the shell and every layout above it (qits-1997).
  A page or layout spec (`*.page.browser.spec.ts`, `*.layout.browser.spec.ts`) opens its page
  through the app's own route tree, never a route list of its own: `provideAppRoute()` from
  `src/testing/browser/app-route.ts` in `TestBed.configureTestingModule` (the real `routes` of
  `app.routes.ts`, `HttpTestingController`, every generated client, fixed platform origins, an
  `EVENT_SOURCE` that never connects, and a `QitsSession` that is signed in, so
  `qitsSignedInGuard` passes), the spec's own providers after it; then `openRoute(url, reads?)`,
  which navigates to the page's URL and answers the frame's reads from golden masters by URL: the
  project list (`'a project exists'`), the open project's release requests (`'none'`, a list
  of `release-requests.ts`), the ACTIVE agents (the recorded empty list, "a work item with no
  workspaces": the agents menu shows its icon alone, and open "No active agents"; qits-2719)
  and the open workspaces (`WorkLayout`). A page that reads one of them too gets the same
  answer as the frame (the page's request and the frame's may be two; the helper answers every one
  for that URL): `reads` names the state, or `'unanswered'` leaves them all to the spec, which
  answers each (`http.match`) and calls `settled()` after so the reads that follow it are answered too. The spec
  answers only its page's own reads. It screenshots `frame` (the shell's host) and scopes its
  assertions to `page` (the routed page). The shell is shown in one settled state, menus closed,
  but for one rule (qits-2225): the outcome check judges the shell's triggers per page route, so
  each project page's spec calls `shootShellMenus(opened, name)` (`src/testing/browser/
shell-menus.ts`) once, which shoots the page with each shell menu (the top bar's, and the
  sidebar's agents menu) holding a declared exit open (failing a shot whose open panel shows a "Failed to load" image, qits-2719), and a page
  drawing a work reference `shootWorkRefPreview` (its preview open). A trigger
  nobody can reach on a route is not rendered there at all (a closed sidebar section's pages, Settings
  with no project, a hidden Workspace link), never only hidden. The
  shell's other states (wide, narrow, the burger, each menu) are `shell.layout.browser.spec.ts`'s, the
  one page or layout spec that keeps stand-in routes (`TestPage`, `TallPage`). A change to the
  shell or the navigation therefore changes every page's references and freezes: regenerate them
  as for any changed screenshot.
- **Every state is shown** (qits-4746): each fold, tab and toggle of a page (`aria-expanded`,
  `aria-selected`, `aria-pressed`, `<details>`) is open or selected in one of that page's own
  screenshots; the shell's, once in the app. The check reads the frozen HTML, so nothing is
  declared. Controls at the same place in one element count as one: `data-qits-state="<name>"`
  tells them apart, or joins tabs that come from data. A row of fixed options names each one, so
  each is chosen in a screenshot, answered by a recording of that filter (qits-4751). CI's
  baselines run writes with `UPDATE_SNAPSHOT=all`, which only lists gaps, so it runs
  `screenshots:check` after it.
- **A test is short, the run is parallel** (qits-5204): three browser pages run spec files side by
  side, each with a browser of its own (`maxWorkers`, `BrowserPerPage` in `vitest-browser.config.ts`),
  under 5 GB with the memory limits `test:browser` sets. A test has 5 s (`testTimeout`) and takes at
  most about 2 s; on a machine with every processor busy it takes up to three times as long. So a
  test photographs one state (six pictures). A second state, or the shell's menus, is a second test:
  `it.each(['loading', 'unavailable'])('… (%s)', async (picture) => …)` runs the same steps and checks
  for each and takes the one picture (`if (picture === 'loading') …`). The code of every route is
  loaded before the first test (`src/testing/browser/app-route.ts`), and nothing waits for a real clock:
  `movableClock()` (`src/testing/browser/clock.ts`) moves the timers and `Date` instead. Never raise a
  limit for a slow test. A workspace container sets `VITEST_MAX_WORKERS=2`, which wins over the config.
  `--max-old-space-size` there is also the Angular compiler's, whose worker inherits it: it needs about
  1.5 GB (December 2026) and has 3 GB, so that the build does not fail as the app grows.
- **Nothing waits for the disk while the tests run** (qits-5541): one Node process answers all three
  pages, and what a browser command reads synchronously stops them all while a busy disk answers. So
  `readAhead` (`src/testing/read-ahead.ts`) reads the references under `.baselines/`, the pacts and the
  golden masters before the first browser starts. A command that reads files of another directory gets
  it added to `readByTheCommands`.
- **The same pixels on every machine**: the font is Inter from `src/testing/browser/fonts/`, never a
  system font; animations and transitions are off (`src/testing/browser/setup.ts`); the viewport is
  800x600 (`angular.json`, target `test-browser`).
- **The renderer** is the image `qits/build-images/node-browser-base`: Node 24, Playwright's Chromium
  and a pinned font stack. CI's release check runs on it, and the workspace image is built FROM it,
  so both render the same pixels. `scripts/check-renderer.mjs` runs first and refuses a machine
  without `/etc/qits-renderer-provenance` (a workstation), a renderer that differs from
  `src/testing/browser/renderer.txt` (the one the references were made with), and a `playwright`
  package that is not the image's version. `playwright` is pinned exactly to that version.
- **References** are in `__screenshots__/` beside the spec, named `<name>-chromium-linux.png`. The
  PNGs are gitignored working-tree files (qits-3013); what is committed and reviewed is one
  `.baselines/<path>.ref` line per PNG (see "Where the baselines live" below). QA checks them (qits-1179, qits-1178): the QA step of qits-ci's packaged `app`
  recipe declares `check-outputs: [screenshot-baselines]`, so after its script it runs the platform's own baselines job (`UPDATE_SNAPSHOT=all` on
  `test:browser`, then `screenshots:prune`). When that changes, adds or deletes any reference or
  `renderer.txt` or any reference line, QA fails with one line, `qits-ci: stale outputs: screenshot-baselines`, and the
  command to regenerate. A failing spec still fails QA as a test failure. Locally, a mismatch writes
  the actual image and the diff to `.vitest-attachments/` (ignored).
- **References are made by the platform, never by hand.** Regenerate them for your release request
  with `qits release-request regenerate --kind screenshot-baselines` (plus `--project qits` and
  `--repository qits-landing-app`), or "run again" on the request page. The automation renders them
  (with `renderer.txt`) in the renderer image and commits them to `maintenance/automations/…`; the
  request folds again, and QA runs again. Do not commit reference screenshots made anywhere else,
  and never write or edit a `.baselines/` reference by hand.
- **No reference without a test.** Vitest never deletes a reference, so a deleted spec or a renamed
  screenshot leaves an orphan. `screenshotReferences()` (`@qits/angular/screenshots`, in
  `vitest-browser.config.ts`) records every reference each spec asks for during the run, and
  `qits-angular screenshots --check` fails on a reference no test uses after the run in
  `test:browser` (judged by name, for every spec whose tests all passed; in an update run it only
  lists them). The fix is never a hand deletion: the baselines job runs `pnpm run screenshots:prune`
  after its update run, so QA reports an orphan as stale and its regeneration deletes it. Trigger it
  as for a changed screenshot.

### Where the baselines live (qits-3013)

The reference PNGs under every `__screenshots__/` and the freezes under
`src/testing/browser/freezes/` (HTML, `manifest.json`, fonts) are gitignored working-tree files. The
blobs sit in qits-artifacts' `ci-baselines` repository. The GC keeps those that a branch or a pinned
release names and deletes the rest (qits-5380). Git holds a mirrored
tree, `.baselines/<path of the baseline>.ref`, one line `sha256:<hex> <bytes>` each, and that is what
a review sees. Only the `screenshot-baselines` automation writes it (it runs
`UPDATE_SNAPSHOT=all pnpm run test:browser`, prunes, pushes and commits the changed references); never
by hand. CI downloads no baseline (qits-3418): `screenshotReferences({ refs: '.baselines' })` matches
a screenshot whose file is missing by the hash in its reference, a passing full run writes every
freeze and the manifest itself, `screenshots:prune` judges the references (`--refs .baselines`), and
the push uploads only files whose hash changed and keeps the reference of a screenshot the run did
not render (a test that skipped itself). `pnpm run baselines:pull` downloads the files for your checkout, and a compare-mode `pnpm run
test:browser` pulls first (`scripts/pull-baselines.mjs`; `QITS_BASELINES_PULL=0` skips it offline; it
needs a `qits` CLI with `artifacts baselines`, so `qits update`). A tag's baselines are retrievable by
checking it out and pulling only while that release is still pinned: the GC deletes the baselines
that no branch and no pinned release names (qits-5380); history before this change still holds the
old files. `styles.css` excludes the baselines from Tailwind's class sources explicitly, so the generated CSS does not depend
on what has been pulled.
