import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import {
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsField,
  qitsMutation,
  qitsResource,
  stay,
} from '@qits/angular';
import { pollRead } from '$core/events/poll-while';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import type { TargetLease } from '$core/system/leases.consumes';
import { TARGET_LEASES } from '$core/system/leases.operations';
import {
  isPreparerLease,
  releaseLeaseMemory,
  releaseLeases,
  releaseLeaseSince,
  releaseLeaseState,
  releaseMemoryLine,
  releaseMemoryValid,
  slotLeases,
} from '$core/system/release-memory';
import { connectionChip, connectionLine } from '$core/system/target-connection';
import { targetHealthOf } from '$core/system/target-health';
import {
  explainTargetRefusal,
  isCeilingRefusal,
  isReleaseMemoryRefusal,
  isReserveRefusal,
  isSlotsRefusal,
  targetRefusalOf,
} from '$core/system/target-refusals';
import {
  artifactsMirrorLine,
  capabilityFlags,
  ceilingValid,
  draftOf,
  gitMirrorLine,
  harnessLoginsOf,
  imageMirrorLine,
  loginTone,
  memoryLine,
  nodeMemoryLine,
  optionalSlots,
  patchBody,
  reserveLine,
  reserveValid,
  SLOT_TYPES,
  slotLines,
  slotsInUse,
  slotsTotalLine,
  targetPatch,
  type SlotType,
  type TargetDraft,
} from '$core/system/target-rows';
import { TARGETS_POLL_MS } from '$core/system/target-events';
import type { TargetAnswer, TargetRow } from '$core/system/targets.consumes';
import { formatBytes } from '$core/artifacts/artifact-listings';
import {
  TARGET_DELETE,
  TARGET_GREENLIGHT,
  TARGET_MIRROR_RESET,
  TARGET_HEALTH,
  TARGET_HEALTH_CHECK,
  TARGET_LOGIN_CHECK,
  TARGET_PATCH,
  TARGET_SLOTS_RECALCULATE,
  TARGET_TOKEN_ROTATE,
} from '$core/system/targets.operations';
import { CopyText } from '$patterns/workspaces/copy-text/copy-text';
import { TargetMaintenance } from '$patterns/system/target-maintenance/target-maintenance';
import { TargetPreparer } from '$patterns/system/target-preparer/target-preparer';
import { TargetSignIn } from '$patterns/system/target-sign-in/target-sign-in';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/**
 * One execution target on the Targets page (qits-2351, `li[app-target-card]`), as `TARGET_ROWS`
 * answered it: the page hands each card its row, so what the card shows is traced to the client's
 * answer and carries the data marks (the card is the target by `id`, each value its field or the
 * fields it is derived from, `MARKS`).
 *
 * - Header: name, description, the runner's hostname, and below it one chip per capability the
 *   runner reported as `true` (qits-4171: `buildkit`, `docker`, `kvm`, `releaseIsolation`, sorted),
 *   nothing while none is.
 * - Connection: Connected / Upgrading / Disconnected (qits-3630), since when or when last seen, the
 *   runner's version; while upgrading, from which version to which, and that it finishes its
 *   leases first and takes no new ones.
 * - Quarantine: a Quarantined chip with its reason and time, and **Greenlight**
 *   (`greenlight-target`), drawn only while quarantined.
 * - Slots: used of the effective total, the total and which figure it is (qits-2940: `3 slots · by
 *   memory (setting –, memory 3, runner 6)`, from a service that sends `slots`), **Recalculate
 *   slots** (`recalculate-target-slots`, `qits targets recalculate --target <t>`), whose answered
 *   target the page shows in place of the row (`answered`), then per type used, reserved and
 *   maximum (`—`: no ceiling), and below them the release row (qits-3532): the release memory
 *   the target offers to RELEASE leases, as memory rather than slots (`4000 / 8000 MB leased ·
 *   4000 MB free`, then the platform's queued RELEASE leases the page hands in, `releaseQueued`),
 *   or a quiet `none`.
 * - Sign-in: each harness's PRESENT / ABSENT / UNKNOWN, when it was checked, **Check sign-in**
 *   (`request-target-login-check`; its answer arrives as `TargetLoginChanged`), each harness's
 *   sign-in flow (`app-target-sign-in`) and its manual command (`loginCommand`,
 *   `kimiLoginCommand`, `agyLoginCommand`) behind a disclosure, with Copy.
 * - Health: the last check passed or failed and when, **Run health check**
 *   (`request-target-health-check`), and Details, which read `TARGET_HEALTH` on opening: each check,
 *   or "No health check has settled yet." on a 204.
 * - Memory: the node's and the host's OOM kills and the memory limit, and the host's memory
 *   (total, available, swap used of total, pressure; qits-2939), each only while reported; the
 *   node memory reserve placement holds back, marked as the target's own or the global default.
 * - Git mirror (qits-3019): whether the target keeps a git mirror on its node (qits-3003), on or
 *   off, from a service that sends `gitMirror`, and **Reset cache…** (`ask-reset-target-mirror`,
 *   `reset-target-mirror`, qits-3248), offered whether the mirror is on or off: asked on the first
 *   press, saying the next clone starts from scratch, sent on the second (`{"mirror":"git"}`, as
 *   `qits targets reset-mirror` does), never queued offline.
 * - Artifacts mirror (qits-3004): whether the node mirror caches maven and npm reads for the
 *   builds, workspaces and CI there, on or off, from a service that sends `artifactsMirror`, and
 *   **Reset artifacts cache…** (`ask-reset-target-artifacts`, `reset-target-artifacts`) beside the
 *   git cache's, offered whether it is on or off: asked on the first press, saying the node's
 *   artifacts cache is deleted and the next builds there fetch everything again, sent on the
 *   second (`{"mirror":"artifacts"}`), never queued offline.
 * - Image mirror (qits-3005): whether the node mirror caches the builder's base image pulls, on or
 *   off, from a service that sends `imageMirror`, and **Reset image cache…**
 *   (`ask-reset-target-images`, `reset-target-images`) beside the other two, offered whether it is
 *   on or off: asked on the first press, saying the next build on this target pulls its base
 *   images from the platform again, sent on the second (`{"mirror":"images"}`), never queued
 *   offline.
 * - Maintenance (qits-3705): an In maintenance chip in the header while a window holds the target,
 *   and the Maintenance section (`app-target-maintenance`): the window holding it or the ad hoc
 *   one to come, Start maintenance… / End maintenance, and its recurring Schedules with Add and
 *   Remove.
 * - Leases: a disclosure reading this target's leases (`TARGET_LEASES`, `listLeases?targetId=`) on
 *   opening, and again every 5 s while they are open and the tab is shown (qits-5566). Its RELEASE leases (qits-3532) are a
 *   table of their own: work key, step (`ownerRef`), the MB each holds, state (a queued one marked
 *   as waiting for release memory) and age. The target's release preparer is in no table: it is a
 *   block of its own above them (`app-target-preparer`, qits-4253), which reads what it runs.
 * - **Edit** (`edit-target`): the description, reservations, slots ceiling (qits-2940, the
 *   operator's setting, 0..1024; empty, or **No ceiling**, clears it, as `qits targets update
 *   --target <t> --slots <n>|none` does), node memory reserve (qits-2939, a docker size; empty,
 *   or **Use global default**, follows the global one) and the git mirror (qits-3019, a checkbox;
 *   `gitMirror: true|false`, as `qits targets update --git-mirror on|off` does; turning it off
 *   keeps the node’s cache), the artifacts mirror (qits-3004, a checkbox beside it;
 *   `artifactsMirror: true|false`; only reads go through it, publishing goes straight to
 *   qits-artifacts; turning it off keeps the cache) and the image mirror (qits-3005, a checkbox
 *   beside that one; `imageMirror: true|false`, as `qits targets update --image-mirror on|off`
 *   does; only reads go through it, image pushes still go straight to the registry; turning it off
 *   keeps the cache) and the release memory (qits-3532, whole MB for RELEASE leases; empty, 0 or
 *   **Offer none** sends null, so the target offers none), Save sends only what changed. A
 *   `SLOTS_EXCEED_MEMORY` refusal (qits-2581) is said under "Reserved slots"; a slots setting
 *   qits-system will not take, or `RESERVATIONS_EXCEED_TOTAL` after the ceiling moved, under the
 *   ceiling; a reserve that is no docker size, or one qits-system cannot read (a 400 with no code),
 *   under the reserve; release memory above the node's memory less its reserve
 *   (`RELEASE_MEMORY_EXCEEDS_MEMORY`) or that qits-system cannot read under the release memory; each
 *   in the service's words, and the draft stays open to be corrected. Nothing here is hidden by
 *   role: the app does not know the viewer's roles, so a write the viewer may not make is refused
 *   (403) and said as such, as for every other setting.
 * - **Rotate registration token** (`rotate-target-token`): an optional slots total (0..1024,
 *   checked here), then the new one-time install line.
 * - **Delete** (`ask-delete-target`, `delete-target`): asked on the first press, sent on the second,
 *   never queued offline; a `TARGET_BUSY` refusal opens the leases that hold it.
 *
 * Every refusal is said on the card (`target-refusals.ts`). After each write the card asks the
 * page to read the targets again (`changed`): create, patch, greenlight, mirror reset, token rotation and a
 * health check's result publish no event. A recalculation answers the target itself, which the
 * card hands the page instead (`answered`).
 */
