import test from "node:test";
import assert from "node:assert/strict";
import { asArray, pickArt } from "../src/services/plexData.js";

test("asArray wraps single values and drops empty ones", () => {
  assert.deepEqual(asArray(null), []);
  assert.deepEqual(asArray(undefined), []);
  assert.deepEqual(asArray({ a: 1 }), [{ a: 1 }]);
  assert.deepEqual(asArray([1, 2]), [1, 2]);
});

test("pickArt prefers show art over episode art", () => {
  const entry = {
    grandparentThumb: "/library/metadata/1/thumb/1",
    parentThumb: "/library/metadata/2/thumb/2",
    thumb: "/library/metadata/3/thumb/3",
    art: "/library/metadata/3/art/3"
  };
  assert.deepEqual(pickArt(entry), { artPath: "/library/metadata/1/thumb/1", artUrl: null });
  assert.deepEqual(pickArt({ thumb: "/t", art: "/a" }), { artPath: "/t", artUrl: null });
  assert.deepEqual(pickArt({ art: "/a" }), { artPath: "/a", artUrl: null });
});

test("pickArt passes absolute URLs through as artUrl", () => {
  assert.deepEqual(pickArt({ thumb: "https://metadata-static.plex.tv/x.jpg" }), {
    artPath: null,
    artUrl: "https://metadata-static.plex.tv/x.jpg"
  });
  assert.deepEqual(pickArt({}), { artPath: null, artUrl: null });
});
