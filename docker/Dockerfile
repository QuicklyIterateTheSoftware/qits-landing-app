# qits-landing — an Angular SSR application that serves itself, in one image and with no JVM.
#
# THIS BUILD IS SELF-CONTAINED, and that is the `app` archetype's one deliberate divergence from
# java-service's shape. `.config/qits/release.yml`'s release slot runs `buildctl` and nothing else —
# no pre-built `dist/` is COPY'd in — so the `npm ci` and the `npm run build` happen HERE. The
# consequence is the point: the image a person builds with `docker build` on a workstation and the
# image CI builds through the platform builder are produced by the same instructions, so there is no
# build that only one of them can run.
#
# The context is the repository ROOT and this file is found under `docker/`, which is what
# `buildctl --local context=. --local dockerfile=docker` says. `docker build -f docker/Dockerfile .`
# from the repository root is the workstation spelling of the same two facts.
#
# WHAT THE RELEASE STEP HANDS THE BUILDER, and why each arrives the way it does:
#
#   ARG QITS_DOMAIN             the platform's public domain (qits-731). The two npm roots — the
#                               hosted registry serving the @qits scope and the npmjs cache — are
#                               both code under it, derived in the RUN below.
#   ARG QITS_NPM_REGISTRY_URL   the step's npm READ urls (qits-3004): the platform's two roots, or
#   ARG QITS_NPM_PROXY_URL      the node's mirror when the runner routed the lease there. Empty on a
#                               workstation, where the QITS_DOMAIN derivations stand in.
#   ARG QITS_NPM_REPLACE_REGISTRY_HOST
#                               `always` on a routed lease, `npmjs` otherwise (qits-3322): written
#                               as npm's `replace-registry-host` so the lockfile's tarballs are read
#                               through the node's mirror too. Empty writes nothing: npm's default.
#   --secret id=qits-npm-token  a CREDENTIAL. A build arg is written into the image history and this
#                               image is pullable, so a token passed that way would ship with it.
#
# THE SECRET IS MOUNTED AS A FILE (`/run/secrets/<id>`), never `env=`: the `env=` mount form needs a
# dockerfile frontend the BUILDER picks, and under the platform builder the frontend is the
# builder's choice rather than this file's. The bare file mount is served identically by every
# frontend version. qits-ci-service's own Dockerfile writes that call out at length.
#
# AN ABSENT OR EMPTY SECRET IS NO LONGER A SUPPORTED STATE: both registries answer 401 anonymously
# (qits-731), so a run that mints no token fails the install rather than falling back to an anonymous
# read. The release step always writes the file, empty or not; this Dockerfile still writes NO
# `_authToken` line at all when it is empty, rather than one with nothing after `Bearer `, because
# that at least fails with npm naming the host instead of a silently wrong credential.

# ---------------------------------------------------------------------------------------------
# BUILD STAGE
#
# node 24, not the workstation's 22, and the floor is Angular 22's own: `@angular/cli@22` declares
# `node: ^22.22.3 || ^24.15.0 || >=26.0.0`. The `24-alpine` tag can only move forward inside major
# 24, so it can never drift below 24.15.0 — which is what makes a floating minor safe here where a
# floating MAJOR would not be. Nothing in this file may depend on node 22: this image is built by CI
# on a node-24 builder and by a person on whatever their docker daemon pulls, and the workstation's
# node is neither.
FROM node:24-alpine AS build

# ONE INPUT: the platform's public domain (qits-731). Both npm roots are code under it — the hosted
# registry serving the @qits scope and the npmjs pull-through cache — derived in the RUN below, not
# read off a per-environment address. `wohlben.eu` is the live platform's, so a bare `docker build`
# on a workstation needs no flag.
ARG QITS_DOMAIN=wohlben.eu

WORKDIR /src

# The whole tree, minus what `.dockerignore` withholds — `node_modules`, `dist` and, load-bearingly,
# the committed `.npmrc`, which would outrank the `~/.npmrc` written below and send every request to
# a registry this build has no credential for.
COPY . .

