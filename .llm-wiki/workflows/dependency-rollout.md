---
id: workflow-dependency-rollout
kind: workflow
status: current
title: Review dependencies and rollout
summary: Inspect package changes and generate deployment, verification, and rollback considerations.
tags:
  - workflow
  - dependencies
  - deployment
sources:
  - .llm-wiki/tools/LlmWikiDependencyManifest.ps1
  - .llm-wiki/tools/Get-LlmWikiDependencyChanges.ps1
  - .llm-wiki/tools/Test-LlmWikiDependencyManifest.ps1
  - .llm-wiki/tools/Get-LlmWikiRolloutPlan.ps1
  - .llm-wiki/generated/configuration-index.json
  - .llm-wiki/policies/change-policies.json
---

# Review dependencies and rollout

The CLI SQLite helper links the shared ranking source and result contracts without adding a project reference or a package. Rebuild its fingerprinted local artifact after those sources change; compiled helper publication remains separate from application rollout.

Rollout analysis reuses the compiled diff and policy result when called from a
task brief or change packet, so deployment flags and obligations stay aligned.

```powershell
./.llm-wiki/wiki.ps1 dependencies -BaseRef origin/master
./.llm-wiki/wiki.ps1 dependencies -RepositoryWide
./.llm-wiki/wiki.ps1 rollout
```

Dependency review reports added, removed, and version-changed direct NuGet/npm
references and changed npm lockfile graphs. Comparisons also include central `PackageVersion` entries in
`Directory.Packages.props`, including nested central manifests. Repository-wide
reference counts include those version declarations as separate manifest entries;
the unique-package count deduplicates package names.
Manifest discovery and Git baseline
reads are anchored to the repository root, so invoking the command from
`FoodDiary.Web.Client` produces the same result as invoking it from the root.
One Git diff identifies changed paths, including staged and working-tree edits;
untracked manifests are added explicitly. Only changed manifests need historical
blob reads. Unchanged files still appear in repository-wide inventories, while
changed/deleted manifests and lockfiles retain their baseline comparison.
This includes deletions already committed after `BaseRef`: a renamed manifest
reports removed references at the old path and added references at the new path.
Added and removed lockfiles both report `lockfile-changed`; inventory counts
include only files present in the workspace.
`-RepositoryWide` switches from diff-only output to a local manifest inventory:
manifest and lockfile counts, NuGet/npm package-reference counts, unique packages,
and per-manifest versions. The inventory does not contact advisory services and
therefore cannot establish whether a version is vulnerable or licensed safely.
The rollout plan detects migrations, configuration, dependencies,
jobs, external integrations, API, and frontend impact and generates pre-deploy,
deployment, post-deploy, and rollback prompts.

These reports do not replace vulnerability/license tooling, provider changelogs,
staging validation, or an operator-approved production plan.
