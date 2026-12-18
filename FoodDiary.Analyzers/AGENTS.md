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

FD0030 checks Queryable.Skip in module Infrastructure and composed SQL reads.
Finish the ordering with the row's Id. A distinct scalar set may order by that
scalar. Keep helpers in the same file so the analyzer can inspect every return.
Test tied keys across page boundaries against PostgreSQL.
An anonymous Id must forward an identity. A renamed date does not establish a tie-breaker.

FD0031 rejects write-capable constructor parameters on IQueryHandler implementations,
including inherited markers, arrays and generic wrappers. Mark mutating interfaces
with IWriteCapability and provide a separate read port. The architecture suite also
checks usage within query bodies.

FD0032 requires a public readable string ExpectedRevision on Update, Save, Edit and
Replace commands carrying non-scalar child sequences. Check the observed revision
in the handler before mutating an existing aggregate. Creation may omit the value.

FD0033 flags a direct Queryable.GroupBy over unfiltered IOutboxMessage sources in
outbox processors. Verify actual SQL frequency and recipient fairness on PostgreSQL.
The diagnostic cannot prove query cost or reason about arbitrary helper methods.

FD0034 confines BillingSubscription.UpdateCheckoutContext calls and method groups to the checkout command owner.
FD0035 checks direct provider calls and method groups inside IBillingTransactionRunner delegate arguments.
FD0036 confines BeginRenewalAttempt and the recurring gateway's CreateRecurringPaymentAsync to the renewal command.
They do not follow arbitrary helper calls. Keep owner lock ordering, settlement and retry tests in the runtime projects.

FD0037 checks composite recipe and meal plan page ports. Call them inside an IReadSnapshotExecutor.ExecuteAsync
callback or a private method referenced exclusively from such callbacks. The rule follows one helper level.
Verify the query budget, related reads and concurrent changes with PostgreSQL integration tests.

FD0038 confines construction of ReserveBillingAccountCommand to the serialized renewal callback.
Verify the actual user lock and its release before gateway calls with two PostgreSQL sessions.

FD0039 rejects another MailRelay executor connection or NpgsqlDataSource open inside a reader callback.
FD0040 requires QueryPageAsync for multiple results read via NextResult or NextResultAsync in QueryAsync.
Both rules recognize direct calls and one level of same-type helper, including partial declarations.
Keep pool exhaustion and concurrent page tests because these checks cannot prove SQL behavior.

FD0041 checks Dietologist task and invitation references and the delivery processors' owner checks.
Verify relationship changes, retries and expiry with real persistence and a recording transport.

FD0042 requires Product.ReplaceImages callers in the application layer to decide the external cover
explicitly. FD0043 confines RecipePublicationDraft.EditRevision to publication mapping and update
validation. Metadata-only lists must use the publication summary projection. Verify old and missing
tokens against a proposal with changed children in the API integration suite.
