import { describe, expect, it } from "vitest";
import { diagnose, isLocalTarget } from "./diagnosis.js";

const up = (target, latencyMs) => ({ target, latencyMs, success: true });
const down = (target) => ({ target, latencyMs: null, success: false });
const usual = { "10.0.0.1": { p50Ms: 4 }, "8.8.8.8": { p50Ms: 30 }, "1.1.1.1": { p50Ms: 25 } };

describe("isLocalTarget", () => {
  it("recognises private addresses and local hostnames", () => {
    for (const target of ["10.0.0.1", "192.168.1.1", "172.16.0.1", "172.31.255.1", "router.lan", "nas.local", "fd12:3456::1"]) {
      expect(isLocalTarget(target), target).toBe(true);
    }
    for (const target of ["8.8.8.8", "172.32.0.1", "1.1.1.1", "example.com"]) {
      expect(isLocalTarget(target), target).toBe(false);
    }
  });
});

describe("diagnose", () => {
  it("waits when there are no checks", () => {
    expect(diagnose([]).tone).toBe("unknown");
  });

  it("blames the home network when the router is unreachable", () => {
    const result = diagnose([down("10.0.0.1"), down("8.8.8.8")], usual);
    expect(result).toMatchObject({ tone: "down", title: "Can't reach your router" });
  });

  it("doesn't call a working connection down when only the router ignores pings", () => {
    const result = diagnose([down("10.0.0.1"), up("8.8.8.8", 30)], usual);
    expect(result).toMatchObject({ tone: "warn", title: "Router not answering pings" });
    expect(result.detail).toContain("PING_TARGETS");
  });

  it("blames the ISP when the router answers but the internet doesn't", () => {
    const result = diagnose([up("10.0.0.1", 4), down("8.8.8.8")], usual);
    expect(result.tone).toBe("down");
    expect(result.title).toBe("Internet is down");
    expect(result.detail).toContain("Your router answers (4 ms)");
    expect(result.detail).toContain("ISP");
  });

  it("asks for a router target when it can't tell", () => {
    expect(diagnose([down("8.8.8.8")], usual).detail).toContain("PING_TARGETS");
    expect(diagnose([up("8.8.8.8", 30)], usual).detail).toContain("PING_TARGETS");
  });

  it("calls out a single internet target failing while others answer", () => {
    const result = diagnose([up("10.0.0.1", 4), down("8.8.8.8"), up("1.1.1.1", 25)], usual);
    expect(result).toMatchObject({ tone: "warn", title: "8.8.8.8 not answering" });
  });

  it("flags slowdowns against each target's usual latency", () => {
    expect(diagnose([up("10.0.0.1", 40), up("8.8.8.8", 31)], usual).title).toBe("Home network slower than usual");
    const internet = diagnose([up("10.0.0.1", 4), up("8.8.8.8", 95)], usual);
    expect(internet.title).toBe("Internet slower than usual");
    expect(internet.detail).toContain("usually 30 ms");
    // Twice a tiny median isn't "slow" unless it's also 20 ms more.
    expect(diagnose([up("10.0.0.1", 9), up("8.8.8.8", 31)], usual).tone).toBe("up");
  });

  it("summarises a healthy connection", () => {
    expect(diagnose([up("10.0.0.1", 4.2), up("8.8.8.8", 31.6)], usual)).toEqual({
      tone: "up",
      title: "Connection healthy",
      detail: "Router 4 ms · internet 32 ms"
    });
  });
});
