import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  PLATFORM_ID,
} from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { formatBytes } from '$core/artifacts/artifact-listings';
import { READ_FORBIDDEN, readForbidden } from '$core/nodes/nodes-refusals';
import type {
  ManagedConfigEntry,
  ManagedImageEntry,
  ManagedSecretEntry,
  ManagedVolumeEntry,
} from '$core/nodes/nodes.consumes';
import {
  NODE_CONFIGS,
  NODE_IMAGES,
  NODE_SECRETS,
  NODE_VOLUMES,
} from '$core/nodes/nodes.operations';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/** Shortens a Docker digest or id to 12 characters. */
function shortDockerId(id: string): string {
  return id.replace(/^sha256:/, '').slice(0, 12);
}

const MARKS = {
  imageSize: { derived: ['sizeBytes'] },
  imageId: { derived: ['id', 'digest'] },
  volumeSize: { derived: ['sizeBytes'] },
  volumeUnused: { derived: ['unused'] },
  volumeUsedBy: { derived: ['usedBy'] },
  configId: { derived: ['id'] },
  configCreated: { derived: ['createdAt'] },
  configUpdated: { derived: ['updatedAt'] },
  configUsedBy: { derived: ['usedBy'] },
} as const;

/**
 * The four platform-only lists of what the node's agent manages (qits-5352, nodes-20):
 * Images, Volumes, Configs and Secrets (names only — never any secret value).
 *
 * Each list is its own `qitsResource`, reloaded on the page's Refresh, and handles empty state,
 * 403 refusal and load failure with Retry independently. Every table scrolls horizontally inside
 * its own box so the page stays within 390 px on a phone.
 */
