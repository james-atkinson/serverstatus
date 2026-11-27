// Checks that every text/background pairing the components use meets WCAG AA
// (4.5:1) in both themes, straight from tokens.css.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");

const block = (selector) => {
  const start = css.indexOf(selector);
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
};

const colors = (text) =>
  Object.fromEntries([...text.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,6})\b/gi)].map(([, name, hex]) => [name, hex]));

const dark = colors(block(":root {"));
const light = { ...dark, ...colors(block(':root[data-theme="light"]')) };

const luminance = (hex) => {
  const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join("")}` : hex;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// [foreground, background]
const PAIRS = [
  ...["text", "muted", "accent", "warn", "bad"].flatMap((fg) => ["bg", "surface", "surface-2"].map((bg) => [fg, bg])),
  ["accent", "accent-soft"], // "All systems normal" pill
  ["warn", "warn-soft"], // degraded pill, stale-data banner
  ["bad", "bad-soft"], // down pill, error banners
  ["surface", "accent"] // primary button
];

describe.each([
  ["dark", dark],
  ["light", light]
])("%s theme contrast", (_name, theme) => {
  it.each(PAIRS)("--%s on --%s is at least 4.5:1", (fg, bg) => {
    expect(theme[fg], `--${fg} is defined`).toBeTruthy();
    expect(theme[bg], `--${bg} is defined`).toBeTruthy();
    expect(ratio(theme[fg], theme[bg])).toBeGreaterThanOrEqual(4.5);
  });
});
