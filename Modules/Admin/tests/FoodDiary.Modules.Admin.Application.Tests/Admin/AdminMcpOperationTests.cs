using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Commands.ConfirmAdminMcpOperation;
using FoodDiary.Modules.Admin.Application.Commands.PrepareAdminMcpOperation;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpOperation;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Commands.SetUserManualPremiumGrant;
using FoodDiary.Modules.Users.Contracts.Commands.UpdateUserByAdministrator;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserAdministrationState;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

public sealed class AdminMcpOperationTests {
    private static readonly DateTimeOffset Now = new(2026, 11, 29, 12, 0, 0, TimeSpan.Zero);
    private readonly UserId _actor = UserId.New();
    private readonly UserId _target = UserId.New();
    private readonly ISender _users = Substitute.For<ISender>();
    private readonly IAdminMcpOperationRepository _operations = Substitute.For<IAdminMcpOperationRepository>();
    private readonly IPostCommitActionQueue _postCommit = Substitute.For<IPostCommitActionQueue>();

    [Fact]
    public async Task Prepare_RejectsReducingManualPremium() {
        _users.Send(new GetUserAdministrationStateQuery(_target), CancellationToken.None).Returns(Target(Now.AddDays(30)));
        var handler = new PrepareAdminMcpOperationCommandHandler(_users, _operations, new FixedClock(Now));

        Result<AdminMcpOperationModel> result = await handler.Handle(new PrepareAdminMcpOperationCommand(
            _actor.Value, _target.Value, AdminMcpOperationKind.ExtendManualPremium, "Support credit", Now.AddDays(15)), CancellationToken.None);

        Assert.True(result.IsFailure);
        await _operations.DidNotReceive().AddAsync(Arg.Any<AdminMcpOperation>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(true, null, true)]
    [InlineData(true, 60, true)]
    [InlineData(true, 20, false)]
    [InlineData(false, null, false)]
    public async Task Prepare_PreviewIdentifiesWhenAssignedPremiumAlreadyCoversRequestedEnd(bool hasAssigned, int? assignedDays, bool expected) {
        UserAdministrationStateModel before = Target() with {
            HasAssignedPremium = hasAssigned,
            AssignedPremiumEndsAtUtc = assignedDays is { } days ? Now.AddDays(days) : null,
        };
        _users.Send(new GetUserAdministrationStateQuery(_target), CancellationToken.None).Returns(before);
        var handler = new PrepareAdminMcpOperationCommandHandler(_users, _operations, new FixedClock(Now));

        Result<AdminMcpOperationModel> result = await handler.Handle(new PrepareAdminMcpOperationCommand(
            _actor.Value, _target.Value, AdminMcpOperationKind.ExtendManualPremium, "Support credit", Now.AddDays(30)), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(expected, result.Value.AssignedPremiumAlreadyCoversRequestedEnd);
    }

    [Fact]
    public async Task Confirm_PremiumUsesStoredArgumentsAndReplaysWithoutSecondWrite() {
        DateTimeOffset end = Now.AddDays(45);
        UserAdministrationStateModel before = Target(Now.AddDays(30));
        AdminMcpOperation operation = await PrepareAsync(before, AdminMcpOperationKind.ExtendManualPremium, end);
        var apply = new SetUserManualPremiumGrantCommand(_target, end, operation.Reason, before.SecurityVersion);
        _users.Send(apply, CancellationToken.None).Returns(Result.Success(new UserManualPremiumGrantModel(end.UtcDateTime, operation.Reason)));
        var handler = new ConfirmAdminMcpOperationCommandHandler(_operations, _users, Substitute.For<IAuditLogger>(), _postCommit, new FixedClock(Now));

        var request = new ConfirmAdminMcpOperationCommand(_actor.Value, operation.Id);
        Result<AdminMcpOperationModel> first = await handler.Handle(request, CancellationToken.None);
        Result<AdminMcpOperationModel> replay = await handler.Handle(request, CancellationToken.None);

        Assert.True(first.IsSuccess);
        Assert.True(replay.IsSuccess);
        Assert.Equal(AdminMcpOperationStatus.Applied, first.Value.Status);
        Assert.Equal(first.Value, replay.Value);
        await _users.Received(1).Send(apply, CancellationToken.None);
        _postCommit.Received(1).Enqueue("admin.mcp.user.premium.extend", Arg.Any<Func<CancellationToken, Task>>());
    }

    [Fact]
    public async Task Confirm_DeactivationAfterAccountChangeRequiresNewApproval() {
        UserAdministrationStateModel before = Target();
        AdminMcpOperation operation = await PrepareAsync(before, AdminMcpOperationKind.DeactivateAccount);
        _users.Send(new GetUserAdministrationStateQuery(_target), CancellationToken.None).Returns(before with { SecurityVersion = before.SecurityVersion + 1 });
        var handler = new ConfirmAdminMcpOperationCommandHandler(_operations, _users, Substitute.For<IAuditLogger>(), _postCommit, new FixedClock(Now));

        Result<AdminMcpOperationModel> result = await handler.Handle(new ConfirmAdminMcpOperationCommand(_actor.Value, operation.Id), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(AdminMcpOperationStatus.Stale, result.Value.Status);
        Assert.True(operation.IsStale);
        await _users.DidNotReceive().Send(Arg.Any<UpdateUserByAdministratorCommand>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Confirm_ExpiredApprovalDoesNotWrite() {
        AdminMcpOperation operation = await PrepareAsync(Target(), AdminMcpOperationKind.DeactivateAccount);
        var handler = new ConfirmAdminMcpOperationCommandHandler(_operations, _users, Substitute.For<IAuditLogger>(), _postCommit,
            new FixedClock(operation.ExpiresAtUtc));

        Result<AdminMcpOperationModel> result = await handler.Handle(new ConfirmAdminMcpOperationCommand(_actor.Value, operation.Id), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(AdminMcpOperationStatus.Expired, result.Value.Status);
        Assert.Null(operation.AppliedAtUtc);
        await _users.DidNotReceive().Send(Arg.Any<UpdateUserByAdministratorCommand>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Status_OnlyPreparingOperatorCanReadOperation() {
        AdminMcpOperation operation = await PrepareAsync(Target(), AdminMcpOperationKind.DeactivateAccount);
        var handler = new GetAdminMcpOperationQueryHandler(_operations, _users, new FixedClock(Now));

        Result<AdminMcpOperationModel> result = await handler.Handle(new GetAdminMcpOperationQuery(UserId.New().Value, operation.Id), CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal(ErrorKind.NotFound, result.Error.Kind);
    }

    private async Task<AdminMcpOperation> PrepareAsync(UserAdministrationStateModel snapshot, AdminMcpOperationKind kind, DateTimeOffset? end = null) {
        _users.Send(new GetUserAdministrationStateQuery(_target), CancellationToken.None).Returns(snapshot);
        AdminMcpOperation? captured = null;
        _operations.When(repository => repository.AddAsync(Arg.Any<AdminMcpOperation>(), CancellationToken.None))
            .Do(call => captured = call.Arg<AdminMcpOperation>());
        var handler = new PrepareAdminMcpOperationCommandHandler(_users, _operations, new FixedClock(Now));
        Result<AdminMcpOperationModel> result = await handler.Handle(new PrepareAdminMcpOperationCommand(
            _actor.Value, _target.Value, kind, "Support decision", end), CancellationToken.None);
        Assert.True(result.IsSuccess);
        Assert.NotNull(captured);
        AdminMcpOperation operation = captured;
        _operations.FindForConfirmationAsync(_actor, operation.Id, CancellationToken.None).Returns(operation);
        return operation;
    }

    private UserAdministrationStateModel Target(DateTimeOffset? premiumEndsAtUtc = null) =>
        new(_target, "account@example.com", IsActive: true, IsOwner: false, SecurityVersion: 5, premiumEndsAtUtc);

    private sealed class FixedClock(DateTimeOffset now) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => now;
    }
}