@Component({
  selector: 'app-node-managed',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, EmptyText, LoadFailure, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <section aria-labelledby="managed-heading" class="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div>
        <h2 id="managed-heading" class="m-0 mb-1 text-base font-semibold">Platform resources</h2>
        <p class="m-0 text-sm text-fg-soft">
          What the platform manages on this node: images, volumes, Swarm configs and secret names.
        </p>
      </div>

      <!-- Images -->
      <section aria-labelledby="managed-images-heading" data-managed-images>
        <h3 id="managed-images-heading" class="m-0 mb-2 text-sm font-semibold">Images</h3>
        @if (imagesForbidden()) {
          <p
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="alert"
          >
            {{ readForbiddenText }}
          </p>
        } @else {
          <ui-load-failure
            message="The images could not be read."
            [class.hidden]="imagesState() !== 'error'"
            (retry)="imagesRead.reload()"
          />
          <ui-spinner
            [state]="imagesState()"
            class="min-h-10"
            [class.hidden]="imagesState() === 'error'"
          >
            @if (images().length) {
              <div class="relative overflow-x-auto">
                <table class="w-full border-collapse text-left text-sm" aria-label="Images">
                  <thead>
                    <tr class="border-b border-line text-xs text-fg-muted">
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Repository</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Tag</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Size</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Containers</th>
                      <th scope="col" class="py-1.5 font-semibold">ID</th>
                    </tr>
                  </thead>
                  <tbody [qitsEntityList]="imagesRead">
                    @for (image of images(); track image.id) {
                      <tr
                        class="border-b border-line-subtle align-top"
                        [qitsEntity]="image"
                        entityKey="id"
                        [entitySource]="imagesRead"
                        [attr.data-image]="image.id"
                      >
                        <td
                          class="py-1.5 pr-3 font-mono text-xs break-all"
                          [fieldOf]="image"
                          qitsField="repository"
                        >
                          {{ image.repository || '–' }}
                        </td>
                        <td
                          class="py-1.5 pr-3 font-mono text-xs whitespace-nowrap"
                          [fieldOf]="image"
                          qitsField="tag"
                        >
                          {{ image.tag || '–' }}
                        </td>
                        <td
                          class="py-1.5 pr-3 whitespace-nowrap tabular-nums"
                          [fieldOf]="image"
                          [qitsField]="marks.imageSize"
                        >
                          {{ bytes(image.sizeBytes) }}
                        </td>
                        <td
                          class="py-1.5 pr-3 tabular-nums"
                          [fieldOf]="image"
                          qitsField="containers"
                        >
                          {{ image.containers }}
                        </td>
                        <td
                          class="py-1.5 font-mono text-xs whitespace-nowrap text-fg-muted"
                          [attr.title]="image.digest || image.id"
                          [fieldOf]="image"
                          [qitsField]="marks.imageId"
                        >
                          {{ shortId(image.id) }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p uiEmptyText class="m-0 text-sm text-fg-muted" [qitsEntityList]="imagesRead">
                No platform images reported on this node.
              </p>
            }
          </ui-spinner>
        }
      </section>

      <!-- Volumes -->
      <section aria-labelledby="managed-volumes-heading" data-managed-volumes>
        <h3 id="managed-volumes-heading" class="m-0 mb-2 text-sm font-semibold">Volumes</h3>
        @if (volumesForbidden()) {
          <p
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="alert"
          >
            {{ readForbiddenText }}
          </p>
        } @else {
          <ui-load-failure
            message="The volumes could not be read."
            [class.hidden]="volumesState() !== 'error'"
            (retry)="volumesRead.reload()"
          />
          <ui-spinner
            [state]="volumesState()"
            class="min-h-10"
            [class.hidden]="volumesState() === 'error'"
          >
            @if (volumes().length) {
              <div class="relative overflow-x-auto">
                <table class="w-full border-collapse text-left text-sm" aria-label="Volumes">
                  <thead>
                    <tr class="border-b border-line text-xs text-fg-muted">
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Name</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Kind</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Driver</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Size</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">State</th>
                      <th scope="col" class="py-1.5 font-semibold">Used by</th>
                    </tr>
                  </thead>
                  <tbody [qitsEntityList]="volumesRead">
                    @for (volume of volumes(); track volume.name) {
                      <tr
                        class="border-b border-line-subtle align-top"
                        [qitsEntity]="volume"
                        entityKey="name"
                        [entitySource]="volumesRead"
                        [attr.data-volume]="volume.name"
                      >
                        <td
                          class="py-1.5 pr-3 font-mono text-xs break-all"
                          [fieldOf]="volume"
                          qitsField="name"
                        >
                          {{ volume.name }}
                        </td>
                        <td
                          class="py-1.5 pr-3 whitespace-nowrap"
                          [fieldOf]="volume"
                          qitsField="kind"
                        >
                          {{ volume.kind }}
                        </td>
                        <td
                          class="py-1.5 pr-3 whitespace-nowrap text-fg-soft"
                          [fieldOf]="volume"
                          qitsField="driver"
                        >
                          {{ volume.driver }}
                        </td>
                        <td
                          class="py-1.5 pr-3 whitespace-nowrap tabular-nums"
                          [fieldOf]="volume"
                          [qitsField]="marks.volumeSize"
                        >
                          {{ volume.sizeBytes === null ? '–' : bytes(volume.sizeBytes) }}
                        </td>
                        <td class="py-1.5 pr-3 whitespace-nowrap">
                          <ui-chip
                            [label]="volume.unused ? 'unused' : 'in use'"
                            [tone]="volume.unused ? 'waiting' : 'ok'"
                            [fieldOf]="volume"
                            [qitsField]="marks.volumeUnused"
                          />
                        </td>
                        <td
                          class="py-1.5 font-mono text-xs break-all text-fg-soft"
                          [fieldOf]="volume"
                          [qitsField]="marks.volumeUsedBy"
                        >
                          {{ volume.usedBy.length ? volume.usedBy.join(', ') : '–' }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p uiEmptyText class="m-0 text-sm text-fg-muted" [qitsEntityList]="volumesRead">
                No platform volumes reported on this node.
              </p>
            }
          </ui-spinner>
        }
      </section>

      <!-- Configs -->
      <section aria-labelledby="managed-configs-heading" data-managed-configs>
        <h3 id="managed-configs-heading" class="m-0 mb-2 text-sm font-semibold">Configs</h3>
        @if (configsForbidden()) {
          <p
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="alert"
          >
            {{ readForbiddenText }}
          </p>
        } @else {
          <ui-load-failure
            message="The configs could not be read."
            [class.hidden]="configsState() !== 'error'"
            (retry)="configsRead.reload()"
          />
          <ui-spinner
            [state]="configsState()"
            class="min-h-10"
            [class.hidden]="configsState() === 'error'"
          >
            @if (configs().length) {
              <div class="relative overflow-x-auto">
                <table class="w-full border-collapse text-left text-sm" aria-label="Configs">
                  <thead>
                    <tr class="border-b border-line text-xs text-fg-muted">
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Name</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">ID</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Created</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Updated</th>
                      <th scope="col" class="py-1.5 font-semibold">Used by</th>
                    </tr>
                  </thead>
                  <tbody [qitsEntityList]="configsRead">
                    @for (config of configs(); track config.id) {
                      <tr
                        class="border-b border-line-subtle align-top"
                        [qitsEntity]="config"
                        entityKey="id"
                        [entitySource]="configsRead"
                        [attr.data-config]="config.id"
                      >
                        <td
                          class="py-1.5 pr-3 font-mono text-xs break-all"
                          [fieldOf]="config"
                          qitsField="name"
                        >
                          {{ config.name }}
                        </td>
                        <td
                          class="py-1.5 pr-3 font-mono text-xs whitespace-nowrap text-fg-muted"
                          [attr.title]="config.id"
                          [fieldOf]="config"
                          [qitsField]="marks.configId"
                        >
                          {{ shortId(config.id) }}
                        </td>
                        <td
                          class="py-1.5 pr-3 whitespace-nowrap"
                          [fieldOf]="config"
                          [qitsField]="marks.configCreated"
                        >
                          {{ minute(config.createdAt ?? undefined) || '–' }}
                        </td>
                        <td
                          class="py-1.5 pr-3 whitespace-nowrap"
                          [fieldOf]="config"
                          [qitsField]="marks.configUpdated"
                        >
                          {{ minute(config.updatedAt ?? undefined) || '–' }}
                        </td>
                        <td
                          class="py-1.5 font-mono text-xs break-all text-fg-soft"
                          [fieldOf]="config"
                          [qitsField]="marks.configUsedBy"
                        >
                          {{ config.usedBy.length ? config.usedBy.join(', ') : '–' }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p uiEmptyText class="m-0 text-sm text-fg-muted" [qitsEntityList]="configsRead">
                No platform configs reported on this node.
              </p>
            }
          </ui-spinner>
        }
      </section>

      <!-- Secrets (names only) -->
      <section aria-labelledby="managed-secrets-heading" data-managed-secrets>
        <h3 id="managed-secrets-heading" class="m-0 mb-2 text-sm font-semibold">Secrets</h3>
        @if (secretsForbidden()) {
          <p
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="alert"
          >
            {{ readForbiddenText }}
          </p>
        } @else {
          <ui-load-failure
            message="The secrets could not be read."
            [class.hidden]="secretsState() !== 'error'"
            (retry)="secretsRead.reload()"
          />
          <ui-spinner
            [state]="secretsState()"
            class="min-h-10"
            [class.hidden]="secretsState() === 'error'"
          >
            @if (secrets().length) {
              <ul
                class="m-0 flex flex-wrap gap-2 list-none p-0"
                aria-label="Secrets"
                [qitsEntityList]="secretsRead"
              >
                @for (secret of secrets(); track secret.name) {
                  <li
                    class="rounded-md border border-line bg-surface-subtle px-2.5 py-1 font-mono text-xs break-all"
                    [qitsEntity]="secret"
                    entityKey="name"
                    [entitySource]="secretsRead"
                    [fieldOf]="secret"
                    qitsField="name"
                    [attr.data-secret]="secret.name"
                  >
                    {{ secret.name }}
                  </li>
                }
              </ul>
            } @else {
              <p uiEmptyText class="m-0 text-sm text-fg-muted" [qitsEntityList]="secretsRead">
                No platform secrets reported on this node.
              </p>
            }
          </ui-spinner>
        }
      </section>
    </section>
  `,
})
export class NodeManaged {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The node's name, as its target is called. */
  readonly node = input.required<string>();

  protected readonly marks = MARKS;
  protected readonly readForbiddenText = READ_FORBIDDEN;
  protected readonly bytes = formatBytes;
  protected readonly shortId = shortDockerId;
  protected readonly minute = utcMinute;

  private readonly params = () =>
    this.browser && this.node() ? { path: { node: this.node() } } : undefined;

  protected readonly imagesRead = qitsResource(NODE_IMAGES, this.params);
  protected readonly volumesRead = qitsResource(NODE_VOLUMES, this.params);
  protected readonly configsRead = qitsResource(NODE_CONFIGS, this.params);
  protected readonly secretsRead = qitsResource(NODE_SECRETS, this.params);

  protected readonly images = computed(
    (): readonly ManagedImageEntry[] =>
      (this.imagesRead.hasValue() ? this.imagesRead.value()?.images : undefined) ?? [],
  );
  protected readonly volumes = computed(
    (): readonly ManagedVolumeEntry[] =>
      (this.volumesRead.hasValue() ? this.volumesRead.value()?.volumes : undefined) ?? [],
  );
  protected readonly configs = computed(
    (): readonly ManagedConfigEntry[] =>
      (this.configsRead.hasValue() ? this.configsRead.value()?.configs : undefined) ?? [],
  );
  protected readonly secrets = computed(
    (): readonly ManagedSecretEntry[] =>
      (this.secretsRead.hasValue() ? this.secretsRead.value()?.secrets : undefined) ?? [],
  );

  protected readonly imagesState = computed(() => loadState(this.imagesRead));
  protected readonly volumesState = computed(() => loadState(this.volumesRead));
  protected readonly configsState = computed(() => loadState(this.configsRead));
  protected readonly secretsState = computed(() => loadState(this.secretsRead));

  protected readonly imagesForbidden = computed(() => readForbidden(this.imagesRead));
  protected readonly volumesForbidden = computed(() => readForbidden(this.volumesRead));
  protected readonly configsForbidden = computed(() => readForbidden(this.configsRead));
  protected readonly secretsForbidden = computed(() => readForbidden(this.secretsRead));

  /** Reads all four platform resource lists again. */
  reload(): void {
    this.imagesRead.reload();
    this.volumesRead.reload();
    this.configsRead.reload();
    this.secretsRead.reload();
  }
}
