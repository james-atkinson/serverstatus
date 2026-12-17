import { describe, expect, it } from "vitest";
import { busiestPeriod, shortPeriodLabel, usagePeriodLabel } from "./usage.js";

const day = (key, rxBytes, txBytes = 0, minutes = 1440) => ({ day: key, start: `${key}T00:00:00`, rxBytes, txBytes, minutes });

describe("busiestPeriod", () => {
  it("picks the period with the most download plus upload", () => {
    const periods = [day("2026-12-01", 100, 0), day("2026-12-02", 60, 50), day("2026-12-03", 0, 0, 0)];
    expect(busiestPeriod(periods).day).toBe("2026-12-02");
  });

  it("returns null when nothing was recorded", () => {
    expect(busiestPeriod([day("2026-12-01", 0, 0, 0)])).toBeNull();
    expect(busiestPeriod([])).toBeNull();
  });
});

describe("usagePeriodLabel", () => {
  it("names days by date, and the current day as today so far", () => {
    expect(usagePeriodLabel(day("2026-12-03", 1), "day")).toMatch(/3/);
    expect(usagePeriodLabel(day("2026-12-03", 1), "day", { current: true })).toBe("Today, so far");
    expect(shortPeriodLabel(day("2026-12-03", 1), "day")).toMatch(/3/);
  });

  it("gives an hour as a start–end range", () => {
    const hour = { start: new Date(2026, 11, 3, 14).toISOString(), rxBytes: 1, txBytes: 0, minutes: 60 };
    expect(usagePeriodLabel(hour, "hour")).toMatch(/14.00.15.00|2.00.PM.3.00.PM/i);
    expect(usagePeriodLabel(hour, "hour", { current: true })).toMatch(/so far$/);
  });
});
