import { describe, expect, test } from "vitest";
import {
  formatBytes,
  formatDuration,
  formatEpisode,
  formatLoad,
  formatNumber,
  formatPercent,
  formatRate,
  formatTimeAgo,
  formatUpcoming
} from "./format.js";

describe("formatBytes / formatRate", () => {
  test("scales by 1024 and rounds", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(12.3 * 1024 ** 3)).toBe("12.3 GB");
    expect(formatBytes(3.6 * 1024 ** 4)).toBe("3.6 TB");
  });
  test("rejects missing and negative values", () => {
    expect(formatBytes(null)).toBe("n/a");
    expect(formatBytes(-1)).toBe("n/a");
    expect(formatRate(undefined)).toBe("n/a");
  });
  test("formats rates", () => {
    expect(formatRate(4 * 1024 * 1024)).toBe("4.0 MB/s");
  });
});

describe("formatDuration", () => {
  test("picks the two largest units", () => {
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(5 * 60)).toBe("5m");
    expect(formatDuration(2 * 3600 + 7 * 60)).toBe("2h 7m");
    expect(formatDuration(40 * 86400 + 3 * 3600)).toBe("40d 3h");
  });
  test("rejects invalid input", () => {
    expect(formatDuration(-5)).toBe("n/a");
    expect(formatDuration(Number.NaN)).toBe("n/a");
  });
});

describe("numbers", () => {
  test("formatPercent handles percent and fraction input", () => {
    expect(formatPercent(21.34)).toBe("21%");
    expect(formatPercent(0.995, { fraction: true, digits: 1 })).toBe("99.5%");
    expect(formatPercent(null)).toBe("n/a");
  });
  test("formatNumber rounds and appends a unit", () => {
    expect(formatNumber(35.07, "ms")).toBe("35 ms");
    expect(formatNumber(183.15, "Mbps", { digits: 1 })).toBe("183.2 Mbps");
    expect(formatNumber(undefined, "ms")).toBe("n/a");
  });
  test("formatLoad", () => {
    expect(formatLoad([2.41, 2.7, 2.6])).toBe("2.41 2.70 2.60");
    expect(formatLoad([])).toBe("n/a");
  });
  test("formatEpisode", () => {
    expect(formatEpisode(2, 4)).toBe("S02E04");
    expect(formatEpisode(undefined, 4)).toBe("");
  });
});

describe("relative dates", () => {
  const now = new Date(2026, 5, 15, 12, 0, 0);
  const at = (days, hours = 0, minutes = 0) => new Date(2026, 5, 15 + days, 12 + hours, minutes);

  test("formatTimeAgo", () => {
    expect(formatTimeAgo(at(0, 0, 0), now)).toBe("just now");
    expect(formatTimeAgo(at(0, 0, -5), now)).toBe("5m ago");
    expect(formatTimeAgo(at(0, -3), now)).toBe("3h ago");
    expect(formatTimeAgo(at(-1), now)).toBe("yesterday");
    expect(formatTimeAgo(at(-4), now)).toBe("4d ago");
    expect(formatTimeAgo("nonsense", now)).toBe("n/a");
  });

  test("formatUpcoming", () => {
    expect(formatUpcoming(at(0, 9), now)).toMatch(/^today /);
    expect(formatUpcoming(at(1), now)).toMatch(/^tomorrow /);
    expect(formatUpcoming(at(3), now)).toBe("in 3 days");
    expect(formatUpcoming(at(7), now)).toBe("in 1 week");
    expect(formatUpcoming(at(20), now)).toBe("in 3 weeks");
    expect(formatUpcoming(at(65), now)).toBe("in 2 months");
    expect(formatUpcoming(null, now)).toBe("n/a");
  });
});
