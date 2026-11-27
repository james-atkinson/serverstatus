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

test("accountNamesById maps the /accounts container, skipping unnamed accounts", async () => {
  const { accountNamesById } = await import("../src/services/plexData.js");
  const names = accountNamesById({
    Account: [
      { id: 0, name: "" },
      { id: 1, name: "Owner" },
      { id: 52, name: "Guest" }
    ]
  });
  assert.deepEqual([...names], [["1", "Owner"], ["52", "Guest"]]);
  assert.deepEqual([...accountNamesById({ Account: { id: 3, name: "Solo" } })], [["3", "Solo"]]);
  assert.equal(accountNamesById(undefined).size, 0);
});

test("buildPlexWebUrl links to the item, with the server when known", async () => {
  const { buildPlexWebUrl } = await import("../src/services/plexData.js");
  assert.equal(
    buildPlexWebUrl({ ratingKey: "42" }, "abc"),
    "https://app.plex.tv/desktop/#!/server/abc/details?key=%2Flibrary%2Fmetadata%2F42"
  );
  assert.equal(
    buildPlexWebUrl({ key: "/library/metadata/7" }, null),
    "https://app.plex.tv/desktop/#!/details?key=%2Flibrary%2Fmetadata%2F7"
  );
  assert.equal(buildPlexWebUrl({}, "abc"), null);
});
