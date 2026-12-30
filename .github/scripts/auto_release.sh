#!/usr/bin/env bash
# Automatic engine release for gedcom-tree (run by .github/workflows/release.yml).
#
# 1. Skip if HEAD is already released, or if nothing that affects the engine changed
#    since the latest release (only docs/, README, LICENSE, .gitignore,
#    .github/workflows/ci.yml, .github/workflows/release.yml, .github/scripts/).
#    Other .github/ files, including the reusable validate-data.yml, do cause a release.
# 2. Pick the next version from the latest vX.Y.Z release: minor by default,
#    patch if the merged PR has the label "patch", major if it has "major".
# 3. Create a lightweight tag and a GitHub release (same as earlier releases; no assets).
#    Then move the floating major tag vMAJOR (e.g. v1) to the release commit for minor
#    and patch releases, or create a new vMAJOR (e.g. v2) for a major release.
# 4. Compute the SHA-256 of the GitHub source tarball archive/refs/tags/vX.Y.Z.tar.gz,
#    which is what a data repository's engine loader verifies.
# 5. If SLAKT_BUMP_TOKEN is set, open a version-bump PR in the data repository.
#    Re-running on the latest released commit resumes steps 3 (major tag), 4 and 5.
#
# Environment:
#   GH_TOKEN           token for this repository (contents: write, pull-requests: read)
#   SLAKT_BUMP_TOKEN   optional; fine-grained PAT for the data repository
#   TARGET_SHA         commit to release; must equal the checked-out HEAD
#   EVENT_NAME         workflow_run or workflow_dispatch; both require successful CI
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
if [ -n "${TARGET_SHA:-}" ] && [ "$HEAD_SHA" != "$TARGET_SHA" ]; then
  die "Checked-out commit does not match the requested release commit."
fi

# Never release a commit unless its CI run for the push to main succeeded.
case "${EVENT_NAME:-}" in
  workflow_run|workflow_dispatch)
    CI_JSON="$(gh api "repos/${RELEASE_REPO}/actions/workflows/ci.yml/runs?head_sha=${HEAD_SHA}&event=push&branch=main&per_page=100")" \
      || die "Could not check CI status for ${HEAD_SHA:0:7}."
    CI_RESULT="$(jq -r --arg sha "$HEAD_SHA" --arg repo "$RELEASE_REPO" '
      [.workflow_runs[]
        | select(.head_sha == $sha and .event == "push" and .head_branch == "main"
                 and .head_repository.full_name == $repo)]
      | sort_by(.id) | last
      | if . == null then "missing"
        elif .status == "completed" then (.conclusion // "unknown")
        else (.status // "unknown") end' <<<"$CI_JSON")"
    [ "$CI_RESULT" = success ] || die "CI for ${HEAD_SHA:0:7} on main has not succeeded (${CI_RESULT}); refusing to release."
    log "CI succeeded for ${HEAD_SHA:0:7}."
    ;;
  "") ;; # local runs
  *) die "Unsupported event: ${EVENT_NAME}" ;;
esac

git fetch --tags --force --quiet origin

