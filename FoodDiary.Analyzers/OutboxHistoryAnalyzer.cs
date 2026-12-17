using System;
using System.Collections.Immutable;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class OutboxHistoryAnalyzer : DiagnosticAnalyzer {
    public const string DiagnosticId = "FD0033";
    private static readonly DiagnosticDescriptor Rule = new(
        DiagnosticId, "Bound outbox scheduling queries",
        "Filter eligible outbox messages or restrict the candidate set before grouping the dispatch queue",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [Rule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(start => {
            INamedTypeSymbol? message = start.Compilation.GetTypeByMetadataName("FoodDiary.Outbox.Abstractions.IOutboxMessage");
            if (message is null) {
                return;
            }
            start.RegisterOperationAction(action => {
                var call = (IInvocationOperation)action.Operation;
                if (call.TargetMethod.Name is not "GroupBy" || call.TargetMethod.ContainingType.ToDisplayString() is not "System.Linq.Queryable" ||
                    action.ContainingSymbol.ContainingType?.Name.EndsWith("OutboxProcessor", StringComparison.Ordinal) != true ||
                    call.TargetMethod.TypeArguments[0] is not INamedTypeSymbol row ||
                    !(SymbolEqualityComparer.Default.Equals(row, message) || row.AllInterfaces.Contains(message, SymbolEqualityComparer.Default))) {
                    return;
                }
                IOperation source = call.Arguments.First(argument => argument.Parameter?.Ordinal == 0).Value;
                if (IsUnfilteredSource(source)) {
                    action.ReportDiagnostic(Diagnostic.Create(Rule, call.Syntax.GetLocation()));
                }
            }, OperationKind.Invocation);
        });
    }

    // Local diagnostic only. Helpers and parameterized queries need a provider-backed plan check.
    private static bool IsUnfilteredSource(IOperation source) {
        while (true) {
            switch (source) {
                case IConversionOperation conversion:
                    source = conversion.Operand;
                    break;
                case IInvocationOperation call when call.TargetMethod.Name is "AsNoTracking" or "AsQueryable" or "AsTracking"
                    or "OrderBy" or "OrderByDescending" or "ThenBy" or "ThenByDescending" && call.Arguments.Length > 0:
                    source = call.Arguments[0].Value;
                    break;
                default:
                    return source is IFieldReferenceOperation or IPropertyReferenceOperation or IParameterReferenceOperation;
            }
        }
    }
}
