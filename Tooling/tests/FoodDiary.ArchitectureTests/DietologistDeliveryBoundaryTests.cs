using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.Commands.CancelClientTask;
using FoodDiary.Modules.Dietologist.Application.Commands.ChangeClientTaskStatus;
using FoodDiary.Modules.Dietologist.Application.Commands.CreateClientTask;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class DietologistDeliveryBoundaryTests {
    private const string Application = "Modules/Dietologist/Application";
    private const string Persistence = "Modules/Dietologist/Infrastructure/Persistence";

    [Fact]
    public void TaskMutationsOwnATransactionBeforeLockingTheRelationship() {
        Assert.True(typeof(IAtomicCommand).IsAssignableFrom(typeof(CreateClientTaskCommand)));
        Assert.True(typeof(IAtomicCommand).IsAssignableFrom(typeof(CancelClientTaskCommand)));
        Assert.True(typeof(IAtomicCommand).IsAssignableFrom(typeof(ChangeClientTaskStatusCommand)));
    }

    [Theory]
    [InlineData("CreateClientTask", "ClientTask.Create")]
    [InlineData("CancelClientTask", "task.Cancel")]
    [InlineData("ChangeClientTaskStatus", "task.Complete")]
    [InlineData("ChangeClientTaskStatus", "task.Reopen")]
    public void MutationsRequireTheOriginalLockedRelationship(string feature, string mutation) {
        MethodDeclarationSyntax policy = Method($"{Application}/Common/DietologistAccessPolicy.cs", "LockTaskRelationshipAsync");
        InvocationExpressionSyntax locked = Call(policy, "invitations.GetOpenForUpdateAsync");
        Assert.IsType<AwaitExpressionSyntax>(locked.Parent);
        IfStatementSyntax guard = Assert.Single(policy.DescendantNodes().OfType<IfStatementSyntax>(),
            statement => statement.Condition.ToString().Contains("existingTask.InvitationId != active.Id", StringComparison.Ordinal));
        Assert.True(locked.Span.End < guard.SpanStart);
        Assert.Contains("DietologistErrors.AccessDenied", guard.Statement.ToString(), StringComparison.Ordinal);

        MethodDeclarationSyntax handler = Method($"{Application}/Commands/{feature}/{feature}CommandHandler.cs", "Handle");
        InvocationExpressionSyntax check = Call(handler, "DietologistAccessPolicy.LockTaskRelationshipAsync");
        Assert.IsType<AwaitExpressionSyntax>(check.Parent);
        InvocationExpressionSyntax write = Call(handler, mutation);
        Assert.Contains(handler.DescendantNodes().OfType<IfStatementSyntax>(), statement =>
            statement.Condition.ToString() is "accessResult.IsFailure" && statement.SpanStart > check.Span.End &&
            statement.Span.End < write.SpanStart && statement.Statement.DescendantNodesAndSelf().OfType<ReturnStatementSyntax>().Any());
        if (feature is "CreateClientTask") {
            ArgumentSyntax invitation = Assert.Single(write.ArgumentList.Arguments,
                argument => argument.NameColon?.Name.Identifier.ValueText is "invitationId");
            Assert.Equal("accessResult.Value.Id", invitation.Expression.ToString());
        } else if (feature is "CancelClientTask") {
            Assert.Equal("observed", check.ArgumentList.Arguments[3].Expression.ToString());
            AssertCancellationReload(handler, check, write);
        } else {
            Assert.Equal("task", check.ArgumentList.Arguments[3].Expression.ToString());
        }
    }

    private static void AssertCancellationReload(
        MethodDeclarationSyntax handler, InvocationExpressionSyntax check, InvocationExpressionSyntax write) {
        InvocationExpressionSyntax Read(string name, string tracking) {
            VariableDeclaratorSyntax local = Assert.Single(handler.DescendantNodes().OfType<VariableDeclaratorSyntax>(),
                variable => string.Equals(variable.Identifier.ValueText, name, StringComparison.Ordinal));
            InvocationExpressionSyntax read = Call(local, "taskRepository.GetByIdAsync");
            Assert.IsType<AwaitExpressionSyntax>(read.Parent);
            Assert.Equal("taskIdResult.Value", read.ArgumentList.Arguments[0].Expression.ToString());
            Assert.Equal(tracking, read.ArgumentList.Arguments[1].Expression.ToString());
            return read;
        }

        // The detached observation identifies the lock. Only the revalidated, post-lock task may be cancelled.
        Assert.True(Read("observed", "false").Span.End < check.SpanStart);
        InvocationExpressionSyntax reload = Read("task", "true");
        Assert.True(check.Span.End < reload.SpanStart);
        Assert.Contains(handler.DescendantNodes().OfType<IfStatementSyntax>(), statement =>
            statement.SpanStart > reload.Span.End && statement.Span.End < write.SpanStart &&
            statement.Condition.ToString().Contains("task.InvitationId != accessResult.Value.Id", StringComparison.Ordinal) &&
            statement.Statement.DescendantNodesAndSelf().OfType<ReturnStatementSyntax>().Any());
    }

    [Fact]
    public void PushChecksTheOriginalTaskOccurrenceBeforeChargingAnAttempt() {
        MethodDeclarationSyntax selection = Method($"{Persistence}/Recommendations/ClientTaskRepository.cs", "GetDueForReminderAsync");
        Assert.Contains("invitation.\"Id\" = task.\"InvitationId\"", selection.ToString(), StringComparison.Ordinal);
        MethodDeclarationSyntax enqueue = Method($"{Application}/Commands/SendClientTaskReminders/SendClientTaskRemindersCommandHandler.cs", "Handle");
        Assert.Equal("(task)", Call(enqueue, "DietologistDeliveryEligibility.CreateReminderReference").ArgumentList.ToString());
        MethodDeclarationSyntax current = Method($"{Persistence}/DietologistDeliveryReader.cs", "IsCurrentTaskAsync");
        foreach (string predicate in new[] {
            "task.Id == id", "task.InvitationId == invitationId", "task.ClientUserId == clientId",
            "task.DueAtUtc == dueAtUtc", "task.StatusChangedAtUtc == statusChangedAtUtc", "task.Status == ClientTaskStatus.Open",
            "invitation.Id == invitationId", "invitation.Status == DietologistInvitationStatus.Accepted",
        }) {
            Assert.Contains(predicate, current.ToString(), StringComparison.Ordinal);
        }

        MethodDeclarationSyntax process = Method(
            "Modules/Notifications/Infrastructure/Persistence/NotificationWebPushOutboxProcessor.cs", "ProcessDueAsync");
        InvocationExpressionSyntax attempt = Call(process, "message.RecordDeliveryAttempt");
        InvocationExpressionSyntax send = Call(process, "webPushNotificationSender.SendBatchAsync");
        InvocationExpressionSyntax check = Call(process, "clientTaskEligibility.CanDeliverAsync");
        AssertGuardBefore(check, attempt);
        Assert.True(attempt.Span.End < send.SpanStart);
        Assert.Same(Assert.Single(check.Ancestors().OfType<LambdaExpressionSyntax>()),
            Assert.Single(send.Ancestors().OfType<LambdaExpressionSyntax>()));
    }

    [Fact]
    public void InvitationEmailBindsTheRecipientAndChecksPendingStateAtTransportHandoff() {
        MethodDeclarationSyntax dispatch = Method($"{Application}/Services/DietologistEmailSender.cs", "DispatchAsync");
        Assert.Contains("CorrelationId: invitationId.ToString(\"N\")", dispatch.ToString(), StringComparison.Ordinal);
        MethodDeclarationSyntax delivery = Method("Shared/FoodDiary.Email.Infrastructure/Persistence/EmailOutboxProcessor.cs", "DeliverAsync");
        InvocationExpressionSyntax check = Call(delivery, "invitationEligibility.CanDeliverAsync");
        Assert.Equal("message.ToAddresses[0]", check.ArgumentList.Arguments[1].Expression.ToString());
        AssertGuardBefore(check, Call(delivery, "emailTransport.SendAsync"));
        MethodDeclarationSyntax policy = Method($"{Persistence}/DietologistDeliveryReader.cs", "IsPendingInvitationAsync");
        foreach (string predicate in new[] {
            "invitation.Id == id", "invitation.Status == DietologistInvitationStatus.Pending",
            "invitation.DietologistEmail == recipient", "invitation.ExpiresAtUtc > nowUtc",
        }) {
            Assert.Contains(predicate, policy.ToString(), StringComparison.Ordinal);
        }
    }

    private static void AssertGuardBefore(InvocationExpressionSyntax check, InvocationExpressionSyntax operation) {
        Assert.IsType<AwaitExpressionSyntax>(check.Parent);
        Assert.Contains(check.Ancestors().OfType<IfStatementSyntax>(), statement =>
            statement.Condition.Span.Contains(check.Span) && statement.Span.End < operation.SpanStart &&
            statement.Statement.DescendantNodesAndSelf().OfType<ReturnStatementSyntax>().Any());
    }

    private static MethodDeclarationSyntax Method(string path, string name) =>
        Assert.Single(CSharpSyntaxTree.ParseText(File.ReadAllText(ArchitectureTestPaths.FromRoot(path)))
            .GetCompilationUnitRoot().DescendantNodes().OfType<MethodDeclarationSyntax>(),
            method => string.Equals(method.Identifier.ValueText, name, StringComparison.Ordinal));

    private static InvocationExpressionSyntax Call(SyntaxNode root, string expression) =>
        Assert.Single(root.DescendantNodes().OfType<InvocationExpressionSyntax>(), call =>
            string.Equals(call.Expression.ToString(), expression, StringComparison.Ordinal));
}
