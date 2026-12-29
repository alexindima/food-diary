---
id: system.quality-index
kind: system
status: current
sources:
  - .llm-wiki/tools/Build-LlmWikiQualityIndex.ps1
  - .llm-wiki/tools/Find-LlmWikiQualityRisk.ps1
  - .llm-wiki/generated/quality-index.json
  - .llm-wiki/generated/csharp-symbol-index.json
---

# Quality Index

The generated quality index ranks structural hotspots from non-blank lines,
decision-point proxies, critical handler/controller/validator symbols, and
critical symbols without indexed test references. It also inventories
explicit TODO/FIXME/HACK and warning-suppression markers outside generated,
migration, dependency, and test artifacts.

`testReferenceCount` counts test source files associated with a symbol.
`coverageKind` distinguishes `direct-symbol-reference`,
`tested-consumer-reference`, and `none`. For inherited references,
`coveredThrough` identifies the production consumers. These signals help
locate tests. They cannot establish execution or behavioral coverage.

Local `verify-fast` may reuse a content-addressed receipt when source inputs,
generator implementation, symbol index, and generated output are byte-for-byte
unchanged. Strict `wiki verify` always performs the full computation.

The `hotspots`, `test-gaps`, and `debt` facade views default to
`-QualityArea Product`, excluding `.llm-wiki/` implementation records so the
application review queue is not dominated by the tooling that produced it.
Use `-QualityArea Wiki` to maintain the Wiki itself or `-QualityArea All` for a
combined view. Unqueried product views apply light top-level path diversity;
explicit queries preserve score order.
