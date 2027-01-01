# AGENTS.md (Template)

Starter instructions for AI agents working in a private family genealogy repository powered by `var-slaktforskning/gedcom-tree`.

## Core Rules

1. **Always pull before working** (`git pull origin main`) and rebase before pushing.
2. **Never modify protected original exports** listed under `protectedFiles` in `slakt.config.json`.
3. **Keep `gedcom/Slakttrad_sammanfogat.ged` clean and minimal** (UTF-8 without BOM, CRLF line endings, max 255 chars per line). Every `CONC`/`CONT` line must have exactly the level of the nearest preceding non-`CONC`/`CONT` line + 1; consecutive continuation lines share that level.
4. **Validate before pushing:** run `node scripts/sync_slakttrad.mjs` and confirm exit code `0` (`--check` validates without writing files). The engine version is pinned via `"engine"` in `slakt.config.json`.
5. **Respect privacy:** never publish data about living individuals or copy family records into public repositories.
6. **Register research logs:** when creating `loggar/<Branch>.md`, link it from `FORSKNINGSLOGG.md` or add a heading `## loggar/<Branch>.md` (or `## [loggar/<Branch>.md](../../loggar/<Branch>.md)`) to a Markdown file under `forskningslogg/inlagg/`.
7. **Generated artifacts stay git-ignored:** never commit `data/`, `_publish/`, `.engine/`, `web/` (when materialized from the engine), or local `slakttrad.html`.
