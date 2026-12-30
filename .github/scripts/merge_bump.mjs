#!/usr/bin/env node
// Verify, wait for data-repository CI, and squash-merge an engine bump PR.
// The engine repository is public: never print API responses or data-repo content.
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const REQUIRED_WORKFLOW = ".github/workflows/validate.yml";

export function verifyConfigChange(beforeText, afterText, version, sha256) {
  const before = JSON.parse(beforeText);
  const after = JSON.parse(afterText);
  if (!before.engine || typeof before.engine !== "object" ||
      !after.engine || typeof after.engine !== "object") return false;
  if (after.engine.version !== version || after.engine.sha256 !== sha256) return false;
  if (before.engine.version === version) return false;

  // Reconstruct the only permitted textual change and compare byte for byte.
  const start = beforeText.search(/"engine"\s*:\s*\{/);
  if (start < 0) return false;
  // The first closing brace ends the engine block only if engine is a flat object.
  // Reject nested engine objects explicitly instead of truncating the block there.
  if ([before.engine, after.engine].some((engine) =>
      Object.values(engine).some((value) => value !== null && typeof value === "object"))) return false;
  const end = beforeText.indexOf("}", start);
  if (end < 0) return false;
  let block = beforeText.slice(start, end);
  const v = /("version"\s*:\s*")[^"]*(")/;
  if (!v.test(block)) return false;
  block = block.replace(v, (_m, a, b) => a + version + b);
  const s = /("sha256"\s*:\s*")[^"]*(")/;
  if (s.test(block)) block = block.replace(s, (_m, a, b) => a + sha256 + b);
  else block = block.replace(/("version"\s*:\s*"[^"]*")/,
    (_m, a) => a + ",\n    \"sha256\": \"" + sha256 + "\"");
  return beforeText.slice(0, start) + block + beforeText.slice(end) === afterText;
}

export function newer(a, b) {
  const parse = (x) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(x || "");
  const pa = parse(a), pb = parse(b);
  if (!pa || !pb) return false;
  for (let i = 1; i <= 3; i++) {
    if (Number(pa[i]) !== Number(pb[i])) return Number(pa[i]) > Number(pb[i]);
  }
  return false;
}

// Returns pending, success or failure. Only pull_request runs for the exact
// PR head count. The latest run of each workflow is the authoritative one.
export function classifyRuns(runs, headSha) {
  if (!Array.isArray(runs)) throw new Error("invalid workflow response");
  const latest = new Map();
  for (const run of runs) {
    if (run.head_sha !== headSha || run.event !== "pull_request") continue;
    const key = String(run.workflow_id ?? run.path);
    const prev = latest.get(key);
    if (!prev || Number(run.id) > Number(prev.id)) latest.set(key, run);
  }
  const selected = [...latest.values()];
  if (selected.some((r) => r.status !== "completed")) return "pending";
  if (selected.some((r) => r.conclusion !== "success")) return "failure";
  if (!selected.some((r) => r.path === REQUIRED_WORKFLOW)) return "pending";
  return "success";
}

class Stop extends Error {}
function stop(message) { throw new Stop(message); }

async function main() {
  const env = process.env;
  const repo = env.DATA_REPO;
  const number = env.BUMP_PR;
  const branch = env.BRANCH;
  const version = env.NEXT;
  const sha256 = env.SHA;
  const dir = env.WORK + "/data";
  const initial = Number(env.BUMP_INITIAL_WAIT_SECONDS ?? 30);
  const interval = Number(env.BUMP_POLL_SECONDS ?? 30);
  const timeout = Number(env.BUMP_TIMEOUT_SECONDS ?? 1200);
  const token = env.SLAKT_BUMP_TOKEN;

  function run(cmd, args) {
    return spawnSync(cmd, args, {
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
      env: {
        ...env,
        GH_TOKEN: token,
        GIT_ASKPASS: env.WORK + "/askpass.sh",
        GIT_TERMINAL_PROMPT: "0",
      },
    });
  }
  function gh(args) {
    const r = run("gh", args);
    if (r.status !== 0) {
      const err = new Error("GitHub request failed");
      err.status = /HTTP (401|403|404)/.exec(r.stderr || "")?.[1];
      throw err;
    }
    return r.stdout;
  }
  function api(path) { return JSON.parse(gh(["api", "repos/" + repo + path])); }
  function git(args) {
    const r = run("git", ["-C", dir, ...args]);
    if (r.status !== 0) stop("could not inspect the bump pull request in the data repository");
    return r.stdout;
  }

  let expectedHead = null;

  function verify() {
    const pr = api("/pulls/" + number);
    if (pr.state !== "open" || pr.draft === true) stop("the bump pull request is not open and ready for merging");
    if (pr.base?.ref !== "main" || pr.head?.ref !== branch ||
        pr.head?.repo?.full_name !== repo || pr.base?.repo?.full_name !== repo) {
      stop("the bump pull request has an unexpected branch or repository");
    }
    if (!pr.head?.sha) stop("could not determine the bump pull request head");
    if (expectedHead && pr.head.sha !== expectedHead) stop("the bump pull request changed while waiting for CI");
    expectedHead = pr.head.sha;

    const files = api("/pulls/" + number + "/files?per_page=100");
    if (pr.changed_files !== 1 || !Array.isArray(files) || files.length !== 1 ||
        files[0].filename !== "slakt.config.json" || files[0].status !== "modified" ||
        files[0].previous_filename) {
      stop("the bump pull request changes files other than slakt.config.json, or has an unexpected diff");
    }

    git(["fetch", "--quiet", "origin",
      "+refs/heads/main:refs/remotes/origin/main",
      "+refs/heads/" + branch + ":refs/remotes/origin/" + branch]);
    const mainSha = git(["rev-parse", "refs/remotes/origin/main"]).trim();
    const head = git(["rev-parse", "refs/remotes/origin/" + branch]).trim();
    if (head !== expectedHead) stop("the bump pull request changed during verification");

    // Find the merge base, deepening the shallow clone if necessary.
    let base = "";
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = run("git", ["-C", dir, "merge-base", mainSha, head]);
      if (r.status === 0 && r.stdout.trim()) { base = r.stdout.trim(); break; }
      git(["fetch", "--quiet", "--deepen=" + String(20 * (attempt + 1)), "origin",
        "refs/heads/main", "refs/heads/" + branch]);
    }
    if (!base) stop("could not determine the base of the bump pull request");

    const changes = git(["diff", "--raw", "--no-renames", "--no-abbrev", base, head, "--"]).trim().split("\n");
    if (changes.length !== 1 ||
        !/^:100644 100644 [0-9a-f]+ [0-9a-f]+ M\tslakt\.config\.json$/.test(changes[0])) {
      stop("the bump pull request must change only slakt.config.json");
    }
    let ok = false;
    try {
      ok = verifyConfigChange(
        git(["show", base + ":slakt.config.json"]),
        git(["show", head + ":slakt.config.json"]),
        version, sha256);
    } catch { ok = false; }
    if (!ok) stop("the bump pull request must change only engine.version and engine.sha256 to the expected release values");

    const current = JSON.parse(git(["show", mainSha + ":slakt.config.json"]));
    if (newer(current.engine?.version, version) || current.engine?.version === version) {
      stop("the data repository already pins this or a newer engine version");
    }
    return pr;
  }

  const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, Math.max(0, seconds) * 1000));
  let label = "Bump PR";
  try {
    if (!/^\d+$/.test(number || "") || !repo || !token || !dir || !branch ||
        !/^v\d+\.\d+\.\d+$/.test(version || "") || !/^[0-9a-f]{64}$/.test(sha256 || "")) {
      stop("invalid auto-merge input");
    }
    label = "Bump PR https://github.com/" + repo + "/pull/" + number;
    verify();

    const started = Date.now();
    const remaining = () => timeout - (Date.now() - started) / 1000;
    await sleep(Math.min(initial, timeout));
    let last = "pending";
    while (true) {
      if (remaining() <= 0) {
        stop(last === "error"
          ? "timed out waiting for CI; the last attempt to read CI failed"
          : "timed out waiting for data repository CI");
      }
      try {
        // Query without filtering events would also return runs on the same head;
        // pull_request is the event that validates this bump PR.
        const data = api("/actions/runs?head_sha=" + encodeURIComponent(expectedHead) + "&per_page=100");
        if (!data || !Array.isArray(data.workflow_runs)) throw new Error("invalid response");
        if (Number(data.total_count) > data.workflow_runs.length) stop("too many workflow runs to verify CI safely");
        last = classifyRuns(data.workflow_runs, expectedHead);
      } catch (e) {
        if (e instanceof Stop) throw e;
        if (e.status) stop("could not read data repository CI (HTTP " + e.status + "); check that SLAKT_BUMP_TOKEN has Actions: read-only");
        last = "error";
      }
      if (last === "success") break;
      if (last === "failure") stop("data repository CI failed or did not complete successfully");
      await sleep(Math.min(interval, Math.max(0, remaining())));
    }

    const finalPr = verify();
    if (finalPr.mergeable === false) stop("the bump pull request has merge conflicts");

    const r = run("gh", [
      "pr", "merge", number, "--repo", repo,
      "--squash", "--delete-branch",
      "--match-head-commit", expectedHead,
      "--subject", "Uppdatera släktträdsmotor till gedcom-tree " + version,
      "--body", "Automatisk uppdatering efter grön CI. " + label,
      "--author-email", "47656513+daerio@users.noreply.github.com",
    ]);
    let merged = false;
    try { merged = api("/pulls/" + number).merged === true; } catch { merged = false; }
    if (!merged) {
      if (r.status === 0) stop("merge was requested but could not be confirmed; check the pull request");
      stop("GitHub did not merge the bump pull request");
    }
    if (r.status !== 0) {
      console.log("::warning::" + label + " was merged, but the merge command reported a cleanup error; check whether the bump branch was deleted.");
    }
    console.log("Merged bump PR: https://github.com/" + repo + "/pull/" + number);
  } catch (e) {
    const reason = e instanceof Stop ? e.message : "could not verify or merge the bump pull request";
    console.log("::notice::" + label + ": automatic merge stopped because " + reason + ". Check the pull request; it is left unmerged unless already merged.");
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
