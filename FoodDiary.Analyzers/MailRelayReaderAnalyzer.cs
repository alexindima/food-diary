using System.Collections.Concurrent;
using System.Collections.Immutable;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class MailRelayReaderAnalyzer : DiagnosticAnalyzer {
    public const string ConnectionRuleId = "FD0039";
    public const string SnapshotRuleId = "FD0040";

    private static readonly DiagnosticDescriptor ConnectionRule = new(
        ConnectionRuleId, "Avoid acquiring a connection while reading a MailRelay query",
        "Project related data in the existing query or wait until the reader has been disposed",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);
    private static readonly DiagnosticDescriptor SnapshotRule = new(
        SnapshotRuleId, "Read related results from one snapshot",
        "Use QueryPageAsync for multiple results that must agree",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [ConnectionRule, SnapshotRule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(start => {
            INamedTypeSymbol? executor = start.Compilation.GetTypeByMetadataName(
                "FoodDiary.MailRelay.Infrastructure.Services.MailRelayPostgresExecutor");
            if (executor is null) {
                return;
            }
            INamedTypeSymbol? source = start.Compilation.GetTypeByMetadataName("Npgsql.NpgsqlDataSource");
            INamedTypeSymbol? reader = start.Compilation.GetTypeByMetadataName("Npgsql.NpgsqlDataReader");
            start.RegisterSymbolStartAction(type => {
                // Resolve one level of reader helpers, even across partial declarations.
                var opens = new ConcurrentDictionary<IMethodSymbol, byte>(SymbolEqualityComparer.Default);
                var advances = new ConcurrentDictionary<IMethodSymbol, byte>(SymbolEqualityComparer.Default);
                var helpers = new ConcurrentBag<(IMethodSymbol Method, Location Location, bool Single)>();
                type.RegisterOperationAction(action => {
                    IMethodSymbol target = action.Operation is IInvocationOperation call
                        ? call.TargetMethod.OriginalDefinition
                        : ((IMethodReferenceOperation)action.Operation).Method.OriginalDefinition;
                    bool opensConnection = (SymbolEqualityComparer.Default.Equals(target.ContainingType, executor) &&
                        target.Name is "QueryAsync" or "QueryPageAsync" or "InTransactionAsync" or "ExecuteAsync" or "ScalarAsync") ||
                        (SymbolEqualityComparer.Default.Equals(target.ContainingType, source) && target.Name is "OpenConnection" or "OpenConnectionAsync");
                    bool advancesReader = SymbolEqualityComparer.Default.Equals(target.ContainingType, reader) &&
                        target.Name is "NextResult" or "NextResultAsync";
                    if (action.ContainingSymbol is IMethodSymbol method) {
                        if (opensConnection) {
                            opens.TryAdd(method.OriginalDefinition, 0);
                        }
                        if (advancesReader) {
                            advances.TryAdd(method.OriginalDefinition, 0);
                        }
                    }

                    string? query = FindReader(action.Operation, executor);
                    if (query is null) {
                        return;
                    }
                    Location location = action.Operation.Syntax.GetLocation();
                    if (opensConnection) {
                        action.ReportDiagnostic(Diagnostic.Create(ConnectionRule, location));
                    } else if (advancesReader && query is "QueryAsync") {
                        action.ReportDiagnostic(Diagnostic.Create(SnapshotRule, location));
                    } else if (SymbolEqualityComparer.Default.Equals(target.ContainingType, type.Symbol)) {
                        helpers.Add((target, location, query is "QueryAsync"));
                    }
                }, OperationKind.Invocation, OperationKind.MethodReference);

                type.RegisterSymbolEndAction(end => {
                    foreach ((IMethodSymbol method, Location location, bool single) in helpers) {
                        if (opens.ContainsKey(method)) {
                            end.ReportDiagnostic(Diagnostic.Create(ConnectionRule, location));
                        }
                        if (single && advances.ContainsKey(method)) {
                            end.ReportDiagnostic(Diagnostic.Create(SnapshotRule, location));
                        }
                    }
                });
            }, SymbolKind.NamedType);
        });
    }

    private static string? FindReader(IOperation operation, INamedTypeSymbol executor) {
        for (IOperation? outer = operation.Parent; outer is not null; outer = outer.Parent) {
            if (outer is IArgumentOperation { Parameter.Name: "readAsync", Parent: IInvocationOperation call } &&
                SymbolEqualityComparer.Default.Equals(call.TargetMethod.ContainingType, executor)) {
                return call.TargetMethod.Name;
            }
        }
        return null;
    }
}
