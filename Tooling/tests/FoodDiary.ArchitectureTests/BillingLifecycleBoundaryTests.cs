using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class BillingLifecycleBoundaryTests {
    private const string Webhooks = "Modules/Billing/Application/Commands/ProcessBillingWebhook/";
    private const string Renewal = "Modules/Billing/Application/Commands/RenewDueSubscriptions/RenewDueSubscriptionsCommandHandler.cs";

    [Fact]
    public void Conflict_RetainsTheAgreementAndIsQuarantinedBeforeEffectsInTheOwnerTransaction() {
        MethodDeclarationSyntax resolver = Method(Webhooks + "BillingWebhookContextResolver.cs", "ResolveAsync");
        InvocationExpressionSyntax evidence = Call(resolver, "HasActivationEvidenceAsync");
        Assert.IsType<AwaitExpressionSyntax>(evidence.Parent);
        Assert.Equal(["subscription.UserId", "subscription.TypedId", "provider", "subscription.ExternalCustomerId", "plan",
            "agreementId", "subscription.LastSyncedAtUtc"], evidence.ArgumentList.Arguments.Take(7).Select(arg => arg.Expression.ToString()),
            StringComparer.Ordinal);
        MethodDeclarationSyntax process = Method(Webhooks + "BillingWebhookEventProcessor.cs", "ProcessAsync");
        InvocationExpressionSyntax quarantine = Call(process, "QuarantineActivation");
        InvocationExpressionSyntax transaction = Assert.Single(quarantine.Ancestors().OfType<InvocationExpressionSyntax>(),
            invocation => invocation.Expression is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "ExecuteSerializedAsync" });
        Assert.True(Call(transaction, "GetByIdForUpdateAsync").Span.End < quarantine.SpanStart);
        Assert.True(quarantine.Span.End < Call(transaction, "ApplyBusinessEffectsAsync").SpanStart);
        IfStatementSyntax failure = Assert.Single(quarantine.Ancestors().OfType<IfStatementSyntax>(),
            guard => guard.Condition.ToString() is "contextResult.IsFailure");
        Assert.Single(failure.Statement.DescendantNodes().OfType<ReturnStatementSyntax>());
        Assert.IsType<AwaitExpressionSyntax>(Call(failure, "UpdateAsync").Parent);
        InvocationExpressionSyntax insert = Call(failure, "AddAsync");
        Assert.IsType<AwaitExpressionSyntax>(insert.Parent);
        Assert.Same(Call(failure, "CreateQuarantined"), insert.ArgumentList.Arguments[0].Expression);
        Assert.True(failure.Span.End < Call(transaction, "MarkProcessed").SpanStart);
    }

    [Fact]
    public void AccountReservation_AwaitsTheUsersRowLockBeforeReturningThePersistedProfile() {
        MethodDeclarationSyntax handler = Method(
            "Modules/Users/Application/Commands/ReserveBillingAccount/ReserveBillingAccountCommandHandler.cs", "Handle");
        InvocationExpressionSyntax rowLock = Call(handler, "LockAccountAsync");
        InvocationExpressionSyntax profile = Call(handler, "GetBillingProfileIncludingDeletedAsync");
        Assert.IsType<AwaitExpressionSyntax>(rowLock.Parent);
        Assert.IsType<ReturnStatementSyntax>(Assert.IsType<AwaitExpressionSyntax>(profile.Parent).Parent);
        Assert.True(rowLock.Span.End < profile.SpanStart);
        Assert.Equal(rowLock.ArgumentList.ToString(), profile.ArgumentList.ToString());

        MethodDeclarationSyntax store = Method("Modules/Users/Infrastructure/Persistence/Users/UserPremiumTrialStore.cs", "LockAccountAsync");
        InvocationExpressionSyntax join = Call(store, "JoinGrantTransactionAsync");
        InvocationExpressionSyntax fetch = Call(store, "ToArrayAsync");
        Assert.IsType<AwaitExpressionSyntax>(join.Parent);
        Assert.IsType<AwaitExpressionSyntax>(fetch.Parent);
        Assert.True(join.Span.End < fetch.SpanStart);
        InterpolatedStringExpressionSyntax sql = Assert.Single(fetch.DescendantNodes().OfType<InterpolatedStringExpressionSyntax>());
        Assert.Contains("FROM \"Users\" WHERE \"Id\" = {userId.Value} FOR UPDATE", sql.ToString(), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(Renewal, "ApplyRenewalResultAsync", "renewal.Status")]
    [InlineData(Webhooks + "BillingWebhookSubscriptionWriter.cs", "UpsertAsync", "webhookEvent.Status")]
    public void RenewalSettlement_AppliesOneOwnerPolicyAfterTheSnapshotBeforePersistence(string path, string method, string status) {
        MethodDeclarationSyntax writer = Method(path, method);
        InvocationExpressionSyntax policy = Call(writer, "ApplyAccountState");
        Assert.Equal("BillingRenewalSettlement.ApplyAccountState", policy.Expression.ToString());
        Assert.Equal(status, policy.ArgumentList.Arguments[2].Expression.ToString());
        Assert.True(Call(writer, "ApplyProviderSnapshot").Span.End < policy.SpanStart);
        Assert.True(policy.Span.End < Call(writer, "UpdateAsync").SpanStart);
        MethodDeclarationSyntax guard = Method(Webhooks + "BillingWebhookContextResolver.cs", "CanApplyAgreementSnapshotAsync");
        InvocationExpressionSyntax replay = Call(guard, "AlreadyClosedForPayment");
        Assert.Equal("observation.ExternalSubscriptionId", replay.ArgumentList.Arguments[1].Expression.ToString());
        IfStatementSyntax closed = Assert.Single(replay.Ancestors().OfType<IfStatementSyntax>());
        Assert.True(Assert.Single(closed.Statement.DescendantNodes().OfType<ReturnStatementSyntax>()).Expression!.IsKind(SyntaxKind.FalseLiteralExpression));
    }

    private static MethodDeclarationSyntax Method(string path, string name) =>
        Assert.Single(CSharpSyntaxTree.ParseText(File.ReadAllText(ArchitectureTestPaths.FromRoot(path)))
            .GetCompilationUnitRoot().DescendantNodes().OfType<MethodDeclarationSyntax>(),
            method => string.Equals(method.Identifier.ValueText, name, StringComparison.Ordinal));

    private static InvocationExpressionSyntax Call(SyntaxNode root, string name) =>
        Assert.Single(root.DescendantNodes().OfType<InvocationExpressionSyntax>(), call =>
            call.Expression switch {
                MemberAccessExpressionSyntax member => string.Equals(member.Name.Identifier.ValueText, name, StringComparison.Ordinal),
                IdentifierNameSyntax identifier => string.Equals(identifier.Identifier.ValueText, name, StringComparison.Ordinal),
                _ => false,
            });
}
