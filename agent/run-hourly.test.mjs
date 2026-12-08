import assert from "node:assert/strict";
import test from "node:test";

import { isDirectRun, parseArguments } from "./run-hourly.mjs";

test("parseArguments defaults keep hosting and chain on", () => {
  const options = parseArguments([]);
  assert.equal(options.dryRun, false);
  assert.equal(options.skipHost, false);
  assert.equal(options.skipChain, false);
  assert.equal(options.waitMs, 20_000);
});

test("parseArguments accepts dry-run and skip flags", () => {
  const options = parseArguments([
    "--dry-run",
    "--skip-host",
    "--skip-chain",
    "--policy",
    "testnet",
    "--wait-ms",
    "1000",
    "--retries",
    "2",
    "--retry-ms",
    "500",
  ]);
  assert.equal(options.dryRun, true);
  assert.equal(options.skipHost, true);
  assert.equal(options.skipChain, true);
  assert.equal(options.policy, "testnet");
  assert.equal(options.waitMs, 1000);
  assert.equal(options.retries, 2);
  assert.equal(options.retryMs, 500);
});

test("parseArguments rejects unknown flags", () => {
  assert.throws(() => parseArguments(["--nope"]), /Unknown argument/);
});

test("isDirectRun is false for a different entry path", () => {
  assert.equal(isDirectRun(new URL("./run-window.mjs", import.meta.url).href), false);
});