@Component({
  selector: 'li[app-target-card]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    Chip,
    CopyText,
    EmptyText,
    QitsEntity,
    QitsEntityList,
    QitsField,
    Spinner,
    TargetMaintenance,
    TargetPreparer,
    TargetSignIn,
  ],
  host: { class: 'block rounded-md border border-line bg-surface px-4 py-3' },
  template: `
    @let row = target();
    <article
      class="flex flex-col gap-3"
      [qitsEntity]="row"
      entityKey="id"
      [attr.aria-label]="row.name"
    >
      <header class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 class="m-0 text-base font-semibold text-fg" [fieldOf]="row" qitsField="name">
          {{ row.name }}
        </h2>
        @let chip = connectionChip(row);
        <ui-chip
          [label]="chip.label"
          [tone]="chip.tone"
          [fieldOf]="row"
          [qitsField]="marks.connected"
          data-connection
        />
        @if (row.maintenance?.active) {
          <ui-chip
            label="In maintenance"
            tone="waiting"
            [fieldOf]="row"
            [qitsField]="marks.maintenance"
            data-maintenance-chip
          />
        }
        @if (row.quarantined) {
          <ui-chip
            label="Quarantined"
            tone="failed"
            [fieldOf]="row"
            [qitsField]="marks.quarantined"
          />
        }
        <span class="font-mono text-xs text-fg-soft" [fieldOf]="row" [qitsField]="marks.hostname">
          {{ row.hostname || 'no hostname yet' }}
        </span>
      </header>
      @if (capabilities().length > 0) {
        <ul
          class="m-0 flex list-none flex-wrap items-center gap-1.5 p-0"
          [attr.aria-label]="row.name + ' capabilities'"
          data-capabilities
        >
          @for (flag of capabilities(); track flag) {
            <li class="contents" [fieldOf]="row" [qitsField]="marks.capabilities">
              <ui-chip [label]="flag" tone="neutral" data-capability />
            </li>
          }
        </ul>
      }
      @if (row.description) {
        <p class="m-0 text-sm text-fg-soft" [fieldOf]="row" qitsField="description">
          {{ row.description }}
        </p>
      }
      <p
        class="m-0 text-sm text-fg-soft"
        [fieldOf]="row"
        [qitsField]="marks.connection"
        data-connection-line
      >
        {{ connection() }}
      </p>

      @if (row.quarantined) {
        <div class="flex flex-wrap items-center gap-2 text-sm" data-quarantine>
          <span class="text-fg" [fieldOf]="row" [qitsField]="marks.quarantine">{{
            quarantine()
          }}</span>
          <ui-action-button [action]="greenlight()" />
        </div>
      }

      <section class="flex flex-col gap-1" [attr.aria-label]="row.name + ' slots'">
        <h3 class="m-0 text-sm font-semibold text-fg" [fieldOf]="row" [qitsField]="marks.inUse">
          Slots · {{ inUse() }}
        </h3>
        <div class="flex flex-wrap items-center gap-2">
          @if (total(); as line) {
            <span class="text-sm text-fg-soft" [fieldOf]="row" [qitsField]="marks.total">
              Total: {{ line }}
            </span>
          }
          <ui-action-button [action]="recalculate()" />
        </div>
        <table class="w-full max-w-md border-collapse text-left text-sm">
          <thead>
            <tr class="border-b border-line text-xs text-fg-muted">
              <th class="py-1 pr-3 font-semibold">Type</th>
              <th class="py-1 pr-3 font-semibold">Used</th>
              <th class="py-1 pr-3 font-semibold">Reserved</th>
              <th class="py-1 font-semibold">Maximum</th>
            </tr>
          </thead>
          <tbody>
            @for (line of slots(); track line.type) {
              <tr class="border-b border-line-subtle" [fieldOf]="row" [qitsField]="marks.slots">
                <td class="py-1 pr-3 font-mono">{{ line.type }}</td>
                <td class="py-1 pr-3 tabular-nums">{{ line.used }}</td>
                <td class="py-1 pr-3 tabular-nums">{{ line.reserved }}</td>
                <td class="py-1 tabular-nums">{{ line.maximum }}</td>
              </tr>
            }
            <tr
              class="border-b border-line-subtle"
              data-release-memory
              [fieldOf]="row"
              [qitsField]="marks.releaseMemory"
            >
              <td class="py-1 pr-3 font-mono">release</td>
              <td
                class="py-1 tabular-nums"
                [class.text-fg-soft]="releaseLine() === 'none'"
                colspan="3"
              >
                {{ releaseLine() }}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="flex flex-col gap-2" [attr.aria-label]="row.name + ' sign-in'">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="m-0 text-sm font-semibold text-fg">Sign-in</h3>
          <span class="text-xs text-fg-soft" [fieldOf]="row" [qitsField]="marks.checked">{{
            checked()
          }}</span>
          <ui-action-button [action]="loginCheck()" />
        </div>
        @for (entry of harnessLoginsOf(row); track entry.harness) {
          <div class="flex flex-col gap-1.5 border-l-2 border-line pl-3">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-mono text-sm text-fg" [fieldOf]="row" [qitsField]="marks.login">{{
                entry.harness
              }}</span>
              <ui-chip
                [label]="entry.state"
                [tone]="loginTone(entry.state)"
                [fieldOf]="row"
                [qitsField]="marks.login"
              />
            </div>
            <app-target-sign-in
              [targetId]="row.id ?? ''"
              [harness]="entry.harness"
              [displayName]="entry.displayName"
              [connected]="!!row.connected"
              [login]="entry.state"
              (signedIn)="changed.emit()"
            />
            @if (entry.loginCommand; as command) {
              <details class="text-sm">
                <summary class="cursor-pointer text-fg-soft">Sign in by hand on the node</summary>
                <app-copy-text
                  class="mt-1"
                  [text]="command"
                  label="Copy command"
                  [fieldOf]="row"
                  [qitsField]="marks.command"
                />
              </details>
            }
          </div>
        }
      </section>

      <section class="flex flex-col gap-2" [attr.aria-label]="row.name + ' health'">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="m-0 text-sm font-semibold text-fg">Health</h3>
          @if (row.lastHealthCheckAt) {
            <ui-chip
              [label]="row.lastHealthCheckOk ? 'Passed' : 'Failed'"
              [tone]="row.lastHealthCheckOk ? 'ok' : 'failed'"
              [fieldOf]="row"
              [qitsField]="marks.health"
            />
          }
          <span class="text-xs text-fg-soft" [fieldOf]="row" [qitsField]="marks.healthAt">{{
            healthAt()
          }}</span>
          <ui-action-button [action]="healthCheck()" />
          <button
            type="button"
            class="inline-flex h-7 items-center rounded-md border border-line bg-surface px-2 text-xs font-semibold text-fg-soft hover:bg-surface-muted aria-expanded:border-accent-line aria-expanded:bg-accent-soft aria-expanded:text-accent"
            [attr.aria-expanded]="healthOpen()"
            (click)="healthOpen.set(!healthOpen())"
          >
            Details
          </button>
        </div>
        @if (healthOpen()) {
          <ui-spinner [state]="healthState()" class="min-h-8" data-health>
            @if (healthRead.status() === 'error') {
              <p class="m-0 text-sm text-danger" role="alert">
                The last health check could not be read.
              </p>
            } @else if (health(); as report) {
              <ul
                class="m-0 flex list-none flex-col gap-1 p-0 text-sm"
                [qitsEntityList]="healthRead"
              >
                @for (check of report.checks; track check.name) {
                  <li
                    class="flex flex-wrap items-baseline gap-2"
                    [fieldOf]="report"
                    [qitsField]="marks.check"
                  >
                    <ui-chip
                      [label]="check.ok ? 'Passed' : 'Failed'"
                      [tone]="check.ok ? 'ok' : 'failed'"
                    />
                    <span class="font-mono">{{ check.name }}</span>
                    @if (check.detail) {
                      <span class="text-fg-soft">{{ check.detail }}</span>
                    }
                  </li>
                }
              </ul>
            } @else {
              <p uiEmptyText class="m-0 text-sm text-fg-soft" role="status">
                No health check has settled yet.
              </p>
            }
          </ui-spinner>
        }
      </section>

      @if (memory(); as line) {
        <p class="m-0 text-sm text-fg-soft" [fieldOf]="row" [qitsField]="marks.memory">
          Memory: {{ line }}
        </p>
      }
      @if (nodeMemory(); as line) {
        <p class="m-0 text-sm text-fg-soft" [fieldOf]="row" [qitsField]="marks.nodeMemory">
          Host memory: {{ line }}
        </p>
      }
      @if (reserveSaid(); as line) {
        <p class="m-0 text-sm text-fg-soft" [fieldOf]="row" [qitsField]="marks.reserve">
          {{ line }}
        </p>
      }
      @if (gitMirror(); as line) {
        <p class="m-0 text-sm text-fg-soft" [fieldOf]="row" [qitsField]="marks.gitMirror">
          {{ line }}
        </p>
      }
      @if (artifactsMirror(); as line) {
        <p class="m-0 text-sm text-fg-soft" [fieldOf]="row" [qitsField]="marks.artifactsMirror">
          {{ line }}
        </p>
      }
      @if (imageMirror(); as line) {
        <p class="m-0 text-sm text-fg-soft" [fieldOf]="row" [qitsField]="marks.imageMirror">
          {{ line }}
        </p>
      }
      @switch (confirmingReset()) {
        @case ('git') {
          <div
            class="flex flex-col gap-2 rounded-md border border-line bg-surface-muted p-3"
            role="group"
            [attr.aria-label]="'Reset the git mirror cache of ' + row.name"
          >
            <p class="m-0 text-sm text-fg">
              The node drops its git mirror cache, so the next clone on this target starts from
              scratch.
            </p>
            <div class="flex flex-wrap gap-2">
              <ui-action-button [action]="resetAction()" />
              <ui-action-button [action]="keepCache()" />
            </div>
          </div>
        }
        @case ('artifacts') {
          <div
            class="flex flex-col gap-2 rounded-md border border-line bg-surface-muted p-3"
            role="group"
            [attr.aria-label]="'Reset the artifacts cache of ' + row.name"
          >
            <p class="m-0 text-sm text-fg">
              The node’s artifacts cache is deleted, so the next builds on this target fetch
              everything again.
            </p>
            <div class="flex flex-wrap gap-2">
              <ui-action-button [action]="resetArtifactsAction()" />
              <ui-action-button [action]="keepArtifactsCache()" />
            </div>
          </div>
        }
        @case ('images') {
          <div
            class="flex flex-col gap-2 rounded-md border border-line bg-surface-muted p-3"
            role="group"
            [attr.aria-label]="'Reset the image cache of ' + row.name"
          >
            <p class="m-0 text-sm text-fg">
              The node’s image cache is deleted, so the next build on this target pulls its base
              images from the platform again.
            </p>
            <div class="flex flex-wrap gap-2">
              <ui-action-button [action]="resetImagesAction()" />
              <ui-action-button [action]="keepImagesCache()" />
            </div>
          </div>
        }
        @default {
          <div class="flex flex-wrap gap-2">
            <ui-action-button [action]="askReset()" />
            <ui-action-button [action]="askResetArtifacts()" />
            <ui-action-button [action]="askResetImages()" />
          </div>
        }
      }

      <section
        app-target-maintenance
        [target]="row"
        [attr.aria-label]="row.name + ' maintenance'"
        (changed)="changed.emit()"
      ></section>
      <section class="flex flex-col gap-2" [attr.aria-label]="row.name + ' leases'">
        <div>
          <button
            type="button"
            class="inline-flex h-7 items-center rounded-md border border-line bg-surface px-2 text-xs font-semibold text-fg-soft hover:bg-surface-muted aria-expanded:border-accent-line aria-expanded:bg-accent-soft aria-expanded:text-accent"
            [attr.aria-expanded]="leasesOpen()"
            (click)="leasesOpen.set(!leasesOpen())"
          >
            Leases
          </button>
        </div>
        @if (leasesOpen()) {
          <section
            app-target-preparer
            [name]="row.name ?? ''"
            [leased]="preparerLeased()"
          ></section>
          <ui-spinner [state]="leasesState()" class="min-h-8" data-leases>
            @if (leases.status() === 'error') {
              <p class="m-0 text-sm text-danger" role="alert">
                This target’s leases could not be read.
              </p>
            } @else if (leaseRows().length === 0 && releaseRows().length === 0) {
              <p uiEmptyText class="m-0 text-sm text-fg-soft" role="status">
                @if (preparerLeased()) {
                  This target holds no other leases.
                } @else {
                  This target holds no leases.
                }
              </p>
            } @else {
              @if (leaseRows().length > 0) {
                <div class="overflow-x-auto">
                  <table
                    class="w-full border-collapse text-left text-sm"
                    [attr.aria-label]="row.name + ' leases'"
                  >
                    <thead>
                      <tr class="border-b border-line text-xs text-fg-muted">
                        <th scope="col" class="py-1 pr-3 font-semibold">Slot</th>
                        <th scope="col" class="py-1 pr-3 font-semibold">Owner</th>
                        <th scope="col" class="py-1 pr-3 font-semibold">Ref</th>
                        <th scope="col" class="py-1 pr-3 font-semibold">State</th>
                        <th scope="col" class="py-1 font-semibold">Detail</th>
                      </tr>
                    </thead>
                    <tbody [qitsEntityList]="leases">
                      @for (lease of leaseRows(); track lease.id) {
                        <tr
                          class="border-b border-line-subtle align-top"
                          [qitsEntity]="lease"
                          entityKey="id"
                        >
                          <td class="py-1 pr-3 font-mono" [fieldOf]="lease" qitsField="slotType">
                            {{ lease.slotType }}
                          </td>
                          <td class="py-1 pr-3" [fieldOf]="lease" qitsField="ownerApp">
                            {{ lease.ownerApp }}
                          </td>
                          <td
                            class="max-md:min-w-48 py-1 pr-3 font-mono text-xs break-all"
                            [fieldOf]="lease"
                            qitsField="ownerRef"
                          >
                            {{ lease.ownerRef }}
                          </td>
                          <td class="py-1 pr-3" [fieldOf]="lease" qitsField="state">
                            {{ lease.state }}
                          </td>
                          <td
                            class="max-md:min-w-48 py-1 text-fg-soft"
                            [fieldOf]="lease"
                            [qitsField]="marks.leaseDetail"
                          >
                            {{ lease.detail || '—' }}
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
              @if (releaseRows().length > 0) {
                <div class="overflow-x-auto">
                  <table
                    class="w-full border-collapse text-left text-sm"
                    [attr.aria-label]="row.name + ' release leases'"
                    data-release-leases
                  >
                    <caption class="pb-1 text-left text-xs font-semibold text-fg">
                      Release leases
                    </caption>
                    <thead>
                      <tr class="border-b border-line text-xs text-fg-muted">
                        <th scope="col" class="py-1 pr-3 font-semibold">Work key</th>
                        <th scope="col" class="py-1 pr-3 font-semibold">Step</th>
                        <th scope="col" class="py-1 pr-3 font-semibold">Memory</th>
                        <th scope="col" class="py-1 pr-3 font-semibold">State</th>
                        <th scope="col" class="py-1 font-semibold">Age</th>
                      </tr>
                    </thead>
                    <tbody [qitsEntityList]="leases">
                      @for (lease of releaseRows(); track lease.id) {
                        <tr
                          class="border-b border-line-subtle align-top"
                          [qitsEntity]="lease"
                          entityKey="id"
                          [attr.data-state]="lease.state"
                        >
                          <td
                            class="max-md:min-w-48 py-1 pr-3 font-mono text-xs break-all"
                            [fieldOf]="lease"
                            qitsField="workKey"
                          >
                            {{ lease.workKey || '—' }}
                          </td>
                          <td
                            class="max-md:min-w-48 py-1 pr-3 font-mono text-xs break-all"
                            [fieldOf]="lease"
                            qitsField="ownerRef"
                          >
                            {{ lease.ownerRef }}
                          </td>
                          <td
                            class="py-1 pr-3 tabular-nums"
                            [fieldOf]="lease"
                            [qitsField]="marks.leaseMemory"
                          >
                            {{ leaseMemory(lease) }}
                          </td>
                          <td
                            class="max-md:min-w-48 py-1 pr-3"
                            [fieldOf]="lease"
                            [qitsField]="marks.leaseState"
                          >
                            <ui-chip
                              [label]="leaseState(lease.state).label"
                              [tone]="leaseState(lease.state).tone"
                            />
                            @if (lease.detail) {
                              <span class="mt-0.5 block text-xs text-fg-soft">{{
                                lease.detail
                              }}</span>
                            }
                          </td>
                          <td
                            class="py-1 text-fg-soft"
                            [fieldOf]="lease"
                            [qitsField]="marks.leaseAge"
                          >
                            {{ leaseAge(lease) }}
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            }
          </ui-spinner>
        }
      </section>

      @if (editing(); as draft) {
        <form
          class="flex max-w-xl flex-col gap-2 rounded-md border border-line bg-surface-muted p-3"
          [attr.aria-label]="'Edit ' + row.name"
          (submit)="$event.preventDefault(); save()"
        >
          <label class="flex flex-col gap-1 text-sm text-fg">
            Description
            <input
              class="h-8 rounded-md border border-line-strong bg-surface px-2 text-sm"
              type="text"
              name="description"
              [value]="draft.description"
              (input)="edit({ description: text($event) })"
            />
          </label>
          <fieldset
            class="m-0 flex flex-wrap gap-3 border-0 p-0"
            [attr.aria-describedby]="slotsRefusal() ? slotsRefusalId() : null"
          >
            <legend class="mb-1 text-sm text-fg">Reserved slots</legend>
            @for (type of slotTypes; track type) {
              <label class="flex flex-col gap-1 text-xs text-fg-soft">
                {{ type }}
                <input
                  class="h-8 w-20 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg"
                  type="text"
                  inputmode="numeric"
                  [name]="'reserved-' + type"
                  [value]="draft.reservations[type]"
                  [attr.aria-invalid]="slotsRefusal() ? 'true' : null"
                  (input)="reserve(type, text($event))"
                />
              </label>
            }
          </fieldset>
          @if (slotsRefusal(); as said) {
            <p class="m-0 text-sm text-danger" role="alert" [id]="slotsRefusalId()">{{ said }}</p>
          }
          <label class="flex flex-col gap-1 text-sm text-fg">
            Slots ceiling
            <input
              class="h-8 w-28 rounded-md border border-line-strong bg-surface px-2 text-sm"
              type="text"
              inputmode="numeric"
              name="slots"
              [value]="draft.slots"
              [placeholder]="ceilingPlaceholder()"
              [attr.aria-invalid]="ceilingProblem() ? 'true' : null"
              [attr.aria-describedby]="ceilingProblem() ? ceilingProblemId() : ceilingHintId()"
              (input)="edit({ slots: text($event) })"
            />
          </label>
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs text-fg-soft" [id]="ceilingHintId()">
              A whole number from 0 to 1024; empty for none, so the memory decides.
            </span>
            <ui-action-button [action]="noCeiling()" />
          </div>
          @if (ceilingRefusal(); as said) {
            <p class="m-0 text-sm text-danger" role="alert" [id]="ceilingProblemId()">{{ said }}</p>
          } @else if (ceilingInvalid()) {
            <p class="m-0 text-xs text-danger" [id]="ceilingProblemId()">
              The slots ceiling is a whole number from 0 to 1024.
            </p>
          }
          <label class="flex flex-col gap-1 text-sm text-fg">
            Node memory reserve
            <input
              class="h-8 w-56 rounded-md border border-line-strong bg-surface px-2 text-sm"
              type="text"
              name="nodeMemoryReserve"
              [value]="draft.nodeMemoryReserve"
              [placeholder]="reservePlaceholder()"
              [attr.aria-invalid]="reserveProblem() ? 'true' : null"
              [attr.aria-describedby]="reserveProblem() ? reserveProblemId() : reserveHintId()"
              (input)="edit({ nodeMemoryReserve: text($event) })"
            />
          </label>
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs text-fg-soft" [id]="reserveHintId()">
              A docker size such as 9g; empty for the global default.
            </span>
            <ui-action-button [action]="useGlobal()" />
          </div>
          @if (reserveRefusal(); as said) {
            <p class="m-0 text-sm text-danger" role="alert" [id]="reserveProblemId()">{{ said }}</p>
          } @else if (reserveInvalid()) {
            <p class="m-0 text-xs text-danger" [id]="reserveProblemId()">
              The node memory reserve is a docker size such as 9g or 512m, or plain bytes.
            </p>
          }
          <label class="flex flex-col gap-1 text-sm text-fg">
            Release memory (MB)
            <input
              class="h-8 w-28 rounded-md border border-line-strong bg-surface px-2 text-sm"
              type="text"
              inputmode="numeric"
              name="releaseMemory"
              placeholder="none"
              [value]="draft.releaseMemory"
              [attr.aria-invalid]="releaseProblem() ? 'true' : null"
              [attr.aria-describedby]="releaseProblem() ? releaseProblemId() : releaseHintId()"
              (input)="edit({ releaseMemory: text($event) })"
            />
          </label>
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs text-fg-soft" [id]="releaseHintId()">
              Memory for release work, in whole MB (8 GB is 8000). It is held back from every other
              lease, and can be at most the node’s memory less its reserve. Empty or 0 for none.
            </span>
            <ui-action-button [action]="offerNone()" />
          </div>
          @if (releaseRefusal(); as said) {
            <p class="m-0 text-sm text-danger" role="alert" [id]="releaseProblemId()">{{ said }}</p>
          } @else if (releaseInvalid()) {
            <p class="m-0 text-xs text-danger" [id]="releaseProblemId()">
              Release memory is a whole number of MB, 0 or more.
            </p>
          }
          <label class="flex items-center gap-2 text-sm text-fg">
            <input
              class="size-4 accent-accent"
              type="checkbox"
              name="gitMirror"
              [checked]="draft.gitMirror"
              [attr.aria-describedby]="mirrorHintId()"
              (change)="edit({ gitMirror: ticked($event) })"
            />
            Git mirror on the node
          </label>
          <span class="text-xs text-fg-soft" [id]="mirrorHintId()">
            Leases here clone and fetch from the node’s mirror instead of qits-githost. Turning it
            off keeps its cache.
          </span>
          <label class="flex items-center gap-2 text-sm text-fg">
            <input
              class="size-4 accent-accent"
              type="checkbox"
              name="artifactsMirror"
              [checked]="draft.artifactsMirror"
              [attr.aria-describedby]="artifactsHintId()"
              (change)="edit({ artifactsMirror: ticked($event) })"
            />
            Artifacts mirror on the node
          </label>
          <span class="text-xs text-fg-soft" [id]="artifactsHintId()">
            Builds, workspaces and CI here read maven and npm packages through the node’s cache.
            Only reads: publishing goes straight to qits-artifacts. Turning it off keeps its cache.
          </span>
          <label class="flex items-center gap-2 text-sm text-fg">
            <input
              class="size-4 accent-accent"
              type="checkbox"
              name="imageMirror"
              [checked]="draft.imageMirror"
              [attr.aria-describedby]="imagesHintId()"
              (change)="edit({ imageMirror: ticked($event) })"
            />
            Image mirror on the node
          </label>
          <span class="text-xs text-fg-soft" [id]="imagesHintId()">
            The builder here pulls base images through the node’s cache. Only reads: image pushes
            still go straight to the registry. Turning it off keeps its cache.
          </span>
          <div class="flex flex-wrap gap-2">
            <ui-action-button [action]="saveAction()" [fieldOf]="row" [qitsField]="marks.save" />
            <ui-action-button [action]="cancelEdit()" />
          </div>
        </form>
      }

      @if (rotating()) {
        <form
          class="flex max-w-xl flex-col gap-2 rounded-md border border-line bg-surface-muted p-3"
          [attr.aria-label]="'Rotate the registration token of ' + row.name"
          (submit)="$event.preventDefault(); rotate()"
        >
          <label class="flex flex-col gap-1 text-sm text-fg">
            Slots total for the install line (optional, 0–1024)
            <input
              class="h-8 w-28 rounded-md border border-line-strong bg-surface px-2 text-sm"
              type="text"
              inputmode="numeric"
              name="slots"
              [value]="rotateSlots()"
              (input)="rotateSlots.set(text($event))"
            />
          </label>
          @if (rotateSlotsInvalid()) {
            <p class="m-0 text-xs text-danger">Slots is a whole number from 0 to 1024.</p>
          }
          <div class="flex flex-wrap gap-2">
            <ui-action-button [action]="rotateAction()" />
            <ui-action-button [action]="cancelRotate()" />
          </div>
        </form>
      }

      @if (installLine(); as line) {
        <div
          class="flex flex-col gap-2 rounded-md border border-line bg-surface-muted p-3"
          data-install-line
        >
          <p class="m-0 text-sm text-fg">
            Run this on the target’s node. The token in it works once, is good for 24 hours and is
            lost when you leave this page; after that, rotating the token again gives a new one. The
            node has to reach the private network first: one outside joins with Add a node, under
            Nodes, and its use of the shared network has to be on (qits nodes shares use).
          </p>
          <app-copy-text [text]="line" label="Copy install line" />
        </div>
      }

      <div class="flex flex-wrap gap-2">
        @if (!editing() && !rotating()) {
          <ui-action-button [action]="openEdit()" />
          <ui-action-button [action]="openRotate()" />
        }
        @if (confirmingDelete()) {
          <ui-action-button
            [action]="deleteAction()"
            [fieldOf]="row"
            [qitsField]="marks.deleteLabel"
          />
          <ui-action-button [action]="keep()" />
        } @else {
          <ui-action-button [action]="askDelete()" />
        }
      </div>

      @if (note(); as note) {
        <p class="m-0 text-sm text-fg-soft" role="status">{{ note }}</p>
      }
      @if (refusal(); as refusal) {
        <p class="m-0 text-sm text-danger" role="alert">{{ refusal }}</p>
      }
    </article>
  `,
})
export class TargetCard {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The target, as `TARGET_ROWS` answered it. */
  readonly target = input.required<TargetRow>();

