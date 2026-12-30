#!/usr/bin/env node
import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { classifyRuns, newer, verifyConfigChange } from "./merge_bump.mjs";

const oldSha = "a".repeat(64), newSha = "b".repeat(64);
const config = (version = "v1.0.0", sha256 = oldSha) => ({
  schemaVersion: 1,
  engine: { repo: "example/engine", version, sha256 },
  title: "Test",
});
const text = (value) => JSON.stringify(value, null, 2) + "\n";
const before = text(config());
const after = text(config("v1.1.0", newSha));
const valid = (a, b = before) => verifyConfigChange(b, a, "v1.1.0", newSha);

test("accepts only the expected engine version and checksum change", () => {
  assert.equal(valid(after), true);
  const c = config();
  delete c.engine.sha256;
  assert.equal(valid(after, text(c)), true);
});

test("rejects other configuration, version, checksum, and formatting changes", () => {
  for (const mutate of [
    (c) => { c.title = "Changed"; },
    (c) => { c.engine.repo = "example/other"; },
    (c) => { c.engine.version = "v2.0.0"; },
    (c) => { c.engine.sha256 = oldSha; },
    (c) => { c.extra = true; },
  ]) {
    const c = JSON.parse(after);
    mutate(c);
    assert.equal(valid(text(c)), false);
  }
  assert.equal(valid(after + "\n"), false);
  assert.equal(valid(before), false);
});

const head = "c".repeat(64);
const run = (overrides = {}) => ({
  id: 1, workflow_id: 1, path: ".github/workflows/validate.yml",
  event: "pull_request", head_sha: head, status: "completed", conclusion: "success",
  ...overrides,
});

test("classifies data repository CI", () => {
  assert.equal(classifyRuns([], head), "pending");
  assert.equal(classifyRuns([run()], head), "success");
  for (const status of ["queued", "in_progress", "waiting", "pending"]) {
    assert.equal(classifyRuns([run({ status, conclusion: null })], head), "pending");
  }
  for (const conclusion of ["failure", "cancelled", "timed_out", "skipped", "neutral", "action_required", null]) {
    assert.equal(classifyRuns([run({ conclusion })], head), "failure");
  }
  assert.equal(classifyRuns([run({ head_sha: "d".repeat(64) })], head), "pending");
  assert.equal(classifyRuns([run({ event: "push" })], head), "pending");
  assert.equal(classifyRuns([run(), run({ id: 2, workflow_id: 2, path: ".github/workflows/other.yml", conclusion: "failure" })], head), "failure");
  assert.equal(classifyRuns([run({ conclusion: "failure" }), run({ id: 2 })], head), "success");
  assert.equal(classifyRuns([run(), run({ id: 2, conclusion: "failure" })], head), "failure");
});

test("remains pending when all runs are green but validate.yml is missing", () => {
  assert.equal(classifyRuns([run({ path: ".github/workflows/other.yml" })], head), "pending");
});

test("compares versions numerically and rejects invalid formats", () => {
  assert.equal(newer("v1.10.0", "v1.9.0"), true);
  assert.equal(newer("v1.9.0", "v1.10.0"), false);
  assert.equal(newer("v2.0.0", "v1.10.0"), true);
  assert.equal(newer("v1.1.1", "v1.1.0"), true);
  assert.equal(newer("v1.1.0", "v1.1.0"), false);
  for (const invalid of ["", "1.2.0", "v1.2", "v1.2.0-beta", "latest", undefined, null]) {
    assert.equal(newer(invalid, "v1.1.0"), false);
    assert.equal(newer("v1.1.0", invalid), false);
  }
});

test("rejects a nested engine object", () => {
  const make = (version, sha256, nestedFirst) => {
    const c = config(version, sha256);
    c.engine = nestedFirst
      ? { options: { enabled: true }, ...c.engine }
      : { ...c.engine, options: { enabled: true } };
    return text(c);
  };
  for (const nestedFirst of [true, false]) {
    assert.equal(valid(make("v1.1.0", newSha, nestedFirst), make("v1.0.0", oldSha, nestedFirst)), false);
  }
});