# THE LOCKFILE IS INSTALLED EXACTLY AS COMMITTED (qits-731): package-lock.json and .npmrc are
# published through the public hosts already, the same pair this build derives below, so there is no
# origin left to rewrite. `npm ci` needs only a credential, which arrives from the secret mount.
#
# THE `_authToken` KEY MUST MATCH THE REGISTRY URL EXACTLY, TRAILING SLASH INCLUDED. npm looks the
# token up under the scheme-less form of the registry it is about to dial and does not normalise the
# two ends together, so a dropped slash is a silent anonymous install (measured on npm 10.9.8;
# npm-library.yml's header carries it). `#*:` strips the scheme whether it is http or https.
#
# THE MIRROR GETS THE TOKEN TOO: it no longer answers anonymous reads (2026-09-29).
#
# THE READS GO WHERE THE STEP'S OWN DO (qits-3322). The release step hands in its npm read urls,
# which on a node with the artifacts mirror on name that node's mirror, and its decision for
# `replace-registry-host`: `npm ci` fetches every tarball from the lockfile's `resolved` url, which
# names the platform hosts, so routing the registries alone would still download each one from the
# platform; `always` swaps each onto the default registry's host (the @qits scope's too) and the node
# mirror answers by the lockfile's own path. The lockfile is not rewritten. The `_authToken` lines
# stay keyed on the platform urls: the node mirror is plain http, needs no token (it reads upstream
# with its own), and so is sent none. With no args — a workstation build — nothing changes.
#
# THE SOURCE MAPS LEAVE THE BUNDLE HERE TOO (qits-2767). The production build writes HIDDEN maps
# (angular.json `sourceMap.hidden`): no script names one, so a browser never asks, and the map sits
# beside its script as `<file>.js.map`. They are moved, flat, into `/src/sourcemaps/` for the
# `sourcemaps` stage below and so the runtime stage's COPY of `dist/` carries none: a map left in
# `browser/` is a map `express.static` would hand out. The server bundle's maps are deleted — nothing
# publishes them (the node server's logs feed no issue).
#
# FLAT IS THE CONTRACT. qits-observability looks a map up by the frame URL's basename plus `.map`,
# so two maps with one basename would make one of them unreachable; that fails the build here rather
# than publishing a site where one of them silently lost. An empty move fails too: the release
# declares `@sourcemaps/qits-landing`, and the app recipe would fail on an empty export anyway, but
# a workstation `docker build` should say so at the same line.
#
# IN THE RUN THAT BUILDS, not in one of its own (qits-5240). There the maps would lie in a lower layer,
# and to move one overlayfs copies the whole file up and syncs it to disk, one after the other: on a
# node whose disk syncs slowly that took up to 405 s of a release, five times the build. Here a move
# is a rename.
ARG QITS_NPM_REGISTRY_URL
ARG QITS_NPM_PROXY_URL
ARG QITS_NPM_REPLACE_REGISTRY_HOST
RUN --mount=type=secret,id=qits-npm-token \
    hosted_url="https://registry.qits.$QITS_DOMAIN/artifacts/npm/npm/"; \
    proxy_url="https://registry.qits.$QITS_DOMAIN/artifacts/npm/npmjs/"; \
    token=$(cat /run/secrets/qits-npm-token 2>/dev/null || true); \
    ( umask 077; \
      printf 'registry=%s\n@qits:registry=%s\n' \
        "${QITS_NPM_PROXY_URL:-$proxy_url}" "${QITS_NPM_REGISTRY_URL:-$hosted_url}" > ~/.npmrc; \
      [ -n "$QITS_NPM_REPLACE_REGISTRY_HOST" ] && printf 'replace-registry-host=%s\n' \
        "$QITS_NPM_REPLACE_REGISTRY_HOST" >> ~/.npmrc; \
      [ -n "$token" ] && printf '%s:_authToken=%s\n%s:_authToken=%s\n' \
        "${hosted_url#*:}" "$token" \
        "${proxy_url#*:}" "$token" >> ~/.npmrc; ) ; \
    npm ci --no-audit --no-fund && npm run build || exit; \
    set -eu; \
    out=dist/qits-landing-app; \
    mkdir -p /src/sourcemaps; \
    find "$out/browser" -type f -name '*.map' > /tmp/maps; \
    [ -s /tmp/maps ] || { echo "the production build wrote no source map under $out/browser" >&2; exit 1; }; \
    dupes=$(sed 's#.*/##' /tmp/maps | sort | uniq -d); \
    [ -z "$dupes" ] || { echo "two source maps share a basename: $dupes" >&2; exit 1; }; \
    while read -r map; do mv "$map" /src/sourcemaps/; done < /tmp/maps; \
    find "$out" -type f -name '*.map' -delete; \
    if find "$out/browser" -type f -name '*.js' -exec grep -l '^//# sourceMappingURL=' {} + | grep -q .; then \
      echo "a browser script names its source map; the maps must be hidden" >&2; exit 1; \
    fi