  /** A write landed, or a sign-in succeeded: the page reads the targets again. */
  readonly changed = output<void>();

  /** A recalculation answered the target as it now is (qits-2940): the page shows it in place. */
  readonly answered = output<TargetAnswer>();

  /**
   * How many RELEASE leases wait for release memory on the platform (qits-3532), as the page read
   * it; undefined while it is not known. A queued lease has no target until it is granted.
   */
  readonly releaseQueued = input<number | undefined>(undefined);

  protected readonly editingOutcome = outcomes('edit-target', { sent: stay() });
  protected readonly rotatingOutcome = outcomes('rotate-target-token', { sent: stay() });
  protected readonly greenlighting = outcomes('greenlight-target', { sent: stay() });
  protected readonly asking = outcomes('ask-delete-target', { asked: stay(), kept: stay() });
  protected readonly deleting = outcomes('delete-target', { deleted: stay(), refused: stay() });
  protected readonly askingReset = outcomes('ask-reset-target-mirror', {
    asked: stay(),
    kept: stay(),
  });
  protected readonly resetting = outcomes('reset-target-mirror', { sent: stay() });
  protected readonly askingArtifactsReset = outcomes('ask-reset-target-artifacts', {
    asked: stay(),
    kept: stay(),
  });
  protected readonly resettingArtifacts = outcomes('reset-target-artifacts', { sent: stay() });
  protected readonly askingImagesReset = outcomes('ask-reset-target-images', {
    asked: stay(),
    kept: stay(),
  });
  protected readonly resettingImages = outcomes('reset-target-images', { sent: stay() });
  protected readonly checkingHealth = outcomes('request-target-health-check', { sent: stay() });
  protected readonly checkingLogin = outcomes('request-target-login-check', { sent: stay() });
  protected readonly recalculating = outcomes('recalculate-target-slots', { sent: stay() });

