# qits-landing-app

The platform's landing page: an **Angular SSR application that serves itself**, shipped as one
container image and deployed as the application `qits-landing` at `landing.<env>.<domain>`.

It is the estate's first `-app`. The role is defined by what a repository PUBLISHES, not by how it
is written:

| role       | publishes                                      | release recipe     |
| ---------- | ---------------------------------------------- | ------------------ |
| `jslib`    | a package on the `@qits` scope                 | `npm-library.yml`  |
| `frontend` | a bundle a service carries at `src/main/webui` | `spa-frontend.yml` |
| `app`      | **an image the platform deploys on its own**   | `app.yml`          |

## The one claim this repository exists to keep

**The page's visible text is in the SERVER-RENDERED html.** Not prerendered at build time, not
filled in by the browser: rendered by the node process, per request.

```
curl -s http://localhost:8080/ | grep -o 'The qits platform'
```

Three things make that true and each is easy to undo:

- `src/app/app.routes.server.ts` says `RenderMode.Server`, where the Angular scaffold says
  `RenderMode.Prerender`. Prerender writes the html during `ng build` and serves it as a static
  file — the text would be in the response and would prove nothing about the server.
- the page's own text lives in its template, not behind a fetch. Data that needs the visitor's
  session — the project list — loads in the browser: the server render holds no token to send,
  so it renders the heading and a loading state.
- every backend call goes through a client generated from that service's `docs/openapi.yml`, so a
  wrong path, parameter or field is a compile error. `npm run generate:api` regenerates
  `src/app/api/<service>/` from the sibling checkouts in the wrapper; `openapi-ts.config.ts` lists
  the services. Commit the result: CI builds this repository without its siblings. nodes-control is
  another project's repository, so its client is regenerated only when `QITS_NODES_CONTROL` names a
  checkout of it.
- `app.spec.ts` asserts on the rendered DOM rather than on a string, so the claim fails in CI
  rather than in a deployment.

## Running it

```
pnpm install --frozen-lockfile
npm run lint          # prettier --check .
npm test              # vitest, jsdom target (vitest-jsdom.config.mts: at most 4 workers)
npm run build
QITS_INGRESS_AUTH_ENABLED=false npm run serve:ssr   # node dist/qits-landing-app/server/server.mjs, on :8080
```

The server checks every caller itself (see "Reached directly" below). Without
`QITS_INGRESS_AUTH_ENABLED=false` it needs `QITS_DOMAIN` and an idp client, and refuses to start
without them.

The release check runs these four too, with pnpm for the install (qits-5494). pnpm keeps each package
once in a store and links it into `node_modules`, so a second checkout writes almost nothing. The
version is `packageManager` in `package.json`.

**Node 22.22.3 or newer** (or 24.15+): Angular 22 refuses older versions.

`npm start` runs `ng serve` on :4200, with server rendering. See "Signing in" below.

**Where the backends are called.** Every backend is called at its own application's origin
(`https://projects.<domain>/projects/api/…`). The edge routes an application's paths on its own
host only (epic qits-528). The origins come from code: `https://<label>.<this page's hostname>`
deployed (`core/platform/platform-origins.ts`, wired in `app.config.ts`); under `ng serve` the
domain is `platformDomain` in `environment.development.ts`. There is no dev proxy.

### Signing in

The app signs in with `@qits/angular`'s bearer sign-in (`provideQitsBearerSignIn`, epic qits-543),
deployed and under `ng serve` alike; no call sends a cookie. Only the idp client differs:
`qits-spa` deployed (`environment.ts`, redirect `https://<a name under the platform
domain>/auth/callback`), `qits-landing-dev` under `ng serve` (`environment.development.ts`,
redirect `http://{localhost|127.0.0.1|[::1]}:<port>/auth/callback`).

1. Without a token, a page under the shell (`qitsSignedInGuard`) sends you to the idp's authorize
   page (`https://idp.<platform domain>/idp/authorize`, PKCE S256). Sign in there as usual.