# ---------------------------------------------------------------------------------------------
# SOURCEMAPS STAGE (qits-2767)
#
# The browser bundle's hidden maps, flat at the stage's root, and nothing else. The `app` recipe
# exports exactly this target after the image push (`buildctl --opt target=sourcemaps --output
# type=local,dest=.qits-sourcemaps`) and the release publishes the directory as the docs site
# `@sourcemaps/qits-landing` at its version, read by qits-observability with a bearer. BuildKit
# reuses the build stage solved for the image, so these are the pushed bundle's maps.
#
# It sits BEFORE the runtime stage on purpose: an untargeted build — the image push, a workstation
# `docker build` — builds the LAST stage, which must stay runtime.
FROM scratch AS sourcemaps
COPY --from=build /src/sourcemaps/ /

# ---------------------------------------------------------------------------------------------
# RUNTIME STAGE
#
# THE BUNDLE CARRIES NO node_modules, AND THAT IS MEASURED RATHER THAN HOPED FOR. `outputMode:
# server` bundles every third-party dependency — express and @angular/ssr included — into
# `server/server.mjs`; the only bare specifiers left in it are node builtins (`node:module`, `path`,
# `process`, `url`). Verified by running the built server from a directory with no `node_modules` in
# or above it. So there is no `npm ci --omit=dev` here, and adding one would install a tree nothing
# imports.
#
# If a future change externalises a dependency, this is the line that breaks — loudly, at
# `ERR_MODULE_NOT_FOUND` on the first boot, which the health gate turns into a rolled-back
# deployment rather than a silent one.
FROM node:24-alpine AS runtime

# CURL IS PART OF THE DEPLOYABLE, NOT A CONVENIENCE. The deployer's swarm health gate is the shell
# string `curl -fsS http://localhost:8080<health_path> || exit 1` and it runs INSIDE this container,
# not from outside it — see SwarmDeploymentDriverTest in qits-deployments-platform-service. So
# `health_path: /landing/health` in `.config/qits/deployments.yml` and this line are one decision
# spelled twice: the path is only reachable if the binary that dials it is in the image. Without it
# the probe exits 127 on every interval, `--update-failure-action rollback` fires, and the
# deployment is killed as unhealthy after the server has come up and logged that it is listening.
#
# THIS IS THE FIRST IMAGE ON THE ESTATE THAT HAS TO SAY IT, which is why nobody had hit it before.
# Every sibling runs `ubi-minimal`, which ships curl, so the gate's assumption has always been paid
# for by the base image. `node:24-alpine` carries busybox — `wget` is there, `curl` is not at all —
# and an `-app` is the first role whose base is not the Red Hat one.
#
# AND IT IS NOT SOLVED WITH `health_cmd:` + wget. `deployments.yml` already argues that case:
# `health_cmd:` exists for a deployable with NO HTTP surface at all (postgres, which has neither
# curl nor anything on 8080). A node server answers a path, so it states a path — and an image that
# states a path owes the probe its binary.
RUN apk add --no-cache curl

# NON-ROOT, like every other image on the estate. The node images ship a `node` user (uid 1000)
# already, so there is nothing to create — and the bundle is read-only to it, which is right: this
# process writes nothing.
WORKDIR /app
# No `.map` arrives with it: the build stage moved the browser maps to /src/sourcemaps/ and deleted
# the server's (qits-2767).
COPY --from=build --chown=root:root /src/dist/qits-landing-app ./

ENV NODE_ENV=production

# 8080, AND IT IS THE SAME 8080 `src/server.ts` DEFAULTS TO. `DeploymentSpecParser`'s
# `DEFAULT_UPSTREAM_PORT` is 8080, so `.config/qits/deployments.yml` states no `upstream_port:` and
# the three agree by arithmetic rather than by a key that can drift. Stated as ENV as well as in the
# code so `docker inspect` answers the question too.
ENV PORT=8080
# 443: HTTPS with the platform certificate, when the deployer hands it over (`tls: wildcard`,
# qits-3260). The `node` user binds it: Docker 20.10 and later sets
# `net.ipv4.ip_unprivileged_port_start=0` in a container with its own network namespace.
EXPOSE 8080 443

# The node user (1000) with the root group: the platform mounts the certificate secrets as root:root 0440.
USER 1000:0

# `server/server.mjs` is what `outputMode: server` emits, under the angular.json project name. The
# path is spelled a second time in package.json's `serve:ssr` script; they move together.
CMD ["node", "server/server.mjs"]
