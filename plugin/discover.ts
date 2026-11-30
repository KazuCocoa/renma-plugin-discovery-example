import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

export const digest = (bytes: string | Buffer) =>
  "sha256:" + createHash("sha256").update(bytes).digest("hex");

export interface Entry {
  id: string;
  name: string;
  description: string;
  sourcePath: string;
  packagePath: string;
  tags: string[];
  whenToUse: string[];
  whenNotToUse: string[];
  scope: string | null;
  valid: boolean;
  unique: boolean;
  lifecycle: string;
  supersededBy: string[];
  ownership: { effectiveOwner?: string };
  review: { date: string; line: number } | null;
  digest: string;
  dependencies: { resolved: boolean; targetPath?: string }[];
}

export function eligible(e: Entry, scope: string) {
  return (
    e.valid &&
    e.unique &&
    e.lifecycle === "stable" &&
    !e.supersededBy.length &&
    e.scope === scope &&
    Boolean(e.ownership.effectiveOwner && e.review?.date && e.review.line) &&
    e.dependencies.every((d) => d.resolved)
  );
}

function checked(root: string, path: string, hash: string) {
  const target = realpathSync(resolve(root, path));
  if (!target.startsWith(realpathSync(root) + sep))
    throw Error("outside package: " + path);
  const bytes = readFileSync(target);
  if (digest(bytes) !== hash) throw Error("digest mismatch: " + path);
  return bytes;
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function search(
  root: string,
  query: string,
  scope = "docs",
  verify = false,
) {
  const release = JSON.parse(
    readFileSync(resolve(root, "release.json"), "utf8"),
  );
  checked(
    root,
    "skills/discovery/SKILL.md",
    release.files["skills/discovery/SKILL.md"],
  );
  const catalog = JSON.parse(
    checked(root, "catalog.json", release.files["catalog.json"]).toString(),
  );
  if (
    catalog.format !== 1 ||
    catalog.pluginVersion !== release.version ||
    catalog.sourceRevision !== release.sourceRevision
  )
    throw Error("stale or unsupported catalog");
  const warnings: string[] = [];
  if (verify)
    for (const [path, hash] of Object.entries(release.files)) {
      try {
        checked(root, path, hash as string);
      } catch (error) {
        warnings.push(String(error));
      }
    }
  const entries: Entry[] = catalog.entries.filter((e: Entry) =>
    eligible(e, scope),
  );
  const docs = entries.map((e) =>
    words(
      [
        e.name,
        e.description,
        ...e.tags,
        ...e.whenToUse,
        ...e.whenNotToUse,
      ].join(" "),
    ),
  );
  const terms = [...new Set(words(query))];
  const avg = docs.reduce((sum, d) => sum + d.length, 0) / docs.length || 1;
  const ranked = entries.map((e, i) => {
    const doc = docs[i];
    let score = 0;
    const matched = [];
    for (const term of terms) {
      const tf = doc.filter((t) => t === term).length;
      if (!tf) continue;
      matched.push(term);
      const df = docs.filter((d) => d.includes(term)).length;
      const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
      score +=
        (idf * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * doc.length) / avg));
    }
    const exact = [e.id, e.name].includes(query.trim().toLowerCase());
    return {
      e,
      score,
      exact,
      reason: exact ? "exact ID/name" : "BM25: " + matched.join(", "),
    };
  });
  // A known identifier is a direct lookup, including when its policy denies access.
  const direct = catalog.entries.some((e: Entry) =>
    [e.id, e.name].includes(query.trim().toLowerCase()),
  );
  ranked.sort(
    (a, b) => b.score - a.score || order(a.e.sourcePath, b.e.sourcePath),
  );
  const results = [];
  for (const { e, score, exact, reason } of ranked) {
    if (direct ? !exact : !score) continue;
    try {
      checked(root, e.packagePath, e.digest);
    } catch (error) {
      warnings.push(String(error));
      continue;
    }
    results.push({
      id: e.id,
      description: e.description,
      reason,
      path: e.packagePath,
    });
    if (results.length === 3) break;
  }
  return { results, warnings };
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  try {
    const [query = ""] = process.argv.slice(2);
    const report = search(
      import.meta.dirname,
      query,
      "docs",
      query === "--verify",
    );
    console.log(JSON.stringify(report, null, 2));
    if (report.warnings.length) process.exitCode = 1;
  } catch (error) {
    console.error(String(error));
    process.exitCode = 1;
  }
}
