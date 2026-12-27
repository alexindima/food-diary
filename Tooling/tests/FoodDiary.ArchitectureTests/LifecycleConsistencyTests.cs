using FoodDiary.Modules.Meals.Contracts.Common;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class LifecycleConsistencyTests {
    [Fact]
    public void RecognitionAdmissionAndMealCreation_SerializeTheSamePermanentOperation() {
        MethodDeclarationSyntax admission = Method("Modules/Ai/Infrastructure/Persistence/FoodRecognitionJobStore.cs", "CreateCoreAsync");
        InvocationExpressionSyntax reservation = Call(admission, "Send");
        Assert.Equal("new IsMealRecognitionReservedQuery(job.Id)", reservation.ArgumentList.Arguments[0].Expression.ToString());
        InvocationExpressionSyntax existing = Call(admission, "SingleOrDefaultAsync");
        InvocationExpressionSyntax operationLock = Assert.Single(admission.DescendantNodes().OfType<InvocationExpressionSyntax>(),
            call => call.Expression is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "ExecuteSqlAsync" } &&
                call.ArgumentList.ToString().Contains("pg_advisory_xact_lock(hashtextextended({MealRecognitionOperationKey.Format(job.Id)}, {MealRecognitionOperationKey.Seed}))", StringComparison.Ordinal));
        Assert.True(operationLock.Span.End < existing.SpanStart && existing.Span.End < reservation.SpanStart);
        Assert.True(reservation.Span.End < Call(admission, "Add").SpanStart);
        AssertReturnsEarly(reservation);

        MethodDeclarationSyntax creation = Method(
            "Modules/Meals/Application/Commands/CreateMealFromRecognition/CreateMealFromRecognitionCommandHandler.cs", "Handle");
        InvocationExpressionSyntax transaction = Call(creation, "ExecuteSerializedAsync");
        InvocationExpressionSyntax locked = Call(transaction, "LockOperationAsync");
        Assert.IsType<AwaitExpressionSyntax>(locked.Parent);
        Assert.Equal("command.RecognitionId", locked.ArgumentList.Arguments[0].Expression.ToString());
        Assert.True(locked.Span.End < Call(transaction, "FindByRecognitionAsync").SpanStart);
        Assert.True(locked.Span.End < Call(transaction, "Send").SpanStart);
        MethodDeclarationSyntax implementation = Method(
            "Modules/Meals/Infrastructure/Persistence/Meals/EfMealRecognitionTransactionRunner.cs", "LockOperationAsync");
        Assert.Contains("pg_advisory_xact_lock(hashtextextended(@recognition, @seed))", implementation.ToString(), StringComparison.Ordinal);
        Assert.Contains("NpgsqlDbType.Text, MealRecognitionOperationKey.Format(recognitionId)", implementation.ToString(), StringComparison.Ordinal);
        Assert.Contains("NpgsqlDbType.Bigint, MealRecognitionOperationKey.Seed", implementation.ToString(), StringComparison.Ordinal);
        Assert.Equal(732L, MealRecognitionOperationKey.Seed);
        var id = Guid.NewGuid();
        Assert.Equal(id.ToString("D"), MealRecognitionOperationKey.Format(id));
    }

    [Fact]
    public void ClientTaskReminder_LocksBothTheTaskAndItsCurrentRelationshipBeforeMarking() {
        MethodDeclarationSyntax selection = Method(
            "Modules/Dietologist/Infrastructure/Persistence/Recommendations/ClientTaskRepository.cs", "GetDueForReminderAsync");
        string query = Call(selection, "FromSql").ArgumentList.ToString();
        Assert.Contains("invitation.\"ClientUserId\" = task.\"ClientUserId\"", query, StringComparison.Ordinal);
        Assert.Contains("invitation.\"DietologistUserId\" = task.\"DietologistUserId\"", query, StringComparison.Ordinal);
        Assert.Contains("invitation.\"Status\" = {nameof(DietologistInvitationStatus.Accepted)}", query, StringComparison.Ordinal);
        Assert.Contains("invitation.\"AcceptedAtUtc\" <= task.\"CreatedOnUtc\"", query, StringComparison.Ordinal);
        Assert.Contains("FOR UPDATE OF task FOR SHARE OF invitation", query, StringComparison.Ordinal);
    }

    [Fact]
    public void WeeklyGoalPush_ChecksTheScheduledOccurrenceBeforeEachDeliveryAttempt() {
        MethodDeclarationSyntax enqueue = Method(
            "Modules/WeeklyGoals/Application/Commands/SendWeeklyGoalReminders/SendWeeklyGoalRemindersCommandHandler.cs", "Handle");
        InvocationExpressionSyntax reference = Call(Call(enqueue, "WeeklyGoalReminder"), "Reference");
        Assert.Equal("(goal, date)", reference.ArgumentList.ToString());

        MethodDeclarationSyntax dispatch = Method(
            "Modules/Notifications/Infrastructure/Persistence/NotificationWebPushOutboxProcessor.cs", "ProcessDueAsync");
        InvocationExpressionSyntax eligibility = Assert.Single(dispatch.DescendantNodes().OfType<InvocationExpressionSyntax>(),
            call => call.Expression.ToString() is "weeklyGoalEligibility.CanDeliverAsync");
        InvocationExpressionSyntax attempt = Call(dispatch, "RecordDeliveryAttempt");
        InvocationExpressionSyntax send = Call(dispatch, "SendBatchAsync");
        AssertReturnsEarly(eligibility);
        Assert.Same(Assert.Single(eligibility.Ancestors().OfType<LambdaExpressionSyntax>()), Assert.Single(send.Ancestors().OfType<LambdaExpressionSyntax>()));
        Assert.True(eligibility.Span.End < attempt.SpanStart && attempt.Span.End < send.SpanStart);
    }

    private static void AssertReturnsEarly(InvocationExpressionSyntax check) {
        Assert.IsType<AwaitExpressionSyntax>(check.Parent);
        Assert.Contains(check.Ancestors().OfType<IfStatementSyntax>(), guard =>
            guard.Condition.Span.Contains(check.Span) && guard.Statement.DescendantNodesAndSelf().OfType<ReturnStatementSyntax>().Any());
    }

    private static MethodDeclarationSyntax Method(string path, string name) =>
        Assert.Single(CSharpSyntaxTree.ParseText(File.ReadAllText(ArchitectureTestPaths.FromRoot(path)))
            .GetCompilationUnitRoot().DescendantNodes().OfType<MethodDeclarationSyntax>(),
            method => string.Equals(method.Identifier.ValueText, name, StringComparison.Ordinal));

    private static InvocationExpressionSyntax Call(SyntaxNode root, string name) =>
        Assert.Single(root.DescendantNodes().OfType<InvocationExpressionSyntax>(), call =>
            call.Expression is MemberAccessExpressionSyntax member && string.Equals(member.Name.Identifier.ValueText, name, StringComparison.Ordinal));
}
