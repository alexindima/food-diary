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
    public void AcceptedActivation_ReservesTheCheckoutUnderTheSameOwnerLock() {
        const string commands = "Modules/Billing/Application/Commands/";
        MethodDeclarationSyntax admission = Method(commands + "ProcessBillingWebhook/ProcessBillingWebhookCommandHandler.cs", "Handle");
        InvocationExpressionSyntax transaction = SingleCall(admission, "ExecuteSerializedAsync");
        InvocationExpressionSyntax key = SingleCall(admission, "GetSerializationKeyAsync", before: transaction.SpanStart);
        VariableDeclaratorSyntax owner = Assert.Single(key.Ancestors().OfType<VariableDeclaratorSyntax>());
        Assert.Equal(owner.Identifier.ValueText, transaction.ArgumentList.Arguments[0].Expression.ToString());
        Assert.Single(SingleCall(transaction, "AddAsync").Ancestors().OfType<LambdaExpressionSyntax>());

        MethodDeclarationSyntax guard = Method(commands + "CreateCheckoutSession/CreateCheckoutSessionCommandHandler.cs", "HasUnsettledPaymentAsync");
        InvocationExpressionSyntax check = SingleCall(guard, "HasPendingActivationAsync");
        Assert.IsType<ReturnStatementSyntax>(Assert.IsType<AwaitExpressionSyntax>(check.Parent).Parent);
        Assert.Equal("subscription.Provider", check.ArgumentList.Arguments[0].Expression.ToString());
        Assert.Equal("subscription.ExternalCustomerId", check.ArgumentList.Arguments[1].Expression.ToString());
    }

    [Fact]
    public void Renewal_RequiresAccessBeforeReservationButPreservesStatusChecks() {
        const string path = "Modules/Billing/Application/Commands/RenewDueSubscriptions/RenewDueSubscriptionsCommandHandler.cs";
        MethodDeclarationSyntax run = Method(path, "ProcessSubscriptionRenewalAsync");
        InvocationExpressionSyntax transaction = SingleCall(run, "ExecuteSerializedAsync");
        InvocationExpressionSyntax prepare = SingleCall(transaction, "PrepareRenewalAsync");
        InvocationExpressionSyntax owner = SingleCall(transaction, "Send", before: prepare.SpanStart);
        Assert.Contains("ReserveBillingAccountCommand", owner.ToString(), StringComparison.Ordinal);
        Assert.Equal("canDispatch", prepare.ArgumentList.Arguments[1].Expression.ToString());
        Assert.True(transaction.Span.End < SingleCall(run, "CreateRecurringPaymentAsync").SpanStart);
        Assert.True(transaction.Span.End < SingleCall(run, "GetRecurringPaymentAsync").SpanStart);

        MethodDeclarationSyntax reserve = Method(path, "PrepareRenewalAsync");
        IfStatementSyntax gate = Assert.Single(reserve.DescendantNodes().OfType<IfStatementSyntax>(),
            node => node.Condition.DescendantNodesAndSelf().OfType<PrefixUnaryExpressionSyntax>()
                .Any(expression => expression.IsKind(SyntaxKind.LogicalNotExpression) &&
                    expression.Operand is IdentifierNameSyntax { Identifier.ValueText: "canDispatch" }));
        Assert.Single(gate.Statement.DescendantNodesAndSelf().OfType<ReturnStatementSyntax>());
        Assert.True(SingleCall(reserve, "GetByExternalPaymentIdAsync").Span.End < gate.SpanStart);
        Assert.True(gate.Span.End < SingleCall(reserve, "BeginRenewalAttempt").SpanStart);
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
        const string generate = "Modules/MealPlanning/Application/MealPlans/Commands/GenerateShoppingList/GenerateShoppingListCommandHandler.cs";
        foreach (MethodDeclarationSyntax consumer in new[] { Method(path, "ValidatePublication"), Method(generate, "HandleCoreAsync") }) {
            ObjectCreationExpressionSyntax aggregation = Assert.Single(consumer.DescendantNodes().OfType<ObjectCreationExpressionSyntax>(),
                creation => string.Equals(creation.Type.ToString(), "ShoppingListIngredientAggregation", StringComparison.Ordinal));
            Assert.Empty(aggregation.Ancestors().OfType<ForEachStatementSyntax>());
            InvocationExpressionSyntax add = Assert.Single(consumer.DescendantNodes().OfType<InvocationExpressionSyntax>(),
                call => string.Equals(call.Expression.ToString(), "ingredients.Add", StringComparison.Ordinal));
            Assert.True(aggregation.Span.End < add.SpanStart);
            Assert.Equal("meal.Servings", add.ArgumentList.Arguments[1].Expression.ToString());
            Assert.Contains(add.Ancestors().OfType<ForEachStatementSyntax>(), loop => string.Equals(loop.Identifier.ValueText, "meal", StringComparison.Ordinal));
        }

        MethodDeclarationSyntax aggregate = Method(
            "Modules/MealPlanning/Application/ShoppingLists/Common/ShoppingListIngredientAggregation.cs", "Add");
        InvocationExpressionSyntax reserve = SingleCall(aggregate, "TryReserve");
        Assert.Equal("recipe.Ingredients.Count", Assert.Single(reserve.ArgumentList.Arguments).Expression.ToString());
        Assert.True(reserve.Span.End < aggregate.DescendantNodes().OfType<ForEachStatementSyntax>().First().SpanStart);
        Assert.Contains(reserve.Ancestors().OfType<IfStatementSyntax>(), guard =>
            guard.Statement.DescendantNodesAndSelf().OfType<ReturnStatementSyntax>().Any());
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
