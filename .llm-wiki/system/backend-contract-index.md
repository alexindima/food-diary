---
id: system.backend-contract-index
kind: system
status: current
sources:
  - .llm-wiki/tools/contract-reference-extractor/LlmWiki.ContractReferenceExtractor.csproj
  - .llm-wiki/tools/contract-reference-extractor/Program.cs
  - .llm-wiki/tools/Test-LlmWikiContractReferenceExtractor.ps1
  - .llm-wiki/tools/Find-LlmWikiBackendContract.ps1
  - .llm-wiki/generated/backend-contract-index.json
  - .llm-wiki/generated/csharp-symbol-index.json
  - .llm-wiki/tools/Build-LlmWikiBackendContractIndex.ps1
  - .llm-wiki/wiki.ps1
---

# Backend Contract Index

The generated index maps commands, queries, events, requests, responses and
interfaces to production and test consumers. It also includes public models
referenced across module boundaries, selected by declaration, namespace and
source usage. Check actual call sites before deciding ownership or scope.
The separate `handlerTestEdges` collection connects consuming handlers to test
examples without classifying the handlers themselves as public contracts.
The full inventory retains string and comment mentions for snapshot or
architecture review. MCP excludes detected `textOnlyTestMentions` from direct
test examples. Other references still require inspection of test assertions.

```powershell
./.llm-wiki/wiki.ps1 contracts -BackendContractView consumers -Query StartFastingCommand
./.llm-wiki/wiki.ps1 contracts -BackendContractView production -Query IUserReadRepository
./.llm-wiki/wiki.ps1 contracts -BackendContractView tests -Query StartFastingCommand
```

Duplicate short type names are marked ambiguous because static text indexing cannot fully resolve namespaces. Confirm ambiguous edges in source before making compatibility decisions.

Local `verify-fast` and ordinary `wiki verify` may reuse a content-addressed
receipt when C# sources, the symbol index, generator/helper implementation,
and generated output are unchanged. `wiki verify-strict-affected` recomputes
the selected affected checks without cache reuse.
