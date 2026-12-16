# Build-Time Analyzer Guidelines

## Scope

Rules for `FoodDiary.Analyzers/`.

## Role

- Keep this project limited to FoodDiary-specific Roslyn diagnostics evaluated during compilation.
- Use analyzers for local syntax or semantic rules that can be decided from one compilation and benefit from immediate IDE feedback.
- Keep repository topology, project-reference, cross-file contract, deployment, and filesystem-layout rules in `Tooling/tests/FoodDiary.ArchitectureTests`.
- Do not add runtime application code, business rules, application extension methods, or production dependencies here.

## Diagnostic Rules

- Assign stable sequential IDs in the `FDxxxx` range and never reuse a released ID for different behavior.
- Keep new diagnostics disabled by default and activate them for intentional scopes in the root `.editorconfig`.
- Preserve existing framework and generated-code exceptions when migrating a guardrail from architecture tests.
- Report the smallest actionable source location and write a message that tells the developer how to fix the violation.
- Enable concurrent execution and skip generated code unless a rule explicitly governs generated artifacts.
- Update `AnalyzerReleases.Unshipped.md` whenever a diagnostic is added or changed.

## Compatibility

- Target `netstandard2.0` so the compiler can load the analyzer broadly.
- Build against a `Microsoft.CodeAnalysis` version no newer than the Roslyn compiler shipped by the repository's current .NET SDK.
- Analyzer references from production projects must remain build-only (`OutputItemType="Analyzer"`, `ReferenceOutputAssembly="false"`).

## Tests

- Add focused positive and negative cases under `Tooling/tests/FoodDiary.Analyzers.Tests` for every diagnostic.
- Cover documented exceptions explicitly, including framework entrypoints, partial types, generated paths, or scoped activation where applicable.
- Verify both the analyzer test project and a real consuming project or solution build when analyzer wiring changes.

## Commands

- Build: `dotnet build FoodDiary.Analyzers/FoodDiary.Analyzers.csproj`
- Focused tests: `dotnet test Tooling/tests/FoodDiary.Analyzers.Tests/FoodDiary.Analyzers.Tests.csproj`
- Consumer verification: `dotnet build FoodDiary.slnx`

FD0015 and FD0016 apply to module Infrastructure assemblies and source paths.
The compiler consumes persistence-technical-sources.txt, whose entries must exactly
match reviewed technicalSourceSha256 values in persistence-capabilities.json.
A technical exception never grants foreign module aggregate writes. Shared audit
persistence writes require that same exact file fingerprint. This is a build-time
architecture guard, not a database authorization boundary.

FD0015/FD0016 inspect method references as well as invocations: delegates must not acquire untyped/foreign EF writes or unreviewed technical save capabilities.

FD0018 protects FoodDiary.ReadModel.Composition from EF writes/tracking, raw SQL, explicit DbContext casts and ADO command/transaction methods, including delegates. FD0016 also reviews direct ADO methods in module adapters; a raw connection must not bypass the source fingerprint guard.

FD0016 also fingerprints IModuleContextFactory, IIndependentModuleContextOptionsFactory
and IModuleChangeTrackerSource calls and method groups. Narrow interfaces that return
mutable EF capabilities do not exempt their consumers from persistence review.

FD0019 rejects discarded FoodDiary Result values and Task/ValueTask results in module
Application sources, including explicit discard assignments and ConfigureAwait.
Handle or propagate failures. Deliberate best-effort exceptions need a local
suppression with a reason; do not disable the rule for a whole module. The rule does
not prove correct handling of values assigned to locals on every control-flow path.

FD0020 requires using directives or aliases for namespace-qualified type references,
including attributes and static member access. It reports even when the import is
missing or short names conflict; use an alias to preserve the intended type.
Namespace/type aliases and nested types remain valid. Generated code is skipped;
the root .editorconfig also excludes EF migration implementations explicitly.

FD0029 checks explicit non-nullable value defaults on record bodies of MVC PATCH
actions marked with FromBody. Use nullable inputs, JsonRequired or a JsonIgnore
boolean named after the property with the Specified suffix. Regression tests must
still exercise mapping, omitted fields, explicit resets and persisted results.
