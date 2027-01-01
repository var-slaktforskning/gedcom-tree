# gedcom-tree

A family-neutral GEDCOM 5.5.1 interactive family tree viewer, validator, publisher, and optional Cloudflare Workers AI chat engine.

All family-specific data (`gedcom/`, `kallor/`, `rapporter/`, `slakt.config.json`) stays in your **private** data repository. This repository contains only the reusable engine code.

## Contents

- `web/` – Interactive web app (`index.html`, `styles.css`, `app.js`, plus optional read-only chat module `chat.js` / `chat.css`).
- `worker/` – Cloudflare Worker entrypoint (`index.js`), read-only RAG chat over `data/tree-data.json` (`chat.js`), and Cloudflare Access JWT verification (`access.js`).
- `scripts/sync_slakttrad.mjs` – Validates GEDCOM 5.5.1 (every `CONC`/`CONT` line must be exactly one level below the nearest preceding non-continuation line, and every record ID must be unique), `slakt.config.json`, photo/PNG sizes, Markdown hygiene, runs the soft semantic linter & source audit (`scripts/lint_gedcom.mjs`), and builds `data/tree-data.json`, `data/tree-data.js`, and local `slakttrad.html` (syncing `web/*` into the data repo when run externally).
- Generated README: if the data repository's `README.md` contains the marker `<!-- readme:genererad -->`, the checks that every `kallor/*.md` is linked in `README.md` and that the README database counter matches the GEDCOM are skipped, because the data repository maintains those lists and counters with its own generator.
- `scripts/lint_gedcom.mjs` – Non-blocking semantic/biological GEDCOM linter (`W-DEAT-BEFORE-BIRT`, `W-LIFESPAN`, `W-AGE-MOTHER`, `W-AGE-FATHER`, `W-CHILD-AFTER-MOTHER`, `W-CHILD-AFTER-FATHER`, `W-EV-AFTER-DEAT`, `W-JULIAN-CAL`, `W-DUP-CANDIDATE`, `W-AI-NO-SOUR`, `W-KALLOR-SIZE`) plus Markdown source coverage audit (`--audit-out=<file>`, uploaded as CI artifact `gedcom-audit-report`). Exceptions can be acknowledged per person/pair via `lintIgnore` in `slakt.config.json`, and the `kallor/` size warning threshold via `kallorWarnMB` (default `450`).
- `scripts/export_clean_gedcom.mjs` – Exports a clean, standard GEDCOM 5.5.1 file without custom `_`-tags (converts `_URL` to `WWW`, optional `--add-chan` for `CHAN` & `HEAD/DATE`), without modifying the source file.
- `scripts/build_publish.mjs` – Runs `sync_slakttrad.mjs`, assembles `_publish/` for Cloudflare Workers Static Assets, and syncs `worker/*` into `.engine/current/worker/` when run externally.
- `scripts/check_foto_storlek.mjs` – Size guard for `kallor/foton/` (warn > 1 MB, fail > 1.5 MB).
- `scripts/check_privacy.mjs` – CI leak guard that blocks family data files (`.ged`, `.ho8`, `.zip`, `slakt.config.json`, `kallor/`, etc.) and hardcoded `.cloudflareaccess.com` domains from this public repo.
- `.github/workflows/validate-data.yml` – Reusable GitHub Actions workflow for private data repositories.
- `docs/AGENTS_TEMPLATE.md` – Neutral starter instructions for AI agents working in a family data repository.

## `slakt.config.json` Contract (`schemaVersion: 1`)

Each data repository keeps a `slakt.config.json` in its root:

```json
{
  "schemaVersion": 1,
  "engine": {
    "repo": "var-slaktforskning/gedcom-tree",
    "version": "v1.0.0"
  },
  "title": "Family Tree",
  "subtitle": "Source-backed genealogy (GEDCOM)",
  "defaultHomeId": "@I1@",
  "roots": [],
  "protectedFiles": [],
  "placeCoordsFiles": [],
  "placeCoordsSupplements": [],
  "mapParishes": [],
  "regionLabels": []
}
```

## Research log validation

If the data repository contains `FORSKNINGSLOGG.md`, every Markdown file in `loggar/` must be registered in one of these ways:

- Link to it from `FORSKNINGSLOGG.md`, for example `[Ny](loggar/Ny.md)`.
- Put a heading on its own line in a Markdown file under `forskningslogg/inlagg/`. Either of these forms is accepted:
  - `## loggar/Ny.md`
  - `## [loggar/Ny.md](../../loggar/Ny.md)` (the link target may also be `loggar/Ny.md`, relative to the data repository root; it must point to the same log as the label).

The `.md` extension is case-insensitive (`.md` and `.MD` are both recognized). The rest of the filename must match exactly.

## Cloudflare Worker & Access Variables

