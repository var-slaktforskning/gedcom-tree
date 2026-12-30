#!/usr/bin/env node
import assert from "node:assert/strict";
import test from "node:test";
import { classifyRuns, verifyConfigChange } from "./merge_bump.mjs";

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