  private readonly patchRun = qitsMutation(TARGET_PATCH, { offline: 'online-only' });
  private readonly rotateRun = qitsMutation(TARGET_TOKEN_ROTATE, { offline: 'online-only' });
  private readonly greenlightRun = qitsMutation(TARGET_GREENLIGHT, { offline: 'online-only' });
  private readonly deleteRun = qitsMutation(TARGET_DELETE, { offline: 'online-only' });
  private readonly resetRun = qitsMutation(TARGET_MIRROR_RESET, { offline: 'online-only' });
  private readonly healthCheckRun = qitsMutation(TARGET_HEALTH_CHECK, { offline: 'online-only' });
  private readonly loginCheckRun = qitsMutation(TARGET_LOGIN_CHECK, { offline: 'online-only' });
  private readonly recalculateRun = qitsMutation(TARGET_SLOTS_RECALCULATE, {
    offline: 'online-only',
  });

  protected readonly slotTypes = SLOT_TYPES;
  protected readonly marks = MARKS;
  protected readonly connectionChip = connectionChip;
  protected readonly harnessLoginsOf = harnessLoginsOf;
  protected readonly loginTone = loginTone;

  /** The health Details are open: the last settled check is read. */
  protected readonly healthOpen = signal(false);
  /** The Leases are open: this target's leases are read. */
  protected readonly leasesOpen = signal(false);
  /** The Edit's draft while it is open. */
  protected readonly editing = signal<TargetDraft | null>(null);
  /** The Rotate form is open. */
  protected readonly rotating = signal(false);
  protected readonly rotateSlots = signal('');
  /** The install line the last rotation answered, shown once. */
  protected readonly installLine = signal<string | null>(null);
  /**
   * Which mirror's reset waits for its second press: the git cache's Reset cache (qits-3248),
   * Reset artifacts cache (qits-3004) or Reset image cache (qits-3005); null while none is asked.
   */
  protected readonly confirmingReset = signal<'git' | 'artifacts' | 'images' | null>(null);
  /** Delete waits for its second press. */
  protected readonly confirmingDelete = signal(false);
  /** A write is on its way. */
  protected readonly busy = signal(false);
  /** What the last write came to, when it was taken. */
  protected readonly note = signal<string | null>(null);
  /** Why the last write was refused, in the page's words. */
  protected readonly refusal = signal<string | null>(null);
  /**
   * Why the last Save's slot settings were refused (`SLOTS_EXCEED_MEMORY`, qits-2581): said under
   * "Reserved slots", never again at the bottom of the card.
   */
  protected readonly slotsRefusal = signal<string | null>(null);
  /**
   * Why the last Save's node memory reserve was refused (qits-2939, a 400 with no code): said
   * under the reserve, in the service's words.
   */
  protected readonly reserveRefusal = signal<string | null>(null);
  /**
   * Why the last Save's slots ceiling was refused (qits-2940): a setting qits-system will not take,
   * or reservations above the total it leaves; said under the ceiling.
   */
  protected readonly ceilingRefusal = signal<string | null>(null);
  /**
   * Why the last Save's release memory was refused (qits-3532): above the node's memory less its
   * reserve, or a value qits-system cannot read; said under the release memory.
   */
  protected readonly releaseRefusal = signal<string | null>(null);

