# .baselines

References to the test baselines of this repository (qits-3013). The baselines themselves, the
reference PNGs under every `__screenshots__/` directory and the HTML freezes with `manifest.json`
and fonts under `src/testing/browser/freezes/`, are gitignored working-tree files. Git holds one
small reference per baseline here, at the mirrored path:

    .baselines/<path of the baseline>.ref

Each `.ref` is one line, `sha256:<hex> <bytes>`.

- References are written only by the `screenshot-baselines` automation
  (`qits release-request regenerate --kind screenshot-baselines`), which uploads the files and
  commits the changed references. Never write or edit one by hand. CI never downloads the files: it
  renders, compares each file's hash with its reference and uploads only what changed (qits-3418).
- To get the files locally run `npm run baselines:pull` (`qits artifacts baselines pull`). It
  downloads every referenced file not already present with that hash. `npm run test:browser` does
  this first in a compare run.
- The blobs live in qits-artifacts' `ci-baselines` repository. The GC keeps those that a branch
  or a pinned release names and deletes the rest (qits-5380). A pull of an older, unpinned release
  can therefore miss files.
- This directory is also the opt-in marker the platform looks for; it must exist in a checkout.
