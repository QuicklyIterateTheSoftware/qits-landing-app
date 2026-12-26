import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { exit, outcomes, QitsExit } from '@qits/angular';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';

/**
 * A released version of a repository, as a link to the release request that released it (qits-5227)
 * when the shell's list of the project's requests (`ProjectReleaseRequests`: the open ones and the
 * newest ended ones) holds that request; plain text otherwise. On a request opened under its
 * repository (`repo`) the link stays there, as the page's other ones do.
 */
@Component({
  selector: 'app-released-version',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsExit],
  template: `
    @if (requestId(); as requestId) {
      @if (repo(); as repo) {
        <a
          class="text-accent no-underline hover:underline"
          [qitsExit]="relatedInRepository.comparedWith"
          [exitParams]="{ slug: slug(), repo: repo, requestId: requestId }"
          >{{ version() }}</a
        >
      } @else {
        <a
          class="text-accent no-underline hover:underline"
          [qitsExit]="related.comparedWith"
          [exitParams]="{ slug: slug(), requestId: requestId }"
          >{{ version() }}</a
        >
      }
    } @else {
      <span>{{ version() }}</span>
    }
  `,
})
export class ReleasedVersion {
  private readonly project = inject(ProjectReleaseRequests);

  readonly version = input.required<string>();
  /** The repository's name, as a request carries it. */
  readonly repoName = input.required<string | null | undefined>();
  /** The project's slug. */
  readonly slug = input.required<string>();
  /** The repository the page is opened under; undefined under the project. */
  readonly repo = input<string | undefined>(undefined);

  protected readonly requestId = computed(
    () =>
      this.project
        .requests()
        .find(({ version, repoName }) => version === this.version() && repoName === this.repoName())
        ?.qualifiedId,
  );

  protected readonly related = outcomes('open-related-release-request', {
    comparedWith: exit('projects/:slug/releases/requests/:requestId'),
  });

  protected readonly relatedInRepository = outcomes('open-related-repository-release-request', {
    comparedWith: exit('projects/:slug/components/:repo/release-requests/:requestId'),
  });
}