  private readonly id = computed(() => this.target().id ?? '');

  /** The id the reserved slots' fieldset is described by while its refusal shows. */
  protected readonly slotsRefusalId = computed(() => `target-slots-refusal-${this.id()}`);
  /** The ids the reserve's input is described by: its hint, or what is wrong with it. */
  protected readonly reserveHintId = computed(() => `target-reserve-hint-${this.id()}`);
  protected readonly reserveProblemId = computed(() => `target-reserve-problem-${this.id()}`);
  /** The ids the ceiling's input is described by: its hint, or what is wrong with it. */
  protected readonly ceilingHintId = computed(() => `target-ceiling-hint-${this.id()}`);
  protected readonly ceilingProblemId = computed(() => `target-ceiling-problem-${this.id()}`);
  /** The ids the release memory's input is described by: its hint, or what is wrong with it. */
  protected readonly releaseHintId = computed(() => `target-release-hint-${this.id()}`);
  protected readonly releaseProblemId = computed(() => `target-release-problem-${this.id()}`);
  /** The id the git mirror's checkbox is described by: its hint. */
  protected readonly mirrorHintId = computed(() => `target-mirror-hint-${this.id()}`);
  /** The id the artifacts mirror's checkbox is described by: its hint (qits-3004). */
  protected readonly artifactsHintId = computed(() => `target-artifacts-hint-${this.id()}`);
  /** The id the image mirror's checkbox is described by: its hint (qits-3005). */
  protected readonly imagesHintId = computed(() => `target-images-hint-${this.id()}`);

