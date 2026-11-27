import test from "node:test";
import assert from "node:assert/strict";
import { cached, singleFlight } from "../src/lib/cache.js";

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

test("cached reuses the value until the TTL passes", async () => {
  let clock = 0;
  let calls = 0;
  const get = cached(1000, async () => ++calls, { now: () => clock });
  assert.equal(await get(), 1);
  clock = 999;
  assert.equal(await get(), 1);
  clock = 1000;
  assert.equal(await get(), 2);
});

test("cached shares one in-flight call between concurrent callers", async () => {
  const gate = deferred();
  let calls = 0;
  const get = cached(1000, () => {
    calls += 1;
    return gate.promise;
  });
  const results = Promise.all([get(), get(), get()]);
  gate.resolve("value");
  assert.deepEqual(await results, ["value", "value", "value"]);
  assert.equal(calls, 1);
});

test("cached doesn't cache failures", async () => {
  let calls = 0;
  const get = cached(1000, async () => {
    calls += 1;
    if (calls === 1) throw new Error("upstream down");
    return "ok";
  });
  await assert.rejects(get(), /upstream down/);
  assert.equal(await get(), "ok");
});

test("cached.clear forces the next call to refresh", async () => {
  let calls = 0;
  const get = cached(60_000, async () => ++calls);
  await get();
  get.clear();
  assert.equal(await get(), 2);
});

test("singleFlight shares a running call but starts fresh afterwards", async () => {
  const gate = deferred();
  let calls = 0;
  const run = singleFlight(() => {
    calls += 1;
    return calls === 1 ? gate.promise : Promise.resolve("second");
  });
  const a = run();
  const b = run();
  gate.resolve("first");
  assert.deepEqual(await Promise.all([a, b]), ["first", "first"]);
  assert.equal(await run(), "second");
  assert.equal(calls, 2);
});
