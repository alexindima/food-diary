using FluentValidation.Results;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.DeleteMealPlan;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.MealPlans;

[ExcludeFromCodeCoverage]
public sealed class DeleteMealPlanTests {
    [Fact]
    public async Task Delete_ForwardsCurrentOwnerAndCancellationToOwnedRepositoryOperation() {
        var userId = Guid.NewGuid();
        var planId = Guid.NewGuid();
        using var cancellation = new CancellationTokenSource();
        IMealPlanWriteRepository repository = Substitute.For<IMealPlanWriteRepository>();
        repository.DeletePersonalAsync(new MealPlanId(planId), new UserId(userId), MealPlanScheduleRevision.None, cancellation.Token)
            .Returns(PersonalPlanDeleteResult.Deleted);
        var handler = new DeleteMealPlanCommandHandler(repository, Substitute.For<ICurrentUserAccessService>(), new InlineTransaction());

        Result result = await handler.Handle(new DeleteMealPlanCommand(userId, planId, MealPlanScheduleRevision.None), cancellation.Token);

        ResultAssert.Success(result);
        await repository.Received(1).DeletePersonalAsync(new MealPlanId(planId), new UserId(userId), MealPlanScheduleRevision.None, cancellation.Token);
    }

    [Fact]
    public async Task Delete_StaleConfirmationReturnsConflictWithoutRetry() {
        var userId = Guid.NewGuid();
        var planId = Guid.NewGuid();
        string expected = new('a', 64);
        IMealPlanWriteRepository repository = Substitute.For<IMealPlanWriteRepository>();
        repository.DeletePersonalAsync(new MealPlanId(planId), new UserId(userId), expected)
            .Returns(PersonalPlanDeleteResult.ScheduleConflict);
        var handler = new DeleteMealPlanCommandHandler(repository, Substitute.For<ICurrentUserAccessService>(), new InlineTransaction());

        Result result = await handler.Handle(new DeleteMealPlanCommand(userId, planId, expected), CancellationToken.None);

        Assert.Equal(MealPlanErrors.ScheduleConflict, result.Error);
        await repository.ReceivedWithAnyArgs(1).DeletePersonalAsync(default, default, string.Empty, default);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("NONE")]
    [InlineData("abc")]
    public async Task Delete_MissingOrMalformedScheduleRevisionDoesNotReachPersistence(string? revision) {
        IMealPlanWriteRepository repository = Substitute.For<IMealPlanWriteRepository>();
        var handler = new DeleteMealPlanCommandHandler(repository, Substitute.For<ICurrentUserAccessService>(), new InlineTransaction());
        var command = new DeleteMealPlanCommand(Guid.NewGuid(), Guid.NewGuid(), revision);
        ValidationResult validation = await new DeleteMealPlanCommandValidator().ValidateAsync(command);

        Result result = await handler.Handle(command, CancellationToken.None);

        Assert.Equal(MealPlanErrors.InvalidScheduleRevision.Code, Assert.Single(validation.Errors).ErrorCode);
        Assert.Equal(MealPlanErrors.InvalidScheduleRevision, result.Error);
        await repository.DidNotReceiveWithAnyArgs().DeletePersonalAsync(default, default, string.Empty, default);
    }

    [Fact]
    public async Task Delete_WhenNoOwnedPersonalPlanMatches_ReturnsNonDisclosingNotFound() {
        var handler = new DeleteMealPlanCommandHandler(Substitute.For<IMealPlanWriteRepository>(), Substitute.For<ICurrentUserAccessService>(), new InlineTransaction());
        Result result = await handler.Handle(new DeleteMealPlanCommand(Guid.NewGuid(), Guid.NewGuid(), MealPlanScheduleRevision.None), CancellationToken.None);
        ResultAssert.Failure(result);
        Assert.Equal("MealPlan.NotFound", result.Error.Code);
        Assert.Equal(ErrorKind.NotFound, result.Error.Kind);
    }

    [Fact]
    public async Task Delete_WithInvalidPlanId_DoesNotCallRepository() {
        IMealPlanWriteRepository repository = Substitute.For<IMealPlanWriteRepository>();
        var handler = new DeleteMealPlanCommandHandler(repository, Substitute.For<ICurrentUserAccessService>(), new InlineTransaction());
        Result result = await handler.Handle(new DeleteMealPlanCommand(Guid.NewGuid(), Guid.Empty, MealPlanScheduleRevision.None), CancellationToken.None);
        ResultAssert.Failure(result);
        Assert.Equal("MealPlan.InvalidId", result.Error.Code);
        await repository.DidNotReceiveWithAnyArgs().DeletePersonalAsync(default, default, string.Empty, default);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("00000000-0000-0000-0000-000000000000")]
    public async Task Delete_WithoutCurrentUser_DoesNotCallRepository(string? userIdValue) {
        IMealPlanWriteRepository repository = Substitute.For<IMealPlanWriteRepository>();
        var handler = new DeleteMealPlanCommandHandler(repository, Substitute.For<ICurrentUserAccessService>(), new InlineTransaction());
        Guid? userId = userIdValue is null ? null : Guid.Parse(userIdValue);
        Result result = await handler.Handle(new DeleteMealPlanCommand(userId, Guid.NewGuid(), MealPlanScheduleRevision.None), CancellationToken.None);
        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        await repository.DidNotReceiveWithAnyArgs().DeletePersonalAsync(default, default, string.Empty, default);
    }

    [Fact]
    public async Task Delete_WhenAccessIsDenied_DoesNotMutate() {
        var denied = new Error("Authentication.AccountDeleted", "The account was deleted.");
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        access.EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>()).Returns(denied);
        IMealPlanWriteRepository repository = Substitute.For<IMealPlanWriteRepository>();
        var handler = new DeleteMealPlanCommandHandler(repository, access, new InlineTransaction());
        Result result = await handler.Handle(new DeleteMealPlanCommand(Guid.NewGuid(), Guid.NewGuid(), MealPlanScheduleRevision.None), CancellationToken.None);
        ResultAssert.Failure(result);
        Assert.Equal(denied, result.Error);
        await repository.DidNotReceiveWithAnyArgs().DeletePersonalAsync(default, default, string.Empty, default);
    }

    [Fact]
    public async Task Delete_WhenCancelled_DoesNotReachPersistence() {
        IMealPlanWriteRepository repository = Substitute.For<IMealPlanWriteRepository>();
        var handler = new DeleteMealPlanCommandHandler(repository, Substitute.For<ICurrentUserAccessService>(), new InlineTransaction());
        using var cancellation = new CancellationTokenSource();
        await cancellation.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => handler.Handle(
            new DeleteMealPlanCommand(Guid.NewGuid(), Guid.NewGuid(), MealPlanScheduleRevision.None), cancellation.Token));
        await repository.DidNotReceiveWithAnyArgs().DeletePersonalAsync(default, default, string.Empty, default);
    }

    [Fact]
    public async Task Validator_RejectsEmptyIdentifiers() {
        ValidationResult result = await new DeleteMealPlanCommandValidator().ValidateAsync(new DeleteMealPlanCommand(Guid.Empty, Guid.Empty, MealPlanScheduleRevision.None));
        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, error => string.Equals(error.ErrorCode, "Authentication.InvalidToken", StringComparison.Ordinal));
        Assert.Contains(result.Errors, error => string.Equals(error.ErrorCode, "MealPlan.InvalidId", StringComparison.Ordinal));
    }

    [ExcludeFromCodeCoverage]
    private sealed class InlineTransaction : IMealPlanCatalogTransactionRunner {
        public Task<T> ExecuteAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default) =>
            operation(cancellationToken);
    }
}