  /** The last settled health check, read when Details open. */
  protected readonly healthRead = qitsResource(TARGET_HEALTH, () =>
    this.browser && this.healthOpen() && this.id() ? { path: { id: this.id() } } : undefined,
  );

  /** This target's leases, read when Leases open; again by the clock while they are. */
  protected readonly leases = qitsResource(TARGET_LEASES, () =>
    this.browser && this.leasesOpen() && this.id() ? { query: { targetId: this.id() } } : undefined,
  );

  constructor() {
    pollRead([this.leases], TARGETS_POLL_MS, () => this.leasesOpen());
  }

  private readonly allLeases = computed(
    (): readonly TargetLease[] => (this.leases.hasValue() ? this.leases.value() : []) ?? [],
  );

  /** The leases of the slot types (WORKSPACE, IMAGE_BUILD, ADHOC). */
  protected readonly leaseRows = computed(() => slotLeases(this.allLeases()));

  /** The target holds its release preparer's lease (qits-4253), which no table lists. */
  protected readonly preparerLeased = computed(() => this.allLeases().some(isPreparerLease));

  /** The RELEASE leases (qits-3532), in their own table. */
  protected readonly releaseRows = computed(() => releaseLeases(this.allLeases()));

  protected readonly leaseState = releaseLeaseState;
  protected readonly leaseMemory = releaseLeaseMemory;

  /** A release lease's age: since its grant, or its request while it is queued. */
  protected leaseAge(lease: TargetLease): string {
    const since = releaseLeaseSince(lease);
    return since ? formatRelativeTime(since) : '—';
  }

  protected readonly leasesState = computed(() => loadState(this.leases));

  /** The health read's report; undefined for a 204 (none settled yet) or while it reads. */
  protected readonly health = computed(() =>
    this.healthRead.status() === 'resolved' || this.healthRead.status() === 'local'
      ? targetHealthOf(this.healthRead.value())
      : undefined,
  );

  /** A 204 answers no value: the read is settled, not loading. */
  protected readonly healthState = computed(() => {
    const status = this.healthRead.status();
    if (status === 'error') return 'error';
    return status === 'resolved' || status === 'local' || this.healthRead.hasValue()
      ? 'loaded'
      : 'loading';
  });

  protected readonly connection = computed(() => connectionLine(this.target()));

  protected readonly quarantine = computed(() => {
    const row = this.target();
    return `Quarantined: ${row.quarantineReason || 'no reason given'}, since ${formatInstant(row.quarantinedAt)}.`;
  });

  protected readonly capabilities = computed(() => capabilityFlags(this.target()));
  protected readonly inUse = computed(() => slotsInUse(this.target()));
  protected readonly slots = computed(() => slotLines(this.target()));
  protected readonly total = computed(() => slotsTotalLine(this.target()));
  protected readonly memory = computed(() => memoryLine(this.target()));
  protected readonly nodeMemory = computed(() => nodeMemoryLine(this.target()));
  protected readonly reserveSaid = computed(() => reserveLine(this.target()));
  protected readonly gitMirror = computed(() => gitMirrorLine(this.target()));
  protected readonly artifactsMirror = computed(() => artifactsMirrorLine(this.target()));
  protected readonly imageMirror = computed(() => imageMirrorLine(this.target()));
  protected readonly releaseLine = computed(() =>
    releaseMemoryLine(this.target(), this.releaseQueued()),
  );

  /** The typed release memory is no whole number of MB: said under it, and Save sends nothing. */
  protected readonly releaseInvalid = computed(() => {
    const draft = this.editing();
    return !!draft && !releaseMemoryValid(draft.releaseMemory);
  });

  /** Something is wrong with the release memory: typed wrong, or refused. */
  protected readonly releaseProblem = computed(
    () => this.releaseInvalid() || this.releaseRefusal() !== null,
  );

  /** The empty reserve field's placeholder: the global default, as large as the service says. */
  protected readonly reservePlaceholder = computed(() => {
    const memory = this.target().memory;
    return memory?.nodeMemoryReserveSource === 'GLOBAL' &&
      typeof memory.nodeMemoryReserveBytes === 'number'
      ? `global default (${formatBytes(memory.nodeMemoryReserveBytes)})`
      : 'global default';
  });

  /** The empty ceiling field's placeholder: none, and what the memory holds when it says. */
  protected readonly ceilingPlaceholder = computed(() => {
    const byMemory = this.target().slots?.byMemory;
    return typeof byMemory === 'number' ? `none (memory holds ${byMemory})` : 'none';
  });

  /** The typed ceiling is no whole number from 0 to 1024: said under it, and Save sends nothing. */
  protected readonly ceilingInvalid = computed(() => {
    const draft = this.editing();
    return !!draft && !ceilingValid(draft.slots);
  });

  /** Something is wrong with the ceiling: typed wrong, or refused. */
  protected readonly ceilingProblem = computed(
    () => this.ceilingInvalid() || this.ceilingRefusal() !== null,
  );

  /** The typed reserve is no docker size: said under it, and Save sends nothing. */
  protected readonly reserveInvalid = computed(() => {
    const draft = this.editing();
    return !!draft && !reserveValid(draft.nodeMemoryReserve);
  });

  /** Something is wrong with the reserve: typed wrong, or refused. */
  protected readonly reserveProblem = computed(
    () => this.reserveInvalid() || this.reserveRefusal() !== null,
  );

  protected readonly checked = computed(() => {
    const at = this.target().login?.checkedAt;
    return at ? `checked ${formatRelativeTime(at)}` : 'never checked';
  });

  protected readonly healthAt = computed(() => {
    const at = this.target().lastHealthCheckAt;
    return at ? `last checked ${formatRelativeTime(at)}` : 'no health check yet';
  });

  protected readonly rotateSlotsInvalid = computed(
    () => optionalSlots(this.rotateSlots()) === false,
  );

  protected readonly greenlight = computed((): Action => ({
    label: 'Greenlight',
    variant: 'success',
    disabled: this.busy(),
    outcomes: [this.greenlighting.sent],
    callback: () => void this.lift(),
  }));

  protected readonly loginCheck = computed((): Action => ({
    label: 'Check sign-in',
    variant: 'muted',
    disabled: this.busy(),
    outcomes: [this.checkingLogin.sent],
    callback: () => void this.checkLogin(),
  }));