# Paths that do not affect the engine delivered to data repositories.
# Other .github/ files, such as the reusable .github/workflows/validate-data.yml,
# are used by consumers and therefore count as engine changes.
is_non_engine_path() {
  case "$1" in
    docs/*|README.md|README.*|LICENSE|LICENSE.*|.gitignore|.github/workflows/ci.yml|.github/workflows/release.yml|.github/scripts/*) return 0 ;;
    *) return 1 ;;
  esac
}

# Latest release tag of the form vX.Y.Z (ignores the moving major tag "v1").
latest_tag() {
  git tag -l 'v*' | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -n 1 || true
}

# ---------------------------------------------------------------- skip checks
LATEST="$(latest_tag)"
[ -n "$LATEST" ] || die "No existing vX.Y.Z release tag found; create the first release manually."
LATEST_SHA="$(git rev-parse "${LATEST}^{commit}")"

existing="$(git tag --points-at "$HEAD_SHA" | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -n 1 || true)"
RESUME=false
if [ -n "$existing" ]; then
  if [ "$existing" != "$LATEST" ]; then
    notice "HEAD ${HEAD_SHA:0:7} is already released as ${existing}; nothing to do."
    exit 0
  fi
  RESUME=true
  notice "HEAD ${HEAD_SHA:0:7} is already released as ${existing}; checking for unfinished post-release steps."
fi

if ! git merge-base --is-ancestor "$LATEST_SHA" "$HEAD_SHA"; then
  if git merge-base --is-ancestor "$HEAD_SHA" "$LATEST_SHA"; then
    notice "HEAD ${HEAD_SHA:0:7} is older than the latest release ${LATEST}; skipping."
    exit 0
  fi
  die "Latest release ${LATEST} (${LATEST_SHA:0:7}) is not an ancestor of HEAD; refusing to release."
fi

if [ "$RESUME" = false ]; then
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
fi

# ---------------------------------------------------------------- merged PR
PR_JSON="$(gh api "repos/${RELEASE_REPO}/commits/${HEAD_SHA}/pulls" \
  -H "Accept: application/vnd.github+json" 2>/dev/null || true)"
if ! jq -e 'type == "array"' >/dev/null 2>&1 <<<"$PR_JSON"; then PR_JSON='[]'; fi
PR_NUMBER="$(jq -r --arg sha "$HEAD_SHA" '[.[] | select(.merged_at != null and .base.ref == "main" and .merge_commit_sha == $sha)] | .[0].number // empty' <<<"$PR_JSON")"
COMMIT_SUBJECT="$(git log -1 --format=%s "$HEAD_SHA")"
PR_TITLE="$COMMIT_SUBJECT"
PR_BODY=""
LABELS=""
if [ -n "$PR_NUMBER" ]; then
  PR_TITLE="$(jq -r --argjson n "$PR_NUMBER" --arg fallback "$COMMIT_SUBJECT" '.[] | select(.number == $n) | (.title // "") | if . == "" then $fallback else . end' <<<"$PR_JSON")"
  PR_BODY="$(jq -r --argjson n "$PR_NUMBER" '.[] | select(.number == $n) | .body // ""' <<<"$PR_JSON")"
  LABELS="$(jq -r --argjson n "$PR_NUMBER" '.[] | select(.number == $n) | [.labels[].name] | join(",")' <<<"$PR_JSON")"
fi

# ---------------------------------------------------------------- next version
BUMP="minor"
if [[ ",${LABELS}," == *",major,"* ]]; then BUMP="major"
elif [[ ",${LABELS}," == *",patch,"* ]]; then BUMP="patch"
fi
if [ "$RESUME" = true ]; then
NEXT="$LATEST"
else
IFS=. read -r MA MI PA <<<"${LATEST#v}"
case "$BUMP" in
  major) NEXT="v$((MA + 1)).0.0" ;;
  minor) NEXT="v${MA}.$((MI + 1)).0" ;;
  patch) NEXT="v${MA}.${MI}.$((PA + 1))" ;;
esac
if git rev-parse -q --verify "refs/tags/${NEXT}" >/dev/null; then
  die "Tag ${NEXT} already exists; refusing to overwrite."
fi

fi
NEXT_MAJOR="${NEXT%%.*}"

log "Latest release: ${LATEST}; merged PR: ${PR_NUMBER:-none}; labels: ${LABELS:-none}; bump: ${BUMP}; next: ${NEXT}; resume: ${RESUME}"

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
  notice "DRY_RUN: would point major tag ${NEXT_MAJOR} at ${HEAD_SHA:0:7}."
  log "----- release notes -----"; cat "$NOTES_FILE"; log "-------------------------"
  exit 0
fi

# ---------------------------------------------------------------- create release
if [ "$RESUME" = false ]; then
  gh release create "$NEXT" --repo "$RELEASE_REPO" --target "$HEAD_SHA" \
    --title "$TITLE" --notes-file "$NOTES_FILE"
  log "Created release ${NEXT}."
else
  gh release view "$NEXT" --repo "$RELEASE_REPO" --json tagName >/dev/null \
    || die "Tag ${NEXT} exists but its GitHub release could not be read."
fi

WORK=""
MAJOR_TAG_FAILED=false
finish() {
  local rc=$?
  if [ -n "$WORK" ]; then rm -rf "$WORK"; fi
  if [ "$rc" -eq 0 ] && [ "$MAJOR_TAG_FAILED" = true ]; then rc=1; fi
  exit "$rc"
}
trap finish EXIT

# ---------------------------------------------------------------- floating major tag
# Minor and patch releases move vMAJOR to the new release commit; a major release
# creates the next major tag. A failure is reported after the data bump is attempted.
MAJOR_TAG_FAILED=false
update_major_tag() {
  local remote_tag current
  remote_tag="$(git ls-remote --tags origin "refs/tags/${NEXT_MAJOR}")" || return 1
  remote_tag="${remote_tag%%[[:space:]]*}"
  if [ -z "$remote_tag" ]; then
    gh api --method POST "repos/${RELEASE_REPO}/git/refs" \
      -f ref="refs/tags/${NEXT_MAJOR}" -f sha="$HEAD_SHA" --silent || return 1
  else
    current="$(git rev-parse -q --verify "refs/tags/${NEXT_MAJOR}^{commit}" || true)"
    if [ "$current" = "$HEAD_SHA" ]; then
      log "Major tag ${NEXT_MAJOR} already points at ${HEAD_SHA:0:7}."
      return 0
    fi
    if [ -n "$current" ] && ! git merge-base --is-ancestor "$current" "$HEAD_SHA"; then
      log "Refusing to move major tag ${NEXT_MAJOR} to a non-descendant commit."
      return 1
    fi
    gh api --method PATCH "repos/${RELEASE_REPO}/git/refs/tags/${NEXT_MAJOR}" \
      -f sha="$HEAD_SHA" -F force=true --silent || return 1
  fi
  log "Major tag ${NEXT_MAJOR} now points at ${HEAD_SHA:0:7}."
}
if ! update_major_tag; then
  MAJOR_TAG_FAILED=true
  printf '::error::Could not update major tag %s (check the repository tag rules). Continuing with the data repository bump.\n' "$NEXT_MAJOR" >&2
fi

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

BRANCH_STATUS=0
GIT_ASKPASS="$ASKPASS" GIT_TERMINAL_PROMPT=0 git ls-remote --exit-code --heads "$DATA_REPO_URL" "refs/heads/${BRANCH}" >/dev/null 2>&1 || BRANCH_STATUS=$?
case "$BRANCH_STATUS" in
  0|2) ;;
  *) die "Could not check for an existing bump branch in the data repository." ;;
esac

if [ "$BRANCH_STATUS" -eq 0 ]; then
  OPEN_PRS="$(GH_TOKEN="$SLAKT_BUMP_TOKEN" gh pr list --repo "$DATA_REPO" --head "$BRANCH" --state open --json number --jq 'length' 2>/dev/null || true)"
  [[ "$OPEN_PRS" =~ ^[0-9]+$ ]] || die "Could not list pull requests for ${BRANCH} in the data repository."
  if [ "$OPEN_PRS" -gt 0 ]; then
    notice "An open bump PR for ${BRANCH} already exists; not opening a duplicate."
    exit 0
  fi
  # The earlier run pushed the branch but failed to open the PR. Reuse the branch
  # only if it contains the expected version and checksum.
  git_data fetch --quiet --depth 1 origin "refs/heads/${BRANCH}" >/dev/null 2>&1 \
    || die "Could not read existing branch ${BRANCH} in the data repository."
  if ! git_data show FETCH_HEAD:slakt.config.json 2>/dev/null \
       | jq -e --arg v "$NEXT" --arg sha "$SHA" '.engine.version == $v and .engine.sha256 == $sha' >/dev/null 2>&1; then
    die "Existing branch ${BRANCH} does not pin the expected version and sha256; not opening a PR."
  fi
  notice "Branch ${BRANCH} exists without an open PR; opening the missing PR."
else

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
  -m "Uppdatera släktträdsmotor till gedcom-tree ${NEXT}" >/dev/null 2>&1 \
  || die "Could not commit the version bump."
git_data push --quiet origin "refs/heads/${BRANCH}" >/dev/null 2>&1 || die "Could not push ${BRANCH} to the data repository."
fi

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
