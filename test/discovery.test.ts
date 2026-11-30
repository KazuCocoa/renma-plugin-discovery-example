import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { digest, search, eligible } from "../plugin/discover.ts";

const root = resolve(import.meta.dirname, "../plugin");
const catalog = JSON.parse(readFileSync(join(root, "catalog.json"), "utf8"));
const shortlist = (q: string) => search(root, q).results.map((r) => r.id);
const notes = "skill.release-notes";
const summary = "skill.change-summary";

test("exact ID and name return only their target", () => {
  assert.deepEqual(shortlist(" SKILL.RELEASE-NOTES "), [notes]);
  assert.deepEqual(shortlist("change-summary"), [summary]);
});
test("BM25 ranks ambiguous and keyword queries over eligible documents", () => {
  assert.deepEqual(shortlist("draft release notes"), [notes, summary]);
  assert.deepEqual(shortlist("changelog"), [notes]);
  assert.deepEqual(shortlist("align telescope"), []);
  assert.deepEqual(shortlist(""), []);
});
test("deny duplicate, superseded, unreviewed and wrong scope before ranking", () => {
  for (const q of ["skill.duplicate", "copy-a", "legacy-notes", "draft-audit"])
    assert.deepEqual(shortlist(q), []);
  assert.deepEqual(search(root, "release", "engineering").results, []);
  const e = catalog.entries.find((e: any) => e.id === notes);
  for (const variation of [
    { scope: null },
    { unique: false },
    { valid: false },
    { ownership: {} },
    { review: null },
    { lifecycle: "experimental" },
    { supersededBy: [summary] },
    { dependencies: [{ resolved: false }] },
  ]) {
    assert.ok(!eligible({ ...e, ...variation }, "docs"));
  }
});
test("source-path join preserves duplicate rows and keeps routing separate", () => {
  assert.equal(
    catalog.entries.filter((e: any) => e.id === "skill.duplicate").length,
    2,
  );
  const e = catalog.entries.find((e: any) => e.id === summary);
  assert.deepEqual(e.routing, {
    eligible: true,
    published: false,
    reachability: "not-reached",
  });
  assert.ok(eligible(e, "docs"));
  assert.equal(
    catalog.entries.find((e: any) => e.id === notes).dependencies[0].targetId,
    summary,
  );
});
test("fallback exposes precisely the build-time eligible paths", () => {
  const md = readFileSync(join(root, "CATALOG.md"), "utf8");
  for (const e of catalog.entries)
    assert.equal(md.includes(e.packagePath), Boolean(eligible(e, "docs")));
});
function copy(t: any) {
  const dir = mkdtempSync(join(tmpdir(), "discovery-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(root, dir, { recursive: true });
  return dir;
}
test("changed or missing candidate is reported and skipped", (t) => {
  const dir = copy(t);
  const path = join(dir, "library/skills/release-notes/SKILL.md");
  writeFileSync(path, "changed");
  for (const message of [/digest mismatch/, /ENOENT/]) {
    const report = search(dir, "draft release notes");
    assert.deepEqual(
      report.results.map((r) => r.id),
      [summary],
    );
    assert.match(report.warnings[0], message);
    rmSync(path, { force: true });
  }
});
test("stale catalog and missing bootstrap fail closed", (t) => {
  const dir = copy(t);
  const file = join(dir, "catalog.json");
  writeFileSync(file, JSON.stringify({ ...catalog, sourceRevision: "stale" }));
  assert.throws(() => search(dir, "release"), /digest mismatch/);
  const release = JSON.parse(readFileSync(join(dir, "release.json"), "utf8"));
  release.files["catalog.json"] = digest(readFileSync(file));
  writeFileSync(join(dir, "release.json"), JSON.stringify(release));
  assert.throws(() => search(dir, "release"), /stale/);
  rmSync(join(dir, "skills/discovery/SKILL.md"));
  assert.throws(() => search(dir, "release"), /ENOENT/);
});
test("full release verification includes referenced material", (t) => {
  const dir = copy(t);
  assert.deepEqual(search(dir, "", "docs", true).warnings, []);
  writeFileSync(join(dir, "library/skills/release-notes/format.md"), "changed");
  assert.match(
    search(dir, "", "docs", true).warnings[0],
    /digest mismatch.*format.md/,
  );
});
