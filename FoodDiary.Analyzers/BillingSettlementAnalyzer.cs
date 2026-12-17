using System.Collections.Immutable;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class BillingSettlementAnalyzer : DiagnosticAnalyzer {
    public const string CheckoutRuleId = "FD0034";
    public const string ProviderRuleId = "FD0035";
    private const string Ports = "FoodDiary.Modules.Billing.Application.Abstractions.Common.";
    private static readonly DiagnosticDescriptor CheckoutRule = new(
        CheckoutRuleId, "Preserve unresolved payments across checkout attempts",
        "Replace the billing checkout only in CreateCheckoutSessionCommandHandler after checking unsettled payments",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);
    private static readonly DiagnosticDescriptor ProviderRule = new(
        ProviderRuleId, "Keep billing provider requests outside transaction callbacks",
        "Move the provider call outside the billing transaction and recheck the agreement version when applying the result",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [CheckoutRule, ProviderRule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(start => {
            INamedTypeSymbol? subscription = start.Compilation.GetTypeByMetadataName("FoodDiary.Modules.Billing.Domain.Entities.BillingSubscription");
            INamedTypeSymbol? runner = start.Compilation.GetTypeByMetadataName(Ports + "IBillingTransactionRunner");
            if (subscription is null && runner is null) {
                return;
            }
            INamedTypeSymbol? owner = start.Compilation.GetTypeByMetadataName(
                "FoodDiary.Modules.Billing.Application.Commands.CreateCheckoutSession.CreateCheckoutSessionCommandHandler");
            INamedTypeSymbol? gateway = start.Compilation.GetTypeByMetadataName(Ports + "IBillingProviderGateway");
            INamedTypeSymbol? recurring = start.Compilation.GetTypeByMetadataName(Ports + "IBillingRecurringProviderGateway");
            INamedTypeSymbol? stripe = start.Compilation.GetTypeByMetadataName(Ports + "IStripeSubscriptionReader");
            start.RegisterOperationAction(action => {
                IMethodSymbol method = action.Operation is IInvocationOperation call
                    ? call.TargetMethod : ((IMethodReferenceOperation)action.Operation).Method;
                if (method.Name is "UpdateCheckoutContext" &&
                    SymbolEqualityComparer.Default.Equals(method.ContainingType, subscription) &&
                    (owner is null || !SymbolEqualityComparer.Default.Equals(action.ContainingSymbol.ContainingType, owner))) {
                    action.ReportDiagnostic(Diagnostic.Create(CheckoutRule, action.Operation.Syntax.GetLocation()));
                }
                if (runner is not null &&
                    (SymbolEqualityComparer.Default.Equals(method.ContainingType, gateway) ||
                     SymbolEqualityComparer.Default.Equals(method.ContainingType, recurring) ||
                     SymbolEqualityComparer.Default.Equals(method.ContainingType, stripe)) &&
                    InsideTransaction(action.Operation, runner)) {
                    action.ReportDiagnostic(Diagnostic.Create(ProviderRule, action.Operation.Syntax.GetLocation()));
                }
            }, OperationKind.Invocation, OperationKind.MethodReference);
        });
    }

    private static bool InsideTransaction(IOperation operation, INamedTypeSymbol runner) {
        for (IOperation? outer = operation.Parent; outer is not null; outer = outer.Parent) {
            if (outer is IArgumentOperation { Parameter.Type.TypeKind: TypeKind.Delegate, Parent: IInvocationOperation call } &&
                SymbolEqualityComparer.Default.Equals(call.TargetMethod.ContainingType, runner)) {
                return true;
            }
        }
        return false;
    }
}
