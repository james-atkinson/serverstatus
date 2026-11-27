import test from "node:test";
import assert from "node:assert/strict";
import { every } from "../src/jobs/every.js";

const quietLogger = () => {
  const calls = { warn: [], error: [] };
  return {
    calls,
    warn: (...args) => calls.warn.push(args.join(" ")),
    error: (...args) => calls.error.push(args.join(" "))
  };
};

test("runs the task on each interval", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let count = 0;
  const job = every("count", 1000, () => {
    count += 1;
  });
  // Let each run finish (the overlap guard clears asynchronously) before the next tick.
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  for (let i = 0; i < 3; i += 1) {
    t.mock.timers.tick(1000);
    await settle();
  }
  job.stop();
  t.mock.timers.tick(3000);
  await settle();
  assert.equal(count, 3);
});

test("skips a run while the previous one is still in progress", async () => {
  const logger = quietLogger();
  let release;
  let starts = 0;
  const job = every(
    "slow",
    60_000,
    () => {
      starts += 1;
      return new Promise((resolve) => {
        release = resolve;
      });
    },
    { logger }
  );
  const first = job.run();
  await job.run();
  assert.equal(starts, 1);
  assert.match(logger.calls.warn[0], /\[slow\] previous run still in progress/);
  release();
  await first;
  const third = job.run();
  assert.equal(starts, 2);
  release();
  await third;
  job.stop();
});

test("logs task errors instead of throwing, and keeps running", async () => {
  const logger = quietLogger();
  let attempts = 0;
  const job = every(
    "flaky",
    60_000,
    async () => {
      attempts += 1;
      throw new Error("boom");
    },
    { logger }
  );
  await job.run();
  await job.run();
  job.stop();
  assert.equal(attempts, 2);
  assert.equal(logger.calls.error.length, 2);
  assert.match(logger.calls.error[0], /\[flaky\] failed: boom/);
});