  protected readonly healthCheck = computed((): Action => ({
    label: 'Run health check',
    variant: 'muted',
    disabled: this.busy(),
    outcomes: [this.checkingHealth.sent],
    callback: () => void this.checkHealth(),
  }));

  protected readonly recalculate = computed((): Action => ({
    label: 'Recalculate slots',
    variant: 'muted',
    disabled: this.busy(),
    outcomes: [this.recalculating.sent],
    callback: () => void this.recount(),
  }));

  protected readonly openEdit = computed((): Action => ({
    label: 'Edit',
    variant: 'muted',
    disabled: this.busy(),
    callback: () => this.startEdit(),
  }));

  protected readonly saveAction = computed((): Action => ({
    label: this.busy() ? 'Saving…' : 'Save',
    variant: 'success',
    disabled: this.busy() || !this.patch(),
    outcomes: [this.editingOutcome.sent],
    callback: () => void this.save(),
  }));

  protected readonly cancelEdit = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.busy(),
    callback: () => {
      this.editing.set(null);
      this.slotsRefusal.set(null);
      this.ceilingRefusal.set(null);
      this.reserveRefusal.set(null);
      this.releaseRefusal.set(null);
    },
  }));

  /** Empties the release memory field: Save then sends null, so the target offers none. */
  protected readonly offerNone = computed((): Action => ({
    label: 'Offer none',
    variant: 'muted',
    disabled: this.busy() || this.editing()?.releaseMemory === '',
    callback: () => this.edit({ releaseMemory: '' }),
  }));

  /** Empties the ceiling field: Save then clears the setting (null), and the memory decides. */
  protected readonly noCeiling = computed((): Action => ({
    label: 'No ceiling',
    variant: 'muted',
    disabled: this.busy() || this.editing()?.slots === '',
    callback: () => this.edit({ slots: '' }),
  }));

  /** Empties the reserve field: Save then sends the global default back (null). */
  protected readonly useGlobal = computed((): Action => ({
    label: 'Use global default',
    variant: 'muted',
    disabled: this.busy() || this.editing()?.nodeMemoryReserve === '',
    callback: () => this.edit({ nodeMemoryReserve: '' }),
  }));

  protected readonly openRotate = computed((): Action => ({
    label: 'Rotate registration token',
    variant: 'muted',
    disabled: this.busy(),
    callback: () => {
      this.rotating.set(true);
      this.rotateSlots.set('');
      this.refusal.set(null);
      this.note.set(null);
    },
  }));

  protected readonly rotateAction = computed((): Action => ({
    label: this.busy() ? 'Rotating…' : 'Rotate',
    variant: 'success',
    disabled: this.busy() || this.rotateSlotsInvalid(),
    outcomes: [this.rotatingOutcome.sent],
    callback: () => void this.rotate(),
  }));

  protected readonly cancelRotate = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.busy(),
    callback: () => this.rotating.set(false),
  }));

  protected readonly askDelete = computed((): Action => ({
    label: 'Delete…',
    variant: 'danger',
    disabled: this.busy(),
    outcomes: [this.asking.asked],
    callback: () => {
      this.confirmingDelete.set(true);
      this.refusal.set(null);
      this.asking.asked.reach();
    },
  }));

  protected readonly deleteAction = computed((): Action => ({
    label: this.busy() ? 'Deleting…' : `Delete ${this.target().name ?? 'this target'}`,
    variant: 'danger',
    disabled: this.busy(),
    outcomes: [this.deleting.deleted, this.deleting.refused],
    callback: () => void this.remove(),
  }));

  protected readonly keep = computed((): Action => ({
    label: 'Keep it',
    variant: 'muted',
    disabled: this.busy(),
    outcomes: [this.asking.kept],
    callback: () => {
      this.confirmingDelete.set(false);
      this.asking.kept.reach();
    },
  }));

  /** Reset cache's first press: asks, saying the next clone starts from scratch (qits-3248). */
  protected readonly askReset = computed((): Action => ({
    label: 'Reset cache…',
    variant: 'muted',
    disabled: this.busy(),
    outcomes: [this.askingReset.asked],
    callback: () => {
      this.confirmingReset.set('git');
      this.refusal.set(null);
      this.note.set(null);
      this.askingReset.asked.reach();
    },
  }));

  protected readonly resetAction = computed((): Action => ({
    label: this.busy() ? 'Resetting…' : 'Reset cache',
    variant: 'danger',
    disabled: this.busy(),
    outcomes: [this.resetting.sent],
    callback: () => void this.resetMirror(),
  }));

  protected readonly keepCache = computed((): Action => ({
    label: 'Keep cache',
    variant: 'muted',
    disabled: this.busy(),
    outcomes: [this.askingReset.kept],
    callback: () => {
      this.confirmingReset.set(null);
      this.askingReset.kept.reach();
    },
  }));

  /**
   * Reset artifacts cache's first press (qits-3004): asks, saying the node's artifacts cache is
   * deleted and the next builds there fetch everything again. Offered whether the mirror is on or
   * off, like the git cache's.
   */
  protected readonly askResetArtifacts = computed((): Action => ({
    label: 'Reset artifacts cache…',
    variant: 'muted',
    disabled: this.busy(),
    outcomes: [this.askingArtifactsReset.asked],
    callback: () => {
      this.confirmingReset.set('artifacts');
      this.refusal.set(null);
      this.note.set(null);
      this.askingArtifactsReset.asked.reach();
    },
  }));

  protected readonly resetArtifactsAction = computed((): Action => ({
    label: this.busy() ? 'Resetting…' : 'Reset artifacts cache',
    variant: 'danger',
    disabled: this.busy(),
    outcomes: [this.resettingArtifacts.sent],
    callback: () => void this.resetArtifacts(),
  }));

  protected readonly keepArtifactsCache = computed((): Action => ({
    label: 'Keep artifacts cache',
    variant: 'muted',
    disabled: this.busy(),
    outcomes: [this.askingArtifactsReset.kept],
    callback: () => {
      this.confirmingReset.set(null);
      this.askingArtifactsReset.kept.reach();
    },
  }));

  /**
   * Reset image cache's first press (qits-3005): asks, saying the next build on this target pulls
   * its base images from the platform again. Offered whether the mirror is on or off, like the
   * other two caches'.
   */
  protected readonly askResetImages = computed((): Action => ({
    label: 'Reset image cache…',
    variant: 'muted',
    disabled: this.busy(),
    outcomes: [this.askingImagesReset.asked],
    callback: () => {
      this.confirmingReset.set('images');
      this.refusal.set(null);
      this.note.set(null);
      this.askingImagesReset.asked.reach();
    },
  }));

  protected readonly resetImagesAction = computed((): Action => ({
    label: this.busy() ? 'Resetting…' : 'Reset image cache',
    variant: 'danger',
    disabled: this.busy(),
    outcomes: [this.resettingImages.sent],
    callback: () => void this.resetImages(),
  }));

  protected readonly keepImagesCache = computed((): Action => ({
    label: 'Keep image cache',
    variant: 'muted',
    disabled: this.busy(),
    outcomes: [this.askingImagesReset.kept],
    callback: () => {
      this.confirmingReset.set(null);
      this.askingImagesReset.kept.reach();
    },
  }));

  /** What Save would send; undefined (nothing changed) or false (a count is wrong) disable it. */
  private readonly patch = computed(() => {
    const draft = this.editing();
    return draft ? targetPatch(this.target(), draft) : undefined;
  });

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected ticked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  private startEdit(): void {
    this.editing.set(draftOf(this.target()));
    this.refusal.set(null);
    this.slotsRefusal.set(null);
    this.ceilingRefusal.set(null);
    this.reserveRefusal.set(null);
    this.releaseRefusal.set(null);
    this.note.set(null);
  }

  private lift(): Promise<void> {
    return this.write(this.greenlighting.sent, 'greenlight the target', async () => {
      await this.greenlightRun.run({ path: { id: this.id() } });
      return 'Greenlit: the quarantine is lifted.';
    });
  }

  /** Reset cache's second press: the git mirror cache, whether the mirror is on or off. */
  private async resetMirror(): Promise<void> {
    await this.write(this.resetting.sent, 'reset the git mirror cache', async () => {
      await this.resetRun.run({ path: { id: this.id() }, body: { mirror: 'git' } });
      return 'Cache reset: the next clone starts from scratch.';
    });
    this.confirmingReset.set(null);
  }

  /** Reset artifacts cache's second press (qits-3004): `{"mirror":"artifacts"}`, on or off. */
  private async resetArtifacts(): Promise<void> {
    await this.write(this.resettingArtifacts.sent, 'reset the artifacts cache', async () => {
      await this.resetRun.run({ path: { id: this.id() }, body: { mirror: 'artifacts' } });
      return 'Artifacts cache reset: the next builds fetch everything again.';
    });
    this.confirmingReset.set(null);
  }

  /** Reset image cache's second press (qits-3005): `{"mirror":"images"}`, on or off. */
  private async resetImages(): Promise<void> {
    await this.write(this.resettingImages.sent, 'reset the image cache', async () => {
      await this.resetRun.run({ path: { id: this.id() }, body: { mirror: 'images' } });
      return 'Image cache reset: the next build pulls its base images from the platform again.';
    });
    this.confirmingReset.set(null);
  }

  private checkLogin(): Promise<void> {
    return this.write(this.checkingLogin.sent, 'check the sign-in', async () => {
      await this.loginCheckRun.run({ path: { id: this.id() } });
      return 'Sign-in check sent: the answer shows here when the runner reports it.';
    });
  }

  private checkHealth(): Promise<void> {
    return this.write(this.checkingHealth.sent, 'run a health check', async () => {
      await this.healthCheckRun.run({ path: { id: this.id() } });
      if (this.healthOpen()) this.healthRead.reload();
      return 'Health check requested: Refresh shows its result once it settles.';
    });
  }

  /** Recalculate slots: the answered target replaces the row; nothing else is read again. */
  private recount(): Promise<void> {
    return this.write(
      this.recalculating.sent,
      'recalculate the slots',
      async () => {
        const target = await this.recalculateRun.run({ path: { id: this.id() } });
        if (target) this.answered.emit(target);
        const line = target ? slotsTotalLine(target) : undefined;
        return line ? `Recalculated: ${line}.` : 'Recalculated.';
      },
      { reread: false },
    );
  }

  protected edit(change: Partial<TargetDraft>): void {
    this.editing.update((draft) => (draft ? { ...draft, ...change } : draft));
  }

  protected reserve(type: SlotType, value: string): void {
    this.editing.update((draft) =>
      draft ? { ...draft, reservations: { ...draft.reservations, [type]: value } } : draft,
    );
  }

  protected async save(): Promise<void> {
    const body = this.patch();
    if (!body || this.busy()) return;
    await this.write(
      this.editingOutcome.sent,
      'save the target',
      async () => {
        await this.patchRun.run({ path: { id: this.id() }, body: patchBody(body) });
        this.editing.set(null);
        return 'Saved.';
      },
      { ceilingSent: body.slots !== undefined },
    );
  }

  protected async rotate(): Promise<void> {
    const slots = optionalSlots(this.rotateSlots());
    if (slots === false || this.busy()) return;
    await this.write(this.rotatingOutcome.sent, 'rotate the registration token', async () => {
      const answer = await this.rotateRun.run({
        path: { id: this.id() },
        body: slots === undefined ? {} : { slots },
      });
      this.rotating.set(false);
      this.installLine.set(answer?.installLine ?? null);
      return 'A new registration token: the old install line no longer works.';
    });
  }

  /** The second press: one request, never queued; a busy target opens its leases. */
  private async remove(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.refusal.set(null);
    this.note.set(null);
    try {
      await this.deleteRun.run({ path: { id: this.id() } });
      this.note.set('Deleted.');
      this.deleting.deleted.reach();
      this.changed.emit();
    } catch (error) {
      const refusal = targetRefusalOf(error);
      this.refusal.set(explainTargetRefusal(refusal, 'delete the target'));
      if (refusal.code === 'TARGET_BUSY') this.leasesOpen.set(true);
      this.deleting.refused.reach();
    } finally {
      this.busy.set(false);
      this.confirmingDelete.set(false);
    }
  }

  /**
   * Runs one write: its note on success, its refusal on the card, the targets read again (unless
   * `reread` is false: the write answered the target itself). `ceilingSent`: the write moved the
   * slots ceiling, so a `RESERVATIONS_EXCEED_TOTAL` is said under it.
   */
  private async write(
    outcome: { reach(): void },
    doing: string,
    run: () => Promise<string>,
    { reread = true, ceilingSent = false }: { reread?: boolean; ceilingSent?: boolean } = {},
  ): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.refusal.set(null);
    this.slotsRefusal.set(null);
    this.ceilingRefusal.set(null);
    this.reserveRefusal.set(null);
    this.releaseRefusal.set(null);
    this.note.set(null);
    try {
      this.note.set(await run());
      if (reread) this.changed.emit();
    } catch (error) {
      const refusal = targetRefusalOf(error);
      const said = explainTargetRefusal(refusal, doing);
      // Beside the reserved slots, the ceiling or the reserve while the draft is open to correct
      // them; else on the card.
      if (isSlotsRefusal(refusal) && this.editing()) this.slotsRefusal.set(said);
      else if (isCeilingRefusal(refusal, ceilingSent) && this.editing()) {
        this.ceilingRefusal.set(said);
      } else if (isReserveRefusal(refusal) && this.editing()) this.reserveRefusal.set(said);
      else if (isReleaseMemoryRefusal(refusal) && this.editing()) this.releaseRefusal.set(said);
      else this.refusal.set(said);
    } finally {
      this.busy.set(false);
      outcome.reach();
    }
  }
}

