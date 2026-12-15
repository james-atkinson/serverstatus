import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  REMEASURE_MIN_AGE_MS,
  getFolderBreakdown,
  parseDuOutput,
  refreshDirectorySizes,
  remeasureFolder
} from "../src/services/systemHealth.js";

test("parseDuOutput splits the total from subfolders, largest first", () => {
  const stdout = [
    "1024\t/media/TV Shows/Small Show",
    "4096\t/media/TV Shows/Big Show",
    "4096\t/media/TV Shows/Another Big",
    "10240\t/media/TV Shows",
    ""
  ].join("\n");
  assert.deepEqual(parseDuOutput(stdout, "/media/TV Shows/"), {
    totalBytes: 10240 * 1024,
    filesBytes: (10240 - 9216) * 1024,
    folders: [
      { name: "Another Big", bytes: 4096 * 1024 },
      { name: "Big Show", bytes: 4096 * 1024 },
      { name: "Small Show", bytes: 1024 * 1024 }
    ]
  });
});

test("parseDuOutput keeps tabs in folder names and skips junk lines", () => {
  const stdout = "du: cannot read directory\n12\t/data/odd\tname\nnot-a-number\t/data/x\n20\t/data\n";
  assert.deepEqual(parseDuOutput(stdout, "/data").folders, [{ name: "odd\tname", bytes: 12 * 1024 }]);
});

test("parseDuOutput returns null without a total line", () => {
  assert.equal(parseDuOutput("", "/missing"), null);
  assert.equal(parseDuOutput("4\t/elsewhere/a\n", "/missing"), null);
});

test("getFolderBreakdown only answers for configured paths", () => {
  assert.equal(getFolderBreakdown("/etc", ["/media/TV Shows"]), null);
  assert.equal(getFolderBreakdown("/media/TV Shows/../../etc", ["/media/TV Shows"]), null);
  assert.deepEqual(getFolderBreakdown("/media/TV Shows", ["/media/TV Shows"]), {
    path: "/media/TV Shows",
    measuredAt: null,
    measuring: true,
    updating: false,
    found: false,
    totalBytes: null,
    filesBytes: 0,
    incomplete: false,
    folders: []
  });
});

test("a measured folder reports its subfolders largest first; a missing one reports found: false", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "serverstatus-du-"));
  const write = (rel, kib) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), Buffer.alloc(kib * 1024, 1));
  };
  write("Big/a.bin", 512);
  write("Medium/a.bin", 128);
  write("Small/a.bin", 8);
  write("loose.bin", 64);
  const missing = path.join(dir, "nope");

  await refreshDirectorySizes([dir, missing]);
  const result = getFolderBreakdown(dir, [dir, missing]);
  assert.equal(result.found, true);
  assert.equal(result.measuring, false);
  assert.deepEqual(
    result.folders.map((folder) => folder.name),
    ["Big", "Medium", "Small"]
  );
  assert.ok(result.filesBytes >= 64 * 1024, "loose files are counted separately");
  assert.ok(result.totalBytes >= 712 * 1024);

  const gone = getFolderBreakdown(missing, [dir, missing]);
  assert.equal(gone.found, false);
  assert.equal(gone.measuring, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("remeasureFolder picks up added and deleted folders, and reuses a result under 5 s old", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "serverstatus-du-"));
  const configured = [dir];
  const names = async () => (await remeasureFolder(dir, configured, Date.now() + REMEASURE_MIN_AGE_MS)).folders.map((f) => f.name);
  fs.mkdirSync(path.join(dir, "Keep"));
  fs.writeFileSync(path.join(dir, "Keep", "a.bin"), Buffer.alloc(64 * 1024, 1));

  assert.deepEqual(await names(), ["Keep"]);

  fs.mkdirSync(path.join(dir, "New Show"));
  fs.writeFileSync(path.join(dir, "New Show", "e01.mkv"), Buffer.alloc(256 * 1024, 1));
  assert.deepEqual(await names(), ["New Show", "Keep"]);

  // Within 5 s of the last measurement the stored result comes back unchanged.
  fs.rmSync(path.join(dir, "New Show"), { recursive: true });
  const recent = await remeasureFolder(dir, configured);
  assert.deepEqual(recent.folders.map((f) => f.name), ["New Show", "Keep"]);
  assert.deepEqual(await names(), ["Keep"]);

  assert.equal(await remeasureFolder("/etc", configured), null);
  fs.rmSync(dir, { recursive: true, force: true });
});
