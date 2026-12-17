---
id: workflow.change-policy
kind: workflow
status: current
sources:
  - .llm-wiki/tools/Test-LlmWikiModulePersistencePolicy.ps1
  - .llm-wiki/generated/sensitive-data-index.json
  - .llm-wiki/policies/change-policies.json
  - .llm-wiki/tools/Test-LlmWikiChangePolicy.ps1
  - AGENTS.md
---

# Change Policy

The change-policy engine converts changed paths into deterministic checks,
review obligations, and structural invariants.
Each rule matches paths in input order. An indexed privacy match can include
a path directly. Explicit exclusions still apply to every match.

```powershell
./.llm-wiki/tools/Test-LlmWikiChangePolicy.ps1

./.llm-wiki/tools/Test-LlmWikiChangePolicy.ps1 `
  -BaseRef origin/master `
  -HeadRef HEAD `
  -FailOnViolation
```

Current policy families cover backend boundaries, HTTP contracts, paired
English/Russian localization, EF migration pairs, frontend verification,
security-sensitive areas, and LLM-Wiki freshness.
Shared ranking-policy and .NET context-reader changes additionally require the
filtered `SqliteWikiContextSearchTests` suite, including rejection and boundary
cases. This requirement does not apply to ordinary frontend styling changes.
Domain invariant review covers `Modules/<Module>/Domain`, shared domain
primitives, and the remaining legacy domain projects. Edits to entity sources
under a module's `Domain/Entities` also require quality-risk review.
Data-access review covers module infrastructure, persistence configurations
under `Modules/<Module>/PersistenceModel/Persistence`, and the independent
mail-service infrastructure under `Services/MailInbox` and `Services/MailRelay`. Legacy mail
paths still match during extraction diffs. Migration and test paths remain
excluded from this rule. The focused policy group exercises current real paths
and positive and negative path cases in its persistence regression.

For changed C# files, the policy also matches exact paths in the reviewed
sensitive-data inventory. In-process fields receive a structure review.
Boundary, logging and external transfer leads receive a lifecycle review.
Existing privacy or security obligations for the same path take precedence.
Refresh the index and task packet before recording a newly required review.

Angular TypeScript/templates require public component-contract review. Pure
CSS/SCSS changes retain rendered visual and accessibility review without
claiming that selectors, inputs, outputs, translations, or API shape changed.

Structural violations fail immediately. Checks and human/agent review
obligations can additionally be validated against an evidence bundle with
`-EvidencePath` and `-RequireEvidence`.

Policies should encode stable repository requirements, not temporary task
preferences. New rules need positive and negative eval cases.
