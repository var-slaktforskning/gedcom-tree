#!/usr/bin/env bash
# Automatic engine release for gedcom-tree (run by .github/workflows/release.yml).
#
# 1. Skip if HEAD is already released, or if nothing that affects the engine changed
#    since the latest release (only docs/, README, LICENSE, .gitignore, .github/).
# 2. Pick the next version from the latest vX.Y.Z release: minor by default,
#    patch if the merged PR has the label "patch", major if it has "major".
# 3. Create a lightweight tag and a GitHub release (same as earlier releases; no assets).
# 4. Compute the SHA-256 of the GitHub source tarball archive/refs/tags/vX.Y.Z.tar.gz,
#    which is what a data repository's engine loader verifies.
# 5. If SLAKT_BUMP_TOKEN is set, open a version-bump PR in the data repository.
#
# Environment:
#   GH_TOKEN           token for this repository (contents: write, pull-requests: read)
#   SLAKT_BUMP_TOKEN   optional; fine-grained PAT for the data repository
#   DRY_RUN            "true" = decide and print only, create nothing
#   DATA_REPO          default var-slaktforskning/slaktforskning
#   DATA_REPO_URL      default https://github.com/<DATA_REPO>.git (override for local tests)
#   RELEASE_REPO       default $GITHUB_REPOSITORY
#   TARBALL_BASE_URL   default https://github.com/<RELEASE_REPO>/archive/refs/tags
set -euo pipefail

DRY_RUN="${DRY_RUN:-false}"
RELEASE_REPO="${RELEASE_REPO:-${GITHUB_REPOSITORY:-}}"
DATA_REPO="${DATA_REPO:-var-slaktforskning/slaktforskning}"
DATA_REPO_URL="${DATA_REPO_URL:-https://github.com/${DATA_REPO}.git}"
TARBALL_BASE_URL="${TARBALL_BASE_URL:-https://github.com/${RELEASE_REPO}/archive/refs/tags}"

log() { printf '%s\n' "$*"; }
notice() { printf '::notice::%s\n' "$*"; }
die() { printf '::error::%s\n' "$*" >&2; exit 1; }

[ -n "$RELEASE_REPO" ] || die "RELEASE_REPO/GITHUB_REPOSITORY is not set"

HEAD_SHA="$(git rev-parse HEAD)"
git fetch --tags --force --quiet origin

