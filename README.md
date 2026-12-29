# gedcom-tree

A family-neutral GEDCOM 5.5.1 interactive family tree viewer, validator, publisher, and optional Cloudflare Workers AI chat engine.

All family-specific data (`gedcom/`, `kallor/`, `rapporter/`, `slakt.config.json`) stays in your **private** data repository. This repository contains only the reusable engine code.

## Contents

- `web/` – Interactive web app (`index.html`, `styles.css`, `app.js`, plus optional read-only chat module `chat.js` / `chat.css`).
- `worker/` – Cloudflare Worker entrypoint (`index.js`), read-only RAG chat over `data/tree-data.json` (`chat.js`), and Cloudflare Access JWT verification (`access.js`).
- `scripts/sync_slakttrad.mjs` – Validates GEDCOM 5.5.1, `slakt.config.json`, photo/PNG sizes, Markdown hygiene, runs the soft semantic linter & source audit (`scripts/lint_gedcom.mjs`), and builds `data/tree-data.json`, `data/tree-data.js`, and local `slakttrad.html` (syncing `web/*` into the data repo when run externally).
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

## Cloudflare Worker & Access Variables

The Worker reads Cloudflare Access configuration from environment variables (never hardcoded):

- `ACCESS_TEAM_DOMAIN` *(required for `/api/chat`)* – e.g. `https://<your-team>.cloudflareaccess.com`. Requests are rejected (`403`) if unset.
- `ACCESS_AUD` *(optional, recommended)* – Cloudflare Access application AUD tag for strict audience validation.
- `AI` – Cloudflare Workers AI binding.
- `ASSETS` – Static Assets binding pointing at `./_publish`.
- `CHAT_RATE_LIMIT` – Optional rate-limit binding.

## Reusable Workflow

In a private data repository, `.github/workflows/validate.yml` can call:

```yaml
jobs:
  validate:
    uses: var-slaktforskning/gedcom-tree/.github/workflows/validate-data.yml@v1
    with:
      sha256: false # set true if the data repo uses Git SHA-256
      run_build_publish: true
```