2. The idp sends you back to `<this origin>/auth/callback` (`qitsAuthCallbackRoute`, first in
   `app.routes.ts`). That page swaps the code for tokens and goes on to the page you asked for.
3. Every call to a platform host carries `Authorization: Bearer` (`qitsBearerInterceptor`). The
   access token is refreshed a minute before it ends, one refresh at a time (the idp rotates the
   refresh token and revokes the family when one is reused). A 401 gets one refresh and one retry;
   after that you go back to sign in. The event stream is read with `fetch()`, since `EventSource`
   cannot send a header. A WebSocket (an agent's terminal or chat) offers the token as a
   subprotocol, `['qits.bearer', <token>]`. A dossier figure, whose route is role-guarded, is
   fetched with the bearer and shown from an object URL (`ui/components/markdown`).
4. The tokens live in memory and in this tab's `sessionStorage`: a reload keeps you signed in, a
   new tab signs in again. To sign out, clear the tab's session storage (or close the tab).

A sign-in that fails stays on `/auth/callback` with the reason in the browser console; open `/` to
try again.

**The lockfile is pnpm's** (`pnpm-lock.yaml`); do not commit a `package-lock.json`, which would win. After
a change to `package.json`, run `pnpm install --lockfile-only --no-frozen-lockfile`. It names no host: an
entry with `tarball:` is a mistake, and the release would fail on it with 401.

**No `zone.js`.** The app is zoneless. One telemetry package lists `zone.js` as a peer it does not need, so
`pnpm.packageExtensions` in `package.json` makes that peer optional.

## The port, the health path, and where they are spelled

**8080, three times, on purpose.** `DeploymentSpecParser.DEFAULT_UPSTREAM_PORT` is 8080, so
`.config/qits/deployments.yml` states no `upstream_port:`; `src/server.ts` defaults to 8080 (the
Angular scaffold's default is 4000, and that is what was changed); `docker/Dockerfile` states
`ENV PORT=8080`. `process.env['PORT']` still wins where anything sets it.

**`health_path: /landing/health`, served by express rather than by Angular.** The deployer curls it
inside the container and rolls a deployment back when it does not answer. The derived default would
have been `/landing/q/health/ready`, a Quarkus shape nothing here serves. It is an express route
because a readiness answer must not depend on the renderer being able to render — which is the
thing it exists to notice.

## Reached directly (qits-3260)

The private edge goes away: the server terminates TLS and checks credentials itself, with the rules
of `qits-ingress-core` and `qits-integrations-golib`'s `auth` (`src/server/ingress/`).

- **HTTPS on 443** from `QITS_TLS_CERT_FILE` and `QITS_TLS_KEY_FILE`, which the deployer sets for
  `tls: wildcard`. A request for a name outside `QITS_SERVED_HOSTS` gets 421. Plain 8080 stays for
  the deployer's health probe and for the edge until `ingress: direct` moves the name here.
- **The gate**, on both ports, on every path but `/landing/health`. A request passes with a live
  `qits-session` cookie (asked at idp's session introspection with this app's own idp client), a
  bearer JWT idp signed for `qits-platform` (checked offline against idp's published keys), a
  `qits_tok_` token (introspected at idp) or a Basic client id and secret (spent at idp). Without
  one, a browser navigation goes to idp's login page and anything else gets 401. A write on the
  cookie alone needs a page under the domain (403). idp out of reach is 503 for a credential.
  A path with a dot segment or a backslash is 400. So is an escaped slash (`%2F`), except below
  `/projects/` and `/artifacts/repositories/`, where a page's name may hold one.
- **No open mode.** Only `QITS_INGRESS_AUTH_ENABLED=false` turns the gate off. Half a certificate
  pair, a file that cannot be read, or a gate without `QITS_DOMAIN` and
  `QITS_RESOURCE_IDP_CLIENT_ID` / `_SECRET` stops the server before it listens.
- **Cache headers**: hashed build files `private, max-age=31536000, immutable`; every other file
  and every rendered page `no-cache` (`src/server/cache-control.ts`).

## `security.allowedHosts: ["*"]`, and why

Angular 22 validates the `Host` and `X-Forwarded-Host` headers of every SSR request against
`projects.*.architect.build.options.security.allowedHosts` and answers `400 Bad Request` to anything
unlisted. The scaffold ships `[]`, which refuses **every** host — measured: a fresh build 400s
`curl http://127.0.0.1:8080/`.

The set of hostnames this application legitimately answers on is unbounded by design: its own vhost
per tier, plus `/landing` path-routed on **every** other vhost the edge serves, plus the per-project
domains a later epic adds. There is no list to write here. On TLS the server answers 421 for a name
outside `QITS_SERVED_HOSTS` before Angular sees the request; on plain 8080 only the deployer's probe
and the edge reach the container. So `*` is the honest value.

`trustProxyHeaders` is deliberately left at its default (`false`). The application routes on the
literal path and needs nothing out of `X-Forwarded-*`; enabling it would make
`X-Forwarded-Prefix` reshape routing based on a header this repository has not verified the edge
sends. The cost is a `console.warn` per request if the edge does send proxy headers — worth
revisiting once that is measured, and not worth guessing at now.

## The image

`docker/Dockerfile`, two stages, no JVM.

**The build is self-contained.** `.config/qits/release.yml`'s release slot runs `buildctl` and
nothing else, so the `pnpm install` and the `npm run build` happen inside the image build — which is what
makes the image a person builds on a workstation and the image CI builds the same image. The two
registry origins are code derived from one build arg (`QITS_DOMAIN`, qits-731) and the credential
arrives as a buildkit SECRET (`id=qits-npm-token`, mounted at `/run/secrets/qits-npm-token`); both
registries answer 401 anonymously, so an absent or empty secret fails the install rather than falling
back to one.

```
docker build -f docker/Dockerfile -t qits/qits-landing:dev .
docker run --rm -p 8080:8080 qits/qits-landing:dev
```

Two things about it that are decisions:

- **`.npmrc` is `.dockerignore`d.** npm ranks a project `.npmrc` above `~/.npmrc`, and the build
  writes `~/.npmrc` from the two registries it derives off `QITS_DOMAIN`. Copied into the context,
  the committed file — which carries no credential — would win and leave the install with none.
- **The runtime stage installs nothing.** `outputMode: server` bundles every third-party dependency,
  express and `@angular/ssr` included, into `server/server.mjs`; the only bare specifiers left are
  node builtins. Measured by running the built server from a directory with no `node_modules`
  anywhere above it. A `pnpm install --prod` here would install a tree nothing imports.
- **Base image `node:24-alpine`.** Angular 22 needs `^22.22.3 || ^24.15.0 || >=26.0.0`; the
  workstation's node 22 is irrelevant to the image and nothing in the build may depend on it.

## `.config/qits/release.yml` names no archetype **yet**

It inlines both slots as a verbatim copy of the wrapper's `app` recipe, because that recipe is not
on qits-qits' `main` yet — the wrapper gets this epic's content only when the workspace is resolved,
which is the last step of the epic. `archetype: app` today would compose to `ARCHETYPE_UNREADABLE`:
no CI run at all, and a release request behind a gate nobody can satisfy.

**The follow-up is one edit**: once `app.yml` is on the wrapper's `main`, delete both slots and
write `archetype: app`. `artifacts:` stays — qits-projects reads it out of this repository at the
tag, so an archetype default is invisible to it. The file's own header carries the whole argument.

## Layout

```
.config/qits/release.yml        the release cycle: QA slot, publish slot, one docker artifact
.config/qits/deployments.yml    application: qits-landing, host: landing, routes: /landing
docker/Dockerfile               build stage (pnpm install + ng build) -> slim non-root runtime
src/server.ts                   express + AngularNodeAppEngine, :8080, /landing/health
src/app/routes/                the pages, on a tree that mirrors the URL (see AGENTS.md)
src/app/app.routes.ts          lazy routes, and a '**' catch-all, so /landing renders too
src/app/app.routes.server.ts   RenderMode.Server
```