/** The data marks of what the card derives (each a class constant, as the rule reads). */
const MARKS = {
  connected: { derived: ['connected', 'connectionState'] },
  quarantined: { derived: ['quarantined'] },
  maintenance: { derived: ['maintenance.active'] },
  hostname: { derived: ['hostname'] },
  capabilities: { derived: ['capabilities'] },
  connection: {
    derived: [
      'connected',
      'connectionState',
      'connectedSince',
      'lastSeenAt',
      'runnerVersion',
      'upgradingFrom',
      'upgradingTo',
      'upgradingSince',
    ],
  },
  quarantine: { derived: ['quarantineReason', 'quarantinedAt'] },
  inUse: { derived: ['used', 'slotsTotal'] },
  total: { derived: ['slotsTotal', 'slots'] },
  slots: { derived: ['used', 'reservations', 'maximums'] },
  checked: { derived: ['login.checkedAt'] },
  login: { derived: ['login', 'harnessLogins'] },
  command: { derived: ['loginCommand', 'kimiLoginCommand', 'agyLoginCommand', 'harnessLogins'] },
  health: { derived: ['lastHealthCheckOk'] },
  healthAt: { derived: ['lastHealthCheckAt'] },
  memory: { derived: ['memory'] },
  nodeMemory: {
    derived: [
      'memory.memoryTotalBytes',
      'memory.memoryAvailableBytes',
      'memory.swapTotalBytes',
      'memory.swapFreeBytes',
      'memory.memoryPressureFullAvg300',
    ],
  },
  reserve: { derived: ['memory.nodeMemoryReserveBytes', 'memory.nodeMemoryReserveSource'] },
  gitMirror: { derived: ['gitMirror'] },
  artifactsMirror: { derived: ['artifactsMirror'] },
  imageMirror: { derived: ['imageMirror'] },
  check: { derived: ['checks'] },
  leaseDetail: { derived: ['detail'] },
  releaseMemory: { derived: ['releaseMemory'] },
  leaseMemory: { derived: ['releaseMemory'] },
  leaseState: { derived: ['state', 'detail'] },
  leaseAge: { derived: ['state', 'requestedAt', 'grantedAt'] },
  save: {
    derived: [
      'description',
      'reservations',
      'slots.setting',
      'memory.nodeMemoryReserveBytes',
      'memory.nodeMemoryReserveSource',
      'gitMirror',
      'artifactsMirror',
      'imageMirror',
      'releaseMemory',
    ],
  },
  deleteLabel: { derived: ['name'] },
} as const;
