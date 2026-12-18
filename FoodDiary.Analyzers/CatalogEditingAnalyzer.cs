using System.Collections.Immutable;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CatalogEditingAnalyzer : DiagnosticAnalyzer {
    public const string CoverRuleId = "FD0042";
    public const string RevisionRuleId = "FD0043";
    private const string Recipes = "FoodDiary.Modules.Recipes.Application.";

    private static readonly DiagnosticDescriptor CoverRule = new(
        CoverRuleId, "Decide cover and gallery replacement together",
        "Pass the independent external cover to ReplaceImages, or explicitly pass null to discard it",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);
    private static readonly DiagnosticDescriptor RevisionRule = new(
        RevisionRuleId, "Keep draft revisions with the proposal that was displayed",
        "Use RecipePublicationDraft.WithPublication to return a revision only with a complete preview",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [CoverRule, RevisionRule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(start => {
            INamedTypeSymbol? product = start.Compilation.GetTypeByMetadataName("FoodDiary.Modules.Products.Domain.Entities.Product");
            INamedTypeSymbol? publication = start.Compilation.GetTypeByMetadataName(Recipes + "Services.RecipePublicationDraft");
            if (product is null && publication is null) {
                return;
            }
            INamedTypeSymbol? validator = start.Compilation.GetTypeByMetadataName(
                Recipes + "Commands.UpdateRecipe.UpdateRecipeValuePreparer");
            start.RegisterOperationAction(action => {
                IMethodSymbol method = action.Operation is IInvocationOperation invocation
                    ? invocation.TargetMethod
                    : ((IMethodReferenceOperation)action.Operation).Method;
                if (method.Name is "ReplaceImages" && SymbolEqualityComparer.Default.Equals(method.ContainingType, product) &&
                    action.Operation is IInvocationOperation call && !HasCoverDecision(call)) {
                    action.ReportDiagnostic(Diagnostic.Create(CoverRule, call.Syntax.GetLocation()));
                }
                if (method.Name is "EditRevision" && SymbolEqualityComparer.Default.Equals(method.ContainingType, publication) &&
                    !SymbolEqualityComparer.Default.Equals(action.ContainingSymbol.ContainingType, publication) &&
                    !SymbolEqualityComparer.Default.Equals(action.ContainingSymbol.ContainingType, validator)) {
                    action.ReportDiagnostic(Diagnostic.Create(RevisionRule, action.Operation.Syntax.GetLocation()));
                }
            }, OperationKind.Invocation, OperationKind.MethodReference);
        });
    }

    private static bool HasCoverDecision(IInvocationOperation call) {
        foreach (IArgumentOperation argument in call.Arguments) {
            if (argument.Parameter?.Name is "externalCoverUrl" && argument.ArgumentKind is ArgumentKind.Explicit) {
                return true;
            }
        }
        return false;
    }
}
