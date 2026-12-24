# Golden masters of other projects' services

A repository of the project `qits` names no package that another project releases, in `package.json`
or `package-lock.json` (qits-5163): a new platform must build and release with its own project alone.
So the recordings of a service of another project are committed here, one directory per provider
repository, and `src/testing/golden-masters.ts` reads them by path.

| Directory                  | Copied from                                    | Release            |
| -------------------------- | ---------------------------------------------- | ------------------ |
| `nodes-control-goservice/` | `@qits/nodes-control-golden-masters` (`nodes`) | `2026.1224.131525` |

They are copies of what the provider recorded, never edited by hand, and hold only the states and
operations this app names. The contract is still checked by the provider: `contracts.pacts` in
`.config/qits/release.yml` publishes this app's pact, and the provider verifies it in its releases.

`createJoinToken.json` and `index.json` of `nodes-control-goservice/` are newer than that release: from
its commit `78ad3f96` (branch `epic/qits-4986-line`), whose join token answers `line`. Before this app
releases, copy them again from the release that has it, and write that release above.

No bump moves a copy. Refresh it when this app's calls to the provider change, or when a test names a
state or an operation that is not here yet:

    npm pack @qits/nodes-control-golden-masters@<release> --pack-destination /tmp
    mkdir /tmp/nodes-control && tar -xzf /tmp/qits-nodes-control-golden-masters-<release>.tgz -C /tmp/nodes-control
    node scripts/copy-foreign-recordings.mjs nodes-control-goservice /tmp/nodes-control/package
    QITS_GOLDEN_UPDATE=true npm test

Then write the release in the table above and commit the copy with the pact.
