import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative } from "node:path";
import { digest, eligible } from "../plugin/discover.ts";

const root = resolve(import.meta.dirname, "..");
process.chdir(root);
const plugin = join(root, "plugin");
const pin = "e863e29b4486d04a0727232486fc359eea561625";
const rev = readFileSync("fixtures.rev", "utf8").trim();
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const json = (path: string, data: unknown) =>
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const renma = process.env.RENMA_CLI;
if (!renma || !/^[a-f0-9]{40}$/.test(rev))
  throw Error("Provide RENMA_CLI and a full fixtures.rev");
if (
  execFileSync(process.execPath, [renma, "--version"], {
    encoding: "utf8",
  }).trim() !== "0.44.0"
)
  throw Error("Expected Renma 0.44.0");
const temp = mkdtempSync(join(tmpdir(), "discovery-"));
try {
  const archive = execFileSync("git", [
    "archive",
    rev,
    "fixtures",
    "policy.json",
  ]);
  execFileSync("tar", ["-x", "-C", temp], { input: archive });
  const source = join(temp, "fixtures");
  const policy = read(join(temp, "policy.json"));
  const statuses: Record<string, number> = {};
  const report = (name: string, schema: string) => {
    const run = spawnSync(
      process.execPath,
      [renma, name, source, "--format", "json"],
      { encoding: "utf8" },
    );
    if (run.status !== 0 && run.status !== 1)
      throw Error(run.stderr || String(run.error));
    statuses[name] = run.status;
    const data = JSON.parse(run.stdout);
    if (data.schemaVersion !== schema)
      throw Error("Unexpected schema: " + name);
    data.root = "<fixture-root>";
    json("evidence/" + name + ".json", data);
    return data;
  };
  const index = report("skill-index", "renma.skill-index.v1");
  const catalog = report("catalog", "renma.catalog.v1");
  const graph = report("graph", "renma.graph.v1");
  report("readiness", "renma.readiness.v2");
  json("evidence/run.json", {
    renmaRevision: pin,
    sourceRevision: rev,
    exitCodes: statuses,
  });
  const rows = catalog.catalog.entries.filter(
    (row: any) => row.kind === "skill",
  );
  const sources = new Map<string, any>(rows.map((r: any) => [r.sourcePath, r]));
  if (
    sources.size !== rows.length ||
    rows.length !== index.skills.length ||
    new Set(index.skills.map((s: any) => s.sourcePath)).size !== rows.length
  )
    throw Error("Ambiguous source paths");
  const entries = index.skills
    .map((s: any) => {
      const c = sources.get(s.sourcePath);
      if (c?.id !== s.id) throw Error("Identity mismatch: " + s.sourcePath);
      const m = c.metadata;
      const overlay = policy[s.sourcePath];
      const hash = digest(readFileSync(join(source, s.sourcePath)));
      if (hash !== c.contentHash)
        throw Error("Renma content mismatch: " + s.sourcePath);
      return {
        id: s.id,
        name: s.name,
        description: s.description,
        sourcePath: s.sourcePath,
        packagePath: "library/" + s.sourcePath,
        digest: hash,
        tags: m.tags,
        whenToUse: overlay?.whenToUse ?? m.whenToUse,
        whenNotToUse: overlay?.whenNotToUse ?? m.whenNotToUse,
        scope: overlay?.scope ?? null,
        ownership: s.ownership,
        lifecycle: s.lifecycle,
        supersededBy: m.supersededBy,
        review:
          m.lastReviewedAt && c.metadataFields.last_reviewed_at
            ? {
                date: m.lastReviewedAt,
                line: c.metadataFields.last_reviewed_at.startLine,
              }
            : null,
        unique: s.effectiveIdUnique,
        valid: s.agentSkillsValid,
        routing: {
          eligible: s.routeEligible,
          published: s.publication.accepted,
          reachability: s.reachability.state,
        },
        dependencies: graph.edges
          .filter(
            (edge: any) =>
              edge.sourcePath === s.sourcePath && edge.kind === "requires",
          )
          .map(({ targetId, targetPath, resolved }: any) => ({
            targetId,
            targetPath,
            resolved,
          })),
      };
    })
    .sort((a: any, b: any) =>
      Buffer.compare(Buffer.from(a.sourcePath), Buffer.from(b.sourcePath)),
    );
  rmSync(join(plugin, "library"), { recursive: true, force: true });
  cpSync(source, join(plugin, "library"), { recursive: true });
  json(join(plugin, "catalog.json"), {
    format: 1,
    pluginVersion: version,
    sourceRevision: rev,
    renmaRevision: pin,
    entries,
  });
  const fallback = [
    "# Documentation workflows",
    "",
    "Scope: docs. Reviewed stable workflows in this release.",
    "",
  ];
  for (const e of entries.filter((e: any) => eligible(e, "docs"))) {
    fallback.push(
      "## " + e.name,
      "",
      e.id + " — " + e.description,
      "",
      ...e.whenToUse,
      ...e.whenNotToUse,
      "",
      "Open `" + e.packagePath + "` on selection.",
      "",
    );
  }
  writeFileSync(join(plugin, "CATALOG.md"), fallback.join("\n"));
  for (const dialect of ["codex", "claude"]) {
    if (
      read(join(plugin, "." + dialect + "-plugin/plugin.json")).version !==
      version
    )
      throw Error("Plugin version mismatch");
  }
  const files: Record<string, string> = {};
  function collect(dir: string) {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      const key = relative(plugin, path);
      if (key === "release.json") continue;
      const item = lstatSync(path);
      if (item.isDirectory()) collect(path);
      else if (item.isFile()) files[key] = digest(readFileSync(path));
      else throw Error("Unexpected package member: " + key);
    }
  }
  collect(plugin);
  json(join(plugin, "release.json"), { version, sourceRevision: rev, files });
} finally {
  rmSync(temp, { recursive: true, force: true });
}
