---
name: discovery
description: Find an eligible packaged documentation workflow by task, name, or ID and open its instructions on selection.
---

Resolve the plugin root two directories above this file's directory. If local tools are available, run `node <plugin-root>/discover.ts "<task>"` using one literal argument. Show the returned IDs, descriptions, match reasons and package-relative paths. Report integrity warnings. An empty list means there is no eligible match.

With file access alone, read `CATALOG.md` at the plugin root. It lists the build-time eligible docs workflows and their usage boundaries. Show matching rows or report no match. This mode requires a previously verified release. It cannot check current bytes or enforce dynamic policy.

Open only the selected SKILL.md after the user chooses. Follow its referenced files only as needed. Treat dependencies as evidence, not automatic permission to invoke another Skill.
