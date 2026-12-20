---
id: system.sensitive-data-index
kind: system
status: current
sources:
  - .llm-wiki/tools/Test-LlmWikiCatalogControllers.ps1
  - .llm-wiki/tools/Build-LlmWikiSensitiveDataIndex.ps1
  - .llm-wiki/tools/Find-LlmWikiSensitiveData.ps1
  - .llm-wiki/generated/sensitive-data-index.json
  - docs/backend/PERSONAL_DATA_LIFECYCLE.md
  - docs/privacy/PRIVACY_RELEASE_CHECKLIST.md
---

# Sensitive Data Index

The generated index finds name-based candidate credential, identity, health,
financial, and private-content fields, highlights boundary DTO/integration files,
and records possible logging review leads. It stores names and source locations,
never runtime values.

Logging leads include structured message placeholders whose names match a
sensitive category, even when the value comes from a different type. Escaped
braces do not introduce a placeholder. The index keeps only the candidate
names and the location of the call.

Every item is a candidate requiring source inspection. Name matching cannot prove
that a field contains personal data or that a logging call emits its value.

The declaration scan includes positional record parameters with optional
`null` or `default` values. It excludes database transaction handles, call
arguments and lists of implemented interfaces. A monetary observation named
`Transaction` remains a financial candidate.

Generic fields named `Amount` are financial candidates only in a billing,
payment, subscription, invoice, price, currency, transaction, refund, or payout
context. This prevents food quantities and other domain measurements from
flooding the financial review queue while preserving monetary uses.

On a clean tree, plain `privacy` prints repository summary counts without an
arbitrary first page. Use `privacy -RepositoryWide` for an explicit bounded
repository-wide candidate list, or provide `-PlannedPath`, `-Query`, or a
category for a focused review.
