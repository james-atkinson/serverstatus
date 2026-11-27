import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createPoller } from "./poller.js";

const deferred = () => {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

describe("createPoller", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test("runs immediately, then every interval after each run finishes", async () => {
    const task = vi.fn(async () => {});
    const poller = createPoller(task, 1000);
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(task).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(task).toHaveBeenCalledTimes(4);
    poller.stop();
  });

  test("never overlaps: a slow run delays the next one", async () => {
    const gate = deferred();
    const task = vi.fn(() => gate.promise);
    const poller = createPoller(task, 1000);
    poller.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(task).toHaveBeenCalledTimes(1);
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(task).toHaveBeenCalledTimes(2);
    poller.stop();
  });

  test("refresh during a run shares it instead of starting another", async () => {
    const gate = deferred();
    const task = vi.fn(() => gate.promise);
    const poller = createPoller(task, 1000);
    poller.start();
    const a = poller.refresh();
    const b = poller.refresh();
    expect(a).toBe(b);
    gate.resolve();
    await a;
    expect(task).toHaveBeenCalledTimes(1);
    poller.stop();
  });

  test("pause stops scheduling; resume runs at once only if a run is due", async () => {
    const task = vi.fn(async () => {});
    const poller = createPoller(task, 1000);
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    poller.pause();
    await vi.advanceTimersByTimeAsync(5000);
    expect(task).toHaveBeenCalledTimes(1);

    poller.resume();
    await vi.advanceTimersByTimeAsync(0);
    expect(task).toHaveBeenCalledTimes(2);

    poller.pause();
    await vi.advanceTimersByTimeAsync(300);
    poller.resume();
    await vi.advanceTimersByTimeAsync(0);
    expect(task).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(700);
    expect(task).toHaveBeenCalledTimes(3);
    poller.stop();
  });

  test("a failing task keeps the schedule going", async () => {
    const task = vi.fn(async () => {
      throw new Error("network down");
    });
    const poller = createPoller(task, 1000);
    poller.start();
    await vi.advanceTimersByTimeAsync(2000);
    expect(task).toHaveBeenCalledTimes(3);
    poller.stop();
  });

  test("stop aborts the in-flight run and nothing runs afterwards", async () => {
    let signal;
    const task = vi.fn((s) => {
      signal = s;
      return new Promise(() => {});
    });
    const poller = createPoller(task, 1000);
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    poller.stop();
    expect(signal.aborted).toBe(true);
    poller.resume();
    await poller.refresh();
    await vi.advanceTimersByTimeAsync(5000);
    expect(task).toHaveBeenCalledTimes(1);
  });
});
