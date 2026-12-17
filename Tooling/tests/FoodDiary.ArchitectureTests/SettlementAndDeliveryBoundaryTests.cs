using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class SettlementAndDeliveryBoundaryTests {
    [Fact]
    public void Checkout_RechecksUnsettledPaymentsUnderTheOwnerLockBeforeReplacement() {
        MethodDeclarationSyntax method = Method("Modules/Billing/Application/Commands/CreateCheckoutSession/CreateCheckoutSessionCommandHandler.cs", "Handle");
        InvocationExpressionSyntax provider = SingleCall(method, "CreateCheckoutSessionAsync");
        InvocationExpressionSyntax transaction = SingleCall(method, "ExecuteSerializedAsync");
        InvocationExpressionSyntax replace = SingleCall(transaction, "UpdateCheckoutContext");
        Assert.True(provider.Span.End < transaction.SpanStart);
        Assert.IsType<AwaitExpressionSyntax>(SingleCall(method, "HasUnsettledPaymentAsync", before: provider.SpanStart).Parent);
        Assert.IsType<AwaitExpressionSyntax>(SingleCall(transaction, "HasUnsettledPaymentAsync", before: replace.SpanStart).Parent);
    }

    [Fact]
    public void StripeRefresh_PrecedesTransactionAndTheLockedAgreementIsRecheckedBeforeEffects() {
        MethodDeclarationSyntax method = Method("Modules/Billing/Application/Commands/ProcessBillingWebhook/BillingWebhookEventProcessor.cs", "ProcessAsync");
        InvocationExpressionSyntax effects = SingleCall(method, "ApplyBusinessEffectsAsync");
        InvocationExpressionSyntax transaction = Assert.Single(effects.Ancestors().OfType<InvocationExpressionSyntax>(), call =>
            call.Expression is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "ExecuteSerializedAsync" });
        Assert.True(SingleCall(method, "RefreshAsync").Span.End < transaction.SpanStart);
        Assert.True(SingleCall(transaction, "TiedAgreement").Span.End < effects.SpanStart);
    }

    [Fact]
    public void Catalog_ReservesRepeatedIngredientUsesBeforeReplacingTheGraph() {
        const string path = "Modules/MealPlanning/Application/MealPlans/Commands/SaveCatalogMealPlan/SaveCatalogMealPlanCommandHandler.cs";
        MethodDeclarationSyntax handler = Method(path, "HandleCoreAsync");
        Assert.True(SingleCall(handler, "ValidatePublication").Span.End < SingleCall(handler, "UpdateCatalogWithDuration").SpanStart);
        InvocationExpressionSyntax reserve = SingleCall(Method(path, "ValidatePublication"), "TryReserve");
        Assert.Equal(2, reserve.ArgumentList.Arguments.Count);
    }

    [Fact]
    public void WebPush_RechecksPhaseDuringDispatchBeforeCountingAnAttempt() {
        MethodDeclarationSyntax method = Method("Modules/Notifications/Infrastructure/Persistence/NotificationWebPushOutboxProcessor.cs", "ProcessDueAsync");
        InvocationExpressionSyntax check = SingleCall(method, "IsCurrentAsync");
        InvocationExpressionSyntax attempt = SingleCall(method, "RecordDeliveryAttempt");
        InvocationExpressionSyntax send = SingleCall(method, "SendBatchAsync");
        Assert.IsType<AwaitExpressionSyntax>(check.Parent);
        Assert.Contains(check.Ancestors().OfType<IfStatementSyntax>(), guard =>
            guard.Statement.DescendantNodesAndSelf().OfType<ReturnStatementSyntax>().Any());
        Assert.Same(Assert.Single(check.Ancestors().OfType<LambdaExpressionSyntax>()), Assert.Single(send.Ancestors().OfType<LambdaExpressionSyntax>()));
        Assert.True(check.Span.End < attempt.SpanStart && attempt.Span.End < send.SpanStart);
    }

    private static MethodDeclarationSyntax Method(string path, string name) =>
        Assert.Single(CSharpSyntaxTree.ParseText(File.ReadAllText(ArchitectureTestPaths.FromRoot(path)))
            .GetCompilationUnitRoot().DescendantNodes().OfType<MethodDeclarationSyntax>(),
            method => string.Equals(method.Identifier.ValueText, name, StringComparison.Ordinal));

    private static InvocationExpressionSyntax SingleCall(SyntaxNode root, string name, int before = int.MaxValue) =>
        Assert.Single(root.DescendantNodes().OfType<InvocationExpressionSyntax>(), call =>
            call.Span.End <= before && string.Equals(call.Expression switch {
                MemberAccessExpressionSyntax member => member.Name.Identifier.ValueText,
                IdentifierNameSyntax identifier => identifier.Identifier.ValueText,
                _ => null,
            }, name, StringComparison.Ordinal));
}