# Paths that do not affect the engine delivered to data repositories.
is_non_engine_path() {
  case "$1" in
    docs/*|README.md|README.*|LICENSE|LICENSE.*|.gitignore|.github/*) return 0 ;;
    *) return 1 ;;
  esac
}

# Latest release tag of the form vX.Y.Z (ignores the moving major tag "v1").
latest_tag() {
  git tag -l 'v*' | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -n 1 || true
}

# ---------------------------------------------------------------- skip checks
existing="$(git tag --points-at "$HEAD_SHA" | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -n 1 || true)"
if [ -n "$existing" ]; then
  notice "HEAD ${HEAD_SHA:0:7} is already released as ${existing}; nothing to do."
  exit 0
fi

LATEST="$(latest_tag)"
[ -n "$LATEST" ] || die "No existing vX.Y.Z release tag found; create the first release manually."
LATEST_SHA="$(git rev-parse "${LATEST}^{commit}")"

if ! git merge-base --is-ancestor "$LATEST_SHA" "$HEAD_SHA"; then
  die "Latest release ${LATEST} (${LATEST_SHA:0:7}) is not an ancestor of HEAD; refusing to release."
fi

mapfile -t changed < <(git diff --name-only "$LATEST_SHA" "$HEAD_SHA")
engine_changed=false
for f in "${changed[@]}"; do
  [ -n "$f" ] || continue
  if ! is_non_engine_path "$f"; then engine_changed=true; break; fi
done
if [ "$engine_changed" = false ]; then
  notice "Only non-engine files changed since ${LATEST} (${#changed[@]} file(s)); skipping release."
  exit 0
fi

# ---------------------------------------------------------------- merged PR
PR_JSON="$(gh api "repos/${RELEASE_REPO}/commits/${HEAD_SHA}/pulls" \
  -H "Accept: application/vnd.github+json" 2>/dev/null || true)"
if ! jq -e 'type == "array"' >/dev/null 2>&1 <<<"$PR_JSON"; then PR_JSON='[]'; fi
PR_NUMBER="$(jq -r --arg sha "$HEAD_SHA" '[.[] | select(.merged_at != null and .base.ref == "main")] | (map(select(.merge_commit_sha == $sha)) + .) | .[0].number // empty' <<<"$PR_JSON")"
PR_TITLE=""
PR_BODY=""
LABELS=""
if [ -n "$PR_NUMBER" ]; then
  PR_TITLE="$(jq -r --argjson n "$PR_NUMBER" '.[] | select(.number == $n) | .title // ""' <<<"$PR_JSON")"
  PR_BODY="$(jq -r --argjson n "$PR_NUMBER" '.[] | select(.number == $n) | .body // ""' <<<"$PR_JSON")"
  LABELS="$(jq -r --argjson n "$PR_NUMBER" '.[] | select(.number == $n) | [.labels[].name] | join(",")' <<<"$PR_JSON")"
fi

# ---------------------------------------------------------------- next version
BUMP="minor"
if [[ ",${LABELS}," == *",major,"* ]]; then BUMP="major"
elif [[ ",${LABELS}," == *",patch,"* ]]; then BUMP="patch"
fi
IFS=. read -r MA MI PA <<<"${LATEST#v}"
case "$BUMP" in
  major) NEXT="v$((MA + 1)).0.0" ;;
  minor) NEXT="v${MA}.$((MI + 1)).0" ;;
  patch) NEXT="v${MA}.${MI}.$((PA + 1))" ;;
esac
if git rev-parse -q --verify "refs/tags/${NEXT}" >/dev/null; then
  die "Tag ${NEXT} already exists; refusing to overwrite."
fi

log "Latest release: ${LATEST}; merged PR: ${PR_NUMBER:-none}; labels: ${LABELS:-none}; bump: ${BUMP}; next: ${NEXT}"

# ---------------------------------------------------------------- release notes
if [ -n "$PR_TITLE" ]; then
  TITLE="${NEXT} – ${PR_TITLE}"
else
  TITLE="${NEXT}"
fi
NOTES_FILE="$(mktemp)"
{
  if [ -n "$PR_BODY" ]; then printf '%s\n\n' "$PR_BODY"; fi
  if [ -n "$PR_NUMBER" ]; then printf 'See PR #%s.\n' "$PR_NUMBER"; fi
  printf '\n_Automated release by `.github/workflows/release.yml`._\n'
} >"$NOTES_FILE"

if [ "$DRY_RUN" = true ]; then
  notice "DRY_RUN: would create release ${TITLE} at ${HEAD_SHA:0:7}."
  log "----- release notes -----"; cat "$NOTES_FILE"; log "-------------------------"
  exit 0
fi

# ---------------------------------------------------------------- create release
gh release create "$NEXT" --repo "$RELEASE_REPO" --target "$HEAD_SHA" \
  --title "$TITLE" --notes-file "$NOTES_FILE"
log "Created release ${NEXT}."

# ---------------------------------------------------------------- sha256
TARBALL="$(mktemp)"
SHA=""
for attempt in 1 2 3 4 5 6; do
  if curl -fsSL -o "$TARBALL" "${TARBALL_BASE_URL}/${NEXT}.tar.gz"; then
    SHA="$(sha256sum "$TARBALL" | cut -d' ' -f1)"
    break
  fi
  log "Tarball for ${NEXT} not available yet (attempt ${attempt}); retrying."
  sleep 10
done
[ -n "$SHA" ] || die "Could not download the source tarball for ${NEXT}."
[[ "$SHA" =~ ^[a-f0-9]{64}$ ]] || die "Unexpected sha256 format."
log "sha256(${NEXT}.tar.gz) = ${SHA}"

# ---------------------------------------------------------------- bump PR
if [ -z "${SLAKT_BUMP_TOKEN:-}" ]; then
  notice "SLAKT_BUMP_TOKEN is not set; skipping the version-bump PR in the data repository. Bump engine.version=${NEXT} and engine.sha256=${SHA} manually."
  exit 0
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
BRANCH="engine/bump-${NEXT}"
ASKPASS="${WORK}/askpass.sh"
cat >"$ASKPASS" <<'EOF'
#!/usr/bin/env bash
case "$1" in
  Username*) printf '%s\n' "x-access-token" ;;
  *) printf '%s\n' "${SLAKT_BUMP_TOKEN}" ;;
esac
EOF
chmod 700 "$ASKPASS"

# Never print git/gh output from the private repository; logs of this repo are public.
git_data() { GIT_ASKPASS="$ASKPASS" GIT_TERMINAL_PROMPT=0 git -C "${WORK}/data" "$@"; }

if ! GIT_ASKPASS="$ASKPASS" GIT_TERMINAL_PROMPT=0 git clone --quiet --depth 1 --branch main "$DATA_REPO_URL" "${WORK}/data" >/dev/null 2>&1; then
  die "Could not check out the data repository (check SLAKT_BUMP_TOKEN permissions/expiry)."
fi

CFG="${WORK}/data/slakt.config.json"
[ -f "$CFG" ] || die "slakt.config.json not found in the data repository."

CURRENT="$(jq -r '.engine.version // empty' "$CFG" 2>/dev/null || true)"
if [ "$CURRENT" = "$NEXT" ]; then
  notice "The data repository already pins ${NEXT}; no bump PR needed."
  exit 0
fi

if GIT_ASKPASS="$ASKPASS" GIT_TERMINAL_PROMPT=0 git ls-remote --exit-code --heads "$DATA_REPO_URL" "$BRANCH" >/dev/null 2>&1; then
  notice "Branch ${BRANCH} already exists in the data repository; not opening a duplicate bump PR."
  exit 0
fi

# Replace only engine.version and engine.sha256, preserving formatting.
if ! NEXT="$NEXT" SHA="$SHA" node -e '
  const fs = require("fs");
  const file = process.argv[1];
  const text = fs.readFileSync(file, "utf8");
  const cfg = JSON.parse(text);
  if (!cfg.engine || typeof cfg.engine !== "object") process.exit(3);
  const start = text.search(/"engine"\s*:\s*\{/);
  if (start < 0) process.exit(3);
  const end = text.indexOf("}", start);
  let block = text.slice(start, end);
  const v = /("version"\s*:\s*")[^"]*(")/;
  if (!v.test(block)) process.exit(3);
  block = block.replace(v, (_m, a, b) => a + process.env.NEXT + b);
  const s = /("sha256"\s*:\s*")[^"]*(")/;
  if (s.test(block)) block = block.replace(s, (_m, a, b) => a + process.env.SHA + b);
  else block = block.replace(/("version"\s*:\s*"[^"]*")/, (_m, a) => a + ",\n    \"sha256\": \"" + process.env.SHA + "\"");
  const out = text.slice(0, start) + block + text.slice(end);
  const check = JSON.parse(out);
  if (check.engine.version !== process.env.NEXT || check.engine.sha256 !== process.env.SHA) process.exit(4);
  fs.writeFileSync(file, out);
' "$CFG" >/dev/null 2>&1; then
  die "Could not update engine.version/engine.sha256 in the data repository."
fi

if git_data diff --quiet -- slakt.config.json; then
  notice "slakt.config.json unchanged; no bump PR needed."
  exit 0
fi
if [ "$(git_data diff --name-only | wc -l)" -ne 1 ]; then
  die "Unexpected changes outside slakt.config.json; aborting bump."
fi

git_data checkout --quiet -b "$BRANCH"
git_data add slakt.config.json
git_data -c user.name="Daniel Eriksson" -c user.email="47656513+daerio@users.noreply.github.com" \
  commit --quiet \
  -m "Uppdatera släktträdsmotor till gedcom-tree ${NEXT}" \
  -m "Co-authored-by: Pham (Grok Bot) <pham@noreply.local>" >/dev/null 2>&1 \
  || die "Could not commit the version bump."
git_data push --quiet origin "refs/heads/${BRANCH}" >/dev/null 2>&1 || die "Could not push ${BRANCH} to the data repository."

RELEASE_URL="https://github.com/${RELEASE_REPO}/releases/tag/${NEXT}"
BODY_FILE="${WORK}/pr-body.md"
{
  printf 'Uppdaterar den pinnade släktträdsmotorn till **`%s@%s`**.\n\n' "$RELEASE_REPO" "$NEXT"
  printf -- '- `slakt.config.json`: `engine.version` = `%s`, `engine.sha256` = `%s` (SHA-256 för `archive/refs/tags/%s.tar.gz`).\n' "$NEXT" "$SHA" "$NEXT"
  printf -- '- Release: %s\n' "$RELEASE_URL"
  if [ -n "$PR_NUMBER" ]; then
    printf -- '- Motor-PR: https://github.com/%s/pull/%s\n' "$RELEASE_REPO" "$PR_NUMBER"
  fi
  printf '\nSkapad automatiskt efter releasen. Granska och kör `node scripts/sync_slakttrad.mjs --check` innan merge.\n\n'
  printf '/Pham, Daniels agent (automatiskt arbetsflöde)\n'
} >"$BODY_FILE"

PR_URL="$(GH_TOKEN="$SLAKT_BUMP_TOKEN" gh pr create --repo "$DATA_REPO" --base main --head "$BRANCH" \
  --title "Uppdatera släktträdsmotor till gedcom-tree ${NEXT}" --body-file "$BODY_FILE" 2>/dev/null || true)"
[ -n "$PR_URL" ] || die "Pushed ${BRANCH} but could not open the bump PR in the data repository."
log "Opened bump PR: ${PR_URL}"