The Worker reads Cloudflare Access configuration from environment variables (never hardcoded):

- `ACCESS_TEAM_DOMAIN` *(required for `/api/chat`)* – e.g. `https://<your-team>.cloudflareaccess.com`. Requests are rejected (`403`) if unset.
- `ACCESS_AUD` *(optional, recommended)* – Cloudflare Access application AUD tag for strict audience validation.
- `AI` – Cloudflare Workers AI binding.
- `ASSETS` – Static Assets binding pointing at `./_publish`.
- `CHAT_RATE_LIMIT` – Optional rate-limit binding.

## Reusable Workflow

The legacy floating `v1` tag is **frozen at v1.0.0**. Consumers should pin an exact version `vX.Y.Z` and verify its checksum via `engine.sha256` in `slakt.config.json`, as the data repository does. Update the exact version for both the reusable workflow and the data repository configuration when upgrading.

In a private data repository, `.github/workflows/validate.yml` can call:

```yaml
jobs:
  validate:
    uses: var-slaktforskning/gedcom-tree/.github/workflows/validate-data.yml@v1.7.0
    with:
      sha256: false # set true if the data repo uses Git SHA-256
      run_build_publish: true
```

## Automated Releases

`.github/workflows/release.yml` runs when the `CI` workflow completes successfully for a push to `main` in this repository. It releases the commit that CI tested. A manual dispatch on `main` also works, but only if CI has succeeded for that commit. Pull request runs and runs from forks never create releases.

1. **Skip rules:** no new release is created if the commit is already tagged with a `vX.Y.Z` release, or if only non-engine files changed since the latest release (`docs/`, `README*`, `LICENSE*`, `.gitignore`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/scripts/`). All other files count as engine changes, including the reusable `.github/workflows/validate-data.yml`. Re-running the workflow for the latest released commit does not create another release; it only completes any unfinished data-repository steps.
2. **Version:** the next version is computed from the latest `vX.Y.Z` release tag. The default is a **minor** bump (`v1.7.0` → `v1.8.0`). Label the pull request **`patch`** for a patch bump (`v1.7.1`) or **`major`** for a major bump (`v2.0.0`); `major` wins if both labels are present. Only the merged pull request whose merge commit is exactly the released commit is used. If there is none, the release is a minor bump titled `vX.Y.Z – <commit subject>`.
3. **Release:** a lightweight tag and a GitHub release are created on the merged commit, titled `vX.Y.Z – <PR title>`, with the merged PR's description as release notes. Releases have no uploaded assets; consumers download GitHub's source tarball `archive/refs/tags/vX.Y.Z.tar.gz`.
4. **Exact version tags:** the workflow creates only the exact `vX.Y.Z` tag for each release. It never creates or moves major tags (`v1`, `v2`, …), and the repository ruleset protecting all `v*` tags remains in place. The legacy `v1` tag stays frozen at v1.0.0.
5. **Data repository bump:** the workflow computes the SHA-256 of that source tarball and, if the secret `SLAKT_BUMP_TOKEN` is configured, opens a pull request in the data repository that updates `engine.version` and `engine.sha256` in `slakt.config.json`. If a previous run pushed the bump branch but could not open the pull request, a re-run opens the missing pull request. An existing open pull request for that branch is reused. The bump is skipped when the data repository already pins that version. If the secret is missing, this step is skipped with a notice and the release is still created.

6. **Automatic merge:** the workflow verifies that the bump pull request changes only `engine.version` and `engine.sha256` in `slakt.config.json` to the released values. It then waits up to 20 minutes for the data repository's pull request workflows, including `.github/workflows/validate.yml`, to finish on that same commit. If every workflow succeeds, it verifies the diff again and squash-merges the pull request, deleting its branch. If CI fails, the timeout expires, or the diff is unexpected, the pull request is left open and the release workflow fails with a notice. Re-running the workflow for the latest released commit resumes this process for an existing open bump pull request. This automatic merge is limited to engine bump pull requests.

### Required secret: `SLAKT_BUMP_TOKEN`

A fine-grained personal access token (or GitHub App installation token) scoped **only** to the private data repository `var-slaktforskning/slaktforskning`, with:

- **Contents:** Read and write (push the bump branch, squash-merge the pull request, and delete the branch)
- **Pull requests:** Read and write (open, inspect, and merge the bump pull request)
- **Actions:** Read-only (read the data repository's CI workflow results)
- An **expiry date** (rotate before it expires)

Merging itself requires no permissions beyond Contents and Pull requests. Actions read access is additionally needed to wait for CI, because fine-grained personal access tokens cannot read check runs.

Store it as a repository Actions secret named `SLAKT_BUMP_TOKEN` in `gedcom-tree`. Secrets are encrypted and are never exposed in logs or to pull requests from forks; the workflow passes it only to the release step and never prints it.
