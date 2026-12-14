import type { PlatformApp } from '$core/platform/platform-origins';
import type { ReleaseArtifact } from './release-request.consumes';

/**
 * Addresses for a release (ported from qits-projects-frontend's `release-artifact-links` and the
 * detail page's links): pages of this app, or an application and a path below its origin, which
 * the page joins with `PlatformOrigins.page(app)` (an SBOM on qits-artifacts' wire address).
 */

/**
 * A link to another application: its label, and where, when it can be spelled. One with no `app`
 * and a `path` is a page of this app (`path` is its address from the root); `release` then names
 * the release whose deployment requests it opens (qits-2323), `adoption` the release whose
 * adoption page it opens (qits-2333), and `artifact` the published artifact whose page below its
 * repository it opens (qits-3040), `tag` the Code page at a released tag and `commit` a commit's
 * page (qits-3051; both opened qits-githost-frontend before), for the page's exit.
 */
export interface AppLink {
  readonly label: string;
  readonly app?: PlatformApp;
  readonly path?: string;
  readonly release?: { readonly repoId: string; readonly version: string };
  readonly adoption?: { readonly repository: string; readonly version: string };
  readonly artifact?: ArtifactPage;
  readonly tag?: { readonly repository: string; readonly tag: string };
  readonly commit?: { readonly repository: string; readonly sha: string };
}

/**
 * A published artifact's page in this app, below the repository that publishes it (qits-2477):
 * `projects/<slug>/components/<repo>/artifacts/<store>/<images|packages|maven-packages>/<name>`.
 */
export interface ArtifactPage {
  readonly kind: 'image' | 'npm' | 'maven';
  readonly repo: string;
  readonly store: string;
  readonly name: string;
}

/** The address of `page` in project `slug`, each segment encoded. */
function artifactPath(slug: string, page: ArtifactPage): string {
  const segment = {
    image: 'images',
    npm: 'packages',
    maven: 'maven-packages',
  }[page.kind];
  return (
    `/projects/${encodeURIComponent(slug)}/components/${encodeURIComponent(page.repo)}` +
    `/artifacts/${encodeURIComponent(page.store)}/${segment}/${encodeURIComponent(page.name)}`
  );
}

/** A link to `page` in project `slug`, named `label`. */
function artifactPageLink(label: string, slug: string, page: ArtifactPage): AppLink {
  return { label, path: artifactPath(slug, page), artifact: page };
}

const IMAGE_STORE = 'qits';

/**
 * Where a published artifact can be looked at: an image or a Maven or npm package on its page in
 * this app, below `repo`, the repository that published it (qits-3040; it was qits-artifacts' own
 * explorer), its SBOM (qits-artifacts' wire address, not scoped), and docs or user flows in this
 * app's docs reader at the released version (qits-2337, `readerPath`). An image's store is its
 * namespace (`qits/qits-ci` is `qits-ci` in `qits`), as the repository's Artifacts page has it. A
 * type nothing serves is a name without a link.
 */
export function artifactLinks(
  artifact: ReleaseArtifact,
  slug: string,
  repo: string,
): readonly AppLink[] {
  const name = artifact.name ?? '';
  const version = artifact.version ?? '';
  const page = (kind: ArtifactPage['kind'], store: string, inStore: string) =>
    slug && repo && inStore
      ? artifactPageLink(name, slug, { kind, repo, store, name: inStore })
      : { label: name };
  switch (artifact.type) {
    case 'docker': {
      const slash = name.indexOf('/');
      const image =
        slash > 0
          ? page('image', name.slice(0, slash), name.slice(slash + 1))
          : page('image', IMAGE_STORE, name);
      return [
        image,
        { label: 'SBOM', app: 'artifacts', path: `/artifacts/sboms/docker/${name}/-/${version}` },
      ];
    }
    case 'maven':
      return [
        page('maven', 'maven', name),
        { label: 'SBOM', app: 'artifacts', path: `/artifacts/sboms/maven/${name}/-/${version}` },
      ];
    case 'npm':
      return [page('npm', 'npm', name)];
    case 'docs':
    case 'userflows':
      return name && version && slug
        ? [{ label: name, path: readerPath(slug, name, version) }]
        : [{ label: name }];
    default:
      return [{ label: name }];
  }
}

/**
 * The docs reader's address of `site` at `version` in project `slug` (qits-2337):
 * `/projects/<slug>/docs/read/<site>/-/<version>`, the site one segment with its `/` escaped, as
 * the reader's own links name it (`@` stays literal, as the router writes it). That address redirects
 * to the reader under the site's publisher (qits-2486), which this page does not need to know.
 */
export function readerPath(slug: string, site: string, version: string): string {
  const segment = (value: string) => encodeURIComponent(value).replace(/%40/g, '@');
  return `/projects/${segment(slug)}/docs/read/${segment(site)}/-/${segment(version)}`;
}

/**
 * The release's own links: its tag on this app's Code page and its released commit's page (both
 * under its repository, qits-3051), its deployment requests in this app's Deployments section
 * (only when something deploys it, qits-2323), and its adoption (how far it got downstream) under
 * its repository in this app (qits-2333, qits-2489; it replaces the retired release train in
 * qits-maintenance-frontend).
 */
export function releaseLinks(input: {
  readonly slug: string;
  readonly repoId?: string;
  readonly repoName?: string | null;
  readonly version?: string | null;
  readonly releasedSha?: string | null;
  readonly deployable: boolean;
}): readonly AppLink[] {
  const links: AppLink[] = [];
  const { version, repoName } = input;
  const repo = (rest: string) =>
    `/projects/${encodeURIComponent(input.slug)}/components/${encodeURIComponent(repoName ?? '')}${rest}`;
  if (version && repoName) {
    links.push({
      label: 'View the tag in Code',
      path: repo(`/code?tag=${encodeURIComponent(version)}`),
      tag: { repository: repoName, tag: version },
    });
  }
  if (input.releasedSha && repoName) {
    links.push({
      label: 'The released commit',
      path: repo(`/commits/${encodeURIComponent(input.releasedSha)}`),
      commit: { repository: repoName, sha: input.releasedSha },
    });
  }
  if (version && input.deployable && input.repoId) {
    links.push({
      label: 'The deployment of this release',
      path:
        `/projects/${encodeURIComponent(input.slug)}/deployments/requests/by-release/` +
        `${encodeURIComponent(input.repoId)}/${encodeURIComponent(version)}`,
      release: { repoId: input.repoId, version },
    });
  }
  if (version && repoName) {
    links.push({
      label: 'Adoption of this release',
      path: repo(`/adoption/${encodeURIComponent(version)}`),
      adoption: { repository: repoName, version },
    });
  }
  return links;
}
