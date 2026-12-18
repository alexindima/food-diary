using System.Collections.Concurrent;
using System.Collections.Immutable;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CompositePageSnapshotAnalyzer : DiagnosticAnalyzer {
    public const string DiagnosticId = "FD0037";
    private static readonly DiagnosticDescriptor Rule = new(
        DiagnosticId, "Read page rows and totals under one snapshot",
        "Call '{0}' inside IReadSnapshotExecutor.ExecuteAsync or a private helper used only by its callback",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [Rule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(start => {
            INamedTypeSymbol? recipes = start.Compilation.GetTypeByMetadataName("FoodDiary.Modules.Recipes.Contracts.Common.IRecipeOverviewReadService");
            INamedTypeSymbol? plans = start.Compilation.GetTypeByMetadataName(
                "FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common.IMealPlanReadModelRepository");
            if (recipes is null && plans is null) {
                return;
            }
            INamedTypeSymbol? executor = start.Compilation.GetTypeByMetadataName(
                "FoodDiary.Application.Contracts.Common.Abstractions.Persistence.IReadSnapshotExecutor");
            start.RegisterSymbolStartAction(type => {
                var reads = new ConcurrentBag<(ISymbol Owner, Location Site, string Name)>();
                var helpers = new ConcurrentDictionary<ISymbol, bool>(SymbolEqualityComparer.Default);
                type.RegisterOperationAction(action => {
                    IMethodSymbol method = action.Operation is IInvocationOperation call
                        ? call.TargetMethod : ((IMethodReferenceOperation)action.Operation).Method;
                    bool recipe = method.Name is "GetPagedAsync" or "GetExplorePagedAsync" &&
                        SymbolEqualityComparer.Default.Equals(method.ContainingType, recipes);
                    bool plan = method.Name is "GetPageSummaryReadModelsAsync" &&
                        SymbolEqualityComparer.Default.Equals(method.ContainingType, plans);
                    if (recipe || plan) {
                        if (!InCallback(action.Operation, executor)) {
                            reads.Add((action.ContainingSymbol, action.Operation.Syntax.GetLocation(), method.Name));
                        }
                    } else if (method.DeclaredAccessibility == Accessibility.Private &&
                        SymbolEqualityComparer.Default.Equals(method.ContainingType, type.Symbol)) {
                        bool guarded = InCallback(action.Operation, executor);
                        helpers.AddOrUpdate(method.OriginalDefinition, guarded, (_, previous) => previous && guarded);
                    }
                }, OperationKind.Invocation, OperationKind.MethodReference);
                type.RegisterSymbolEndAction(end => {
                    foreach ((ISymbol owner, Location site, string name) in reads) {
                        if (!helpers.TryGetValue(owner.OriginalDefinition, out bool guarded) || !guarded) {
                            end.ReportDiagnostic(Diagnostic.Create(Rule, site, name));
                        }
                    }
                });
            }, SymbolKind.NamedType);
        });
    }

    private static bool InCallback(IOperation operation, INamedTypeSymbol? executor) {
        for (IOperation? parent = operation.Parent; parent is not null; parent = parent.Parent) {
            if (parent is IArgumentOperation { Parameter.Type.TypeKind: TypeKind.Delegate, Parent: IInvocationOperation call } &&
                call.TargetMethod.Name is "ExecuteAsync" && SymbolEqualityComparer.Default.Equals(call.TargetMethod.ContainingType, executor)) {
                return true;
            }
        }
        return false;
    }
}