test("does not merge when the data repository already pins this or a newer version", () => {
  for (const currentVersion of ["v1.0.0", "v1.1.0", "v1.2.0", "v1.10.0"]) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "merge-bump-"));
    try {
      const dir = path.join(work, "data");
      const bin = path.join(work, "bin");
      const remote = path.join(work, "remote.git");
      fs.mkdirSync(dir);
      fs.mkdirSync(bin);
      const env = {
        ...process.env,
        PATH: bin + path.delimiter + process.env.PATH,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.invalid",
        GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.invalid",
      };
      const git = (...args) => {
        const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", env });
        assert.equal(r.status, 0, r.stderr);
        return r.stdout.trim();
      };
      const commit = (value, message) => {
        fs.writeFileSync(path.join(dir, "slakt.config.json"), value);
        git("add", "slakt.config.json");
        git("commit", "-qm", message);
        return git("rev-parse", "HEAD");
      };
      git("init", "-q", "-b", "main");
      git("init", "-q", "--bare", remote);
      git("remote", "add", "origin", remote);
      const base = commit(before, "initial");
      git("checkout", "-q", "-b", "engine/bump-v1.1.0");
      const bump = commit(after, "bump");
      git("checkout", "-q", "main");
      if (currentVersion !== "v1.0.0") commit(text(config(currentVersion, oldSha)), "update main");
      git("push", "-q", "origin", "main", "engine/bump-v1.1.0");

      const repo = "example/data";
      const state = path.join(work, "merged");
      const fixture = path.join(work, "fixture.json");
      fs.writeFileSync(fixture, JSON.stringify({
        state, repo,
        pr: {
          state: "open", draft: false, changed_files: 1, mergeable: true,
          base: { ref: "main", sha: base, repo: { full_name: repo } },
          head: { ref: "engine/bump-v1.1.0", sha: bump, repo: { full_name: repo } },
        },
      }));
      const fakeGh = [
        "#!" + process.execPath,
        'const fs = require("fs");',
        'const f = JSON.parse(fs.readFileSync(process.env.FAKE_GH_FIXTURE, "utf8"));',
        "const a = process.argv.slice(2);",
        'const p = "repos/" + f.repo;',
        "let out;",
        'if (a[0] === "pr" && a[1] === "merge") { fs.writeFileSync(f.state, "1"); process.exit(0); }',
        'else if (a[1] === p + "/pulls/1") { const done = fs.existsSync(f.state); out = { ...f.pr, merged: done, state: done ? "closed" : "open" }; }',
        'else if (a[1] === p + "/pulls/1/files?per_page=100") out = [{ filename: "slakt.config.json", status: "modified" }];',
        'else if (a[1] && a[1].startsWith(p + "/actions/runs?")) {',
        '  const runs = [{ id: 1, workflow_id: 1, path: ".github/workflows/validate.yml", event: "pull_request", head_sha: f.pr.head.sha, status: "completed", conclusion: "success" }];',
        "  out = { total_count: 1, workflow_runs: runs };",
        "} else process.exit(99);",
        "console.log(JSON.stringify(out));",
        "",
      ].join("\n");
      fs.writeFileSync(path.join(bin, "gh"), fakeGh, { mode: 0o755 });

      const r = spawnSync(process.execPath, [fileURLToPath(new URL("./merge_bump.mjs", import.meta.url))], {
        encoding: "utf8",
        env: {
          ...env, FAKE_GH_FIXTURE: fixture, DATA_REPO: repo, BUMP_PR: "1",
          BRANCH: "engine/bump-v1.1.0", NEXT: "v1.1.0", SHA: newSha, WORK: work,
          SLAKT_BUMP_TOKEN: "dummy-test-token",
          BUMP_INITIAL_WAIT_SECONDS: "0", BUMP_POLL_SECONDS: "0", BUMP_TIMEOUT_SECONDS: "2",
        },
      });
      const output = r.stdout + r.stderr;
      if (currentVersion === "v1.0.0") {
        assert.equal(r.status, 0, output);
        assert.equal(fs.existsSync(state), true);
      } else {
        assert.equal(r.status, 1, output);
        assert.match(output, /the data repository already pins this or a newer engine version/);
        assert.equal(fs.existsSync(state), false);
      }
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  }
});
