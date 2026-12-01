# Renma plugin discovery example

An offline reference implementation for [Renma #389](https://github.com/KazuCocoa/renma/issues/389). One plugin exposes a discovery Skill to Codex and Claude Code. Its six governed fixture Skills live under `plugin/library/`, outside native Skill discovery. A consumer can shortlist workflows before opening instructions. All fixture metadata, owners and review dates are synthetic.

## Try the packaged release

Use Node 24. The checked-in plugin has no npm dependencies.

```sh
npm run verify
npm test
node plugin/discover.ts 'draft release notes'
node plugin/discover.ts skill.change-summary
node plugin/discover.ts skill.duplicate
```

The first search returns `skill.release-notes` (draft, release, notes), then `skill.change-summary` (release). The retired release-notes workflow contains repeated query terms but is excluded. An exact duplicate ID returns an empty list. Output includes the ID, summary, reason and package-relative path. Open the selected file, then its referenced format guide if needed. Read [the short catalog](plugin/CATALOG.md) for the equivalent file-only workflow.

## Rebuild from the two pins

The [Renma pin](https://github.com/KazuCocoa/renma/commit/42bd8b0b1eb8252cd040cb1e39458223c9908a43) is the public v0.44.1 commit. [fixtures.rev](fixtures.rev) pins the source and author overlay in this repository. Use a checkout with its Git history. From the example repository, in a POSIX shell:

```sh
renma_dir=$(mktemp -d)
git clone https://github.com/KazuCocoa/renma.git "$renma_dir"
git -C "$renma_dir" checkout --detach 42bd8b0b1eb8252cd040cb1e39458223c9908a43
(cd "$renma_dir" && npm ci && npm run build)
export RENMA_CLI="$renma_dir/dist/index.js"
npm run build
npm run verify
npm test
git diff --exit-code -- evidence plugin
```

The build archives `fixtures/` and `policy.json` from the pinned commit. To revise the example, commit those inputs first, put that commit's full SHA in `fixtures.rev`, then rebuild and review the output. Supply a CLI built from the specified commit. The build checks its reported version, and CI checks out the SHA directly. The runtime helper needs neither Git nor Renma.

## Evidence and field mapping

The four complete fixture reports are in [evidence](evidence). Only the temporary absolute report root is replaced with `<fixture-root>`. Each command ran as `renma <command> <fixture-root> --format json`. A completed report may carry status 1. The recorded statuses for skill-index, catalog, graph and readiness were 0, 0, 0 and 1.

| Consumer field | Observed source and interpretation |
| --- | --- |
| ID, name, description, ownership, lifecycle | [skill-index](evidence/skill-index.json) `skills[]`; sourcePath identifies a specific file even for repeated IDs. |
| Validity and uniqueness | `agentSkillsValid` and `effectiveIdUnique`. Both duplicate rows survive the join for inspection. |
| Routing | `routeEligible`, `publication.accepted` and `reachability.state` are separate observations. None grants consumer eligibility. |
| Tags, supersession, review | [catalog](evidence/catalog.json) `catalog.entries[]`, joined by sourcePath. Use metadata.tags, supersededBy, lastReviewedAt and the last_reviewed_at source line. The fixture's declared review date supplies no reviewer identity or approval attestation. |
| Usage and scope | Skill descriptions carry free text. The observed whenToUse and whenNotToUse arrays were empty. [Author overlay](policy.json) supplies explicit boundaries and project scope by sourcePath. |
| Dependencies | [graph](evidence/graph.json) requires edges grouped by declaring sourcePath, with resolution and target path. A dependency from release-notes to change-summary does not establish a discovery continuation. |
| Repository readiness | [readiness](evidence/readiness.json) reported 75 and needs_attention. Aggregate checks do not establish an individual Skill review. |
| Package identity | [Generated catalog](plugin/catalog.json) has format, plugin version and both source pins. Each row has packagePath and SHA-256 verified against Renma contentHash. [Release manifest](plugin/release.json) binds catalog, bootstrap, payload, helpers and references. |

## Consumer policy and ranking

The demonstration project allows the docs scope, valid and uniquely identified stable Skills, a known effective owner, no supersession, a declared review date with a source line, and resolved direct requirements. Missing scope, owner or review evidence excludes the entry. Required-edge resolution checks existence, not the target's permission to run. Approval, review expiry and transitive dependency policies would need separate consumer rules.

| Fixture | Renma observation | Search result |
| --- | --- | --- |
| release-notes | Accepted published entrypoint, reachable | Eligible |
| change-summary | Route eligible, unpublished, not reached | Eligible |
| draft-audit | Route eligible, unpublished, not reached | Excluded, missing review |
| legacy-notes | Deprecated, names release-notes as successor | Excluded |
| copy-a, copy-b | Two source paths, same effective ID | Both excluded |

Exact ID/name matches are case-insensitive direct lookups. Otherwise tokenize names, descriptions, tags and usage text into lowercase Unicode letter/number runs. Score the eligible corpus with BM25 (k1 = 1.2, b = 0.75). Match reasons list query terms. Ties use source path. Return up to three verified positive matches. Usage text participates lexically, including negative guidance. Readers must apply its meaning when selecting a result.

## Packaging and loading experiment

Install the local Codex marketplace with `codex plugin marketplace add "$PWD"` then `codex plugin add renma-discovery@renma-lab`. For Claude Code, start `claude --plugin-dir "$PWD/plugin"`. Both manifests use the native skills directory. Run from a separate empty project when measuring visibility.

Both probes used the task **Draft release notes**, an isolated configuration, a real CLI, and a loopback endpoint with scripted model replies. The endpoint requested the same selection in each harness; it sent no prompts to hosted models. The observed sequence was:

| Stage | Codex CLI 0.172.0 | Claude Code 2.1.332 |
| --- | --- | --- |
| First model input | One plugin discovery listing; zero fixture names or tested body markers | Same |
| Open discovery | Bootstrap instructions appear | Bootstrap instructions appear |
| Shortlist | Run packaged helper; output contains two eligible IDs and BM25 reasons | Read CATALOG.md; two eligible paths appear |
| Select release-notes | Selected SKILL.md body appears | Same |
| Request format | Referenced format.md text appears | Same |

Reproduce with `python3 scripts/probe-codex.py` and `python3 scripts/probe-claude.py`. Install the respective CLI on PATH, or set CLAUDE_CLI to an absolute executable path. The probes require loopback access. [Codex observations](evidence/codex-visibility.json) and [Claude observations](evidence/claude-visibility.json) record marker presence per request. Codex's separate debug prompt-input also showed one plugin listing. Claude's bare mode omitted the discovery listing in this experiment, so the recorded file-only run uses ordinary plugin loading with only Read and Skill enabled. The probes measure model-visible content; they do not trace OS reads. The helper itself reads bytes for integrity verification. Scripted selection establishes the loading sequence, not an autonomous model's selection quality.

## Integrity and limits

Run full verification before distributing or using the file-only catalog. A stale catalog or missing discovery entrypoint stops helper lookup. A missing or changed matching Skill yields a warning, exit status 1, and any other verified matches. The test suite mutates temporary copies to exercise all three cases. Full verification also checks referenced material. File-only mode cannot recompute hashes or respond to later policy changes. Release hashes assume a trusted distribution channel; replacing both the manifest and its contents is outside this check.

The fixture corpus is small and English-only. No model-token counts, savings, latency benchmarks, semantic retrieval, or runtime success rates were measured. The mock endpoints' protocol token fields carry no measurement value. Harness versions, other installed plugins, startup configuration and larger inventory sizes may change what is listed. This experiment makes no claim about all harness versions or provider-side context.
