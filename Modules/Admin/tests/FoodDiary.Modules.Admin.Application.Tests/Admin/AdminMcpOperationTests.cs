using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.AdminOperations.Commands.ConfirmAdminMcpOperation;
using FoodDiary.Modules.Admin.Application.AdminOperations.Commands.PrepareAdminMcpOperation;
using FoodDiary.Modules.Admin.Application.AdminOperations.Queries.CheckAdminMcpPremiumChanges;
using FoodDiary.Modules.Admin.Application.AdminOperations.Queries.GetAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.CheckAdminMcpPremiumChanges;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpOperation;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Commands.SetUserManualPremiumGrant;
using FoodDiary.Modules.Users.Contracts.Commands.UpdateUserByAdministrator;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserAdministrationState;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
public sealed class AdminMcpOperationTests {
    private static readonly DateTimeOffset Now = new(2026, 11, 29, 12, 0, 0, TimeSpan.Zero);
    private readonly UserId _actor = UserId.New();
    private readonly UserId _target = UserId.New();
    private readonly ISender _users = Substitute.For<ISender>();
    private readonly IAdminMcpOperationRepository _operations = Substitute.For<IAdminMcpOperationRepository>();
    private readonly IAuditLogger _audit = Substitute.For<IAuditLogger>();

    [Theory]
    [InlineData(true, false, AdminMcpOperationKind.DeactivateAccount, "Support", null, "AdminMcp.InvalidActor", null)]
    [InlineData(false, true, AdminMcpOperationKind.DeactivateAccount, "Support", null, "Validation.Invalid", "userId")]
    [InlineData(false, false, AdminMcpOperationKind.DeactivateAccount, "  ", null, "Validation.Invalid", "reason")]
    [InlineData(false, false, AdminMcpOperationKind.DeactivateAccount, "Support", 1, "Validation.Invalid", "premiumEndsAtUtc")]
    [InlineData(false, false, AdminMcpOperationKind.ExtendManualPremium, "Support", 0, "Validation.Invalid", "premiumEndsAtUtc")]
    [InlineData(false, false, (AdminMcpOperationKind)(-1), "Support", null, "Validation.Invalid", "kind")]
    public async Task Prepare_RejectsInvalidRequestsBeforeLookingUpTheAccount(bool emptyActor, bool emptyTarget,
        AdminMcpOperationKind kind, string reason, int? minutes, string code, string? field) {
        var handler = new PrepareAdminMcpOperationCommandHandler(_users, _operations, new FixedClock(Now));
        var request = new PrepareAdminMcpOperationCommand(emptyActor ? Guid.Empty : _actor.Value,
            emptyTarget ? Guid.Empty : _target.Value, kind, reason, minutes is { } value ? Now.AddMinutes(value) : null);

        Error error = ResultAssert.Failure(await handler.Handle(request, CancellationToken.None), code);

        Assert.Equal(field, error.Details?.Keys.Single());
        Assert.Empty(_users.ReceivedCalls());
        Assert.Empty(_operations.ReceivedCalls());
    }

    [Theory]
    [InlineData(false, false, false, true)]
    [InlineData(true, true, false, true)]
    [InlineData(true, false, true, true)]
    [InlineData(true, false, false, false)]
    public async Task Prepare_RejectsMissingOrIneligibleDeactivationTargets(bool exists, bool owner, bool self, bool active) {
        UserId targetId = self ? _actor : _target;
        _users.Send(new GetUserAdministrationStateQuery(targetId), CancellationToken.None)
            .Returns(exists ? Target() with { UserId = targetId, IsOwner = owner, IsActive = active } : null);
        var handler = new PrepareAdminMcpOperationCommandHandler(_users, _operations, new FixedClock(Now));

        Result<AdminMcpOperationModel> result = await handler.Handle(new PrepareAdminMcpOperationCommand(
            _actor.Value, targetId.Value, AdminMcpOperationKind.DeactivateAccount, "Support", PremiumEndsAtUtc: null), CancellationToken.None);

        Error error = ResultAssert.Failure(result, exists ? "Validation.Invalid" : UserErrors.NotFound(targetId).Code);
        Assert.Equal(exists ? ErrorKind.Validation : ErrorKind.NotFound, error.Kind);
        Assert.Empty(_operations.ReceivedCalls());
    }

    [Fact]
    public async Task Prepare_ShortPremiumGrantSetsTheApprovalDeadline() {
        DateTimeOffset end = Now.AddMinutes(2).ToOffset(TimeSpan.FromHours(4));
        AdminMcpOperation operation = await PrepareAsync(Target(), AdminMcpOperationKind.ExtendManualPremium, end);

        Assert.Multiple(
            () => Assert.Equal(end.ToUniversalTime(), operation.ExpiresAtUtc),
            () => Assert.Equal(TimeSpan.Zero, operation.ExpiresAtUtc.Offset),
            () => Assert.Equal(end.ToUniversalTime(), operation.PremiumEndsAtUtc));
    }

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
    [InlineData(true, 30, true)]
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

    [Theory]
    [InlineData(4, 6, 2, true)]
    [InlineData(4, 6, 1, false)]
    [InlineData(4, 6, 0, false)]
    [InlineData(6, 4, 0, false)]
    [InlineData(4, 4, 0, false)]
    public async Task SelfPremiumContinuityRequiresEveryInterveningVersion(long granted, long current, long receipts, bool expected) {
        _operations.CountSelfPremiumVersionsAsync(_actor, granted, current, CancellationToken.None).Returns(receipts);
        var handler = new CheckAdminMcpPremiumChangesQueryHandler(_operations);
        var query = new CheckAdminMcpPremiumChangesQuery(_actor.Value, granted, current);

        Assert.Equal(expected, await handler.Handle(query, CancellationToken.None));
    }

    [Theory]
    [InlineData(true, 4, 6)]
    [InlineData(false, -1, 1)]
    [InlineData(false, 4, 4)]
    [InlineData(false, 6, 4)]
    public async Task InvalidSelfPremiumScopeDoesNotReadVersionHistory(bool emptyOperator, long granted, long current) {
        var handler = new CheckAdminMcpPremiumChangesQueryHandler(_operations);
        var query = new CheckAdminMcpPremiumChangesQuery(emptyOperator ? Guid.Empty : _actor.Value, granted, current);

        Assert.False(await handler.Handle(query, CancellationToken.None));
        await _operations.DidNotReceive().CountSelfPremiumVersionsAsync(
            Arg.Any<UserId>(), Arg.Any<long>(), Arg.Any<long>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("deactivation")]
    [InlineData("account")]
    [InlineData("date")]
    public async Task ApplyPremium_RejectsMismatchedApprovalBeforeAnyWrite(string mismatch) {
        DateTimeOffset end = Now.AddDays(30);
        AdminMcpOperation operation = mismatch is "deactivation"
            ? await PrepareAsync(Target(), AdminMcpOperationKind.DeactivateAccount)
            : await PrepareAsync(Target(), AdminMcpOperationKind.ExtendManualPremium, end);
        _users.ClearReceivedCalls();
        var handler = new ConfirmAdminMcpOperationCommandHandler(_operations, _users, _audit, new FixedClock(Now));
        var approval = new ConfirmAdminMcpOperationCommand.PremiumApproval(
            mismatch is "account" ? Guid.NewGuid() : _target.Value, mismatch is "date" ? end.AddSeconds(1) : end);
        var command = new ConfirmAdminMcpOperationCommand(_actor.Value, operation.Id, approval);

        ResultAssert.Failure(await handler.Handle(command, CancellationToken.None), AdminMcpOperationErrors.NotFound.Code);
        Assert.Null(operation.AppliedAtUtc);
        Assert.Empty(_users.ReceivedCalls());
        Assert.Empty(_audit.ReceivedCalls());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Confirm_PremiumUsesStoredArgumentsAndReplaysWithoutSecondWrite(bool direct) {
        DateTimeOffset end = Now.AddDays(45);
        UserAdministrationStateModel before = Target(Now.AddDays(30));
        AdminMcpOperation operation = await PrepareAsync(before, AdminMcpOperationKind.ExtendManualPremium, end);
        var apply = new SetUserManualPremiumGrantCommand(_target, end, operation.Reason, before.SecurityVersion);
        _users.Send(apply, CancellationToken.None).Returns(Result.Success(new UserManualPremiumGrantModel(end.UtcDateTime, operation.Reason)));
        var handler = new ConfirmAdminMcpOperationCommandHandler(_operations, _users, _audit, new FixedClock(Now));

        var request = new ConfirmAdminMcpOperationCommand(_actor.Value, operation.Id, direct ? new ConfirmAdminMcpOperationCommand.PremiumApproval(_target.Value, end) : null);
        Result<AdminMcpOperationModel> first = await handler.Handle(request, CancellationToken.None);
        Result<AdminMcpOperationModel> replay = await handler.Handle(request, CancellationToken.None);

        Assert.True(first.IsSuccess);
        Assert.True(replay.IsSuccess);
        Assert.Equal(AdminMcpOperationStatus.Applied, first.Value.Status);
        Assert.Equal(first.Value, replay.Value);
        await _users.Received(1).Send(apply, CancellationToken.None);
        _audit.Received(1).Log(direct ? "admin.mcp.user.premium.apply" : "admin.mcp.user.premium.extend", _actor, "User", _target.ToString(), $"operationId={operation.Id}");
    }

    [Theory]
    [InlineData(null)]
    [InlineData(nameof(UserAdministrationStateModel.SecurityVersion))]
    [InlineData(nameof(UserAdministrationStateModel.Email))]
    [InlineData(nameof(UserAdministrationStateModel.IsActive))]
    [InlineData(nameof(UserAdministrationStateModel.ManualPremiumEndsAtUtc))]
    [InlineData(nameof(UserAdministrationStateModel.IsOwner))]
    public async Task Deactivation_ReviewAndConfirmationRejectTheSameChangesWithoutWritingOrAuditing(string? changedField) {
        UserAdministrationStateModel before = Target();
        AdminMcpOperation operation = await PrepareAsync(before, AdminMcpOperationKind.DeactivateAccount);
        UserAdministrationStateModel? current = changedField switch {
            null => null,
            nameof(UserAdministrationStateModel.SecurityVersion) => before with { SecurityVersion = before.SecurityVersion + 1 },
            nameof(UserAdministrationStateModel.Email) => before with { Email = "ACCOUNT@example.com" },
            nameof(UserAdministrationStateModel.IsActive) => before with { IsActive = false },
            nameof(UserAdministrationStateModel.ManualPremiumEndsAtUtc) => before with { ManualPremiumEndsAtUtc = Now.AddDays(1) },
            nameof(UserAdministrationStateModel.IsOwner) => before with { IsOwner = true },
            _ => throw new ArgumentOutOfRangeException(nameof(changedField)),
        };
        _users.Send(new GetUserAdministrationStateQuery(_target), CancellationToken.None).Returns(current);
        _users.ClearReceivedCalls();
        var clock = new FixedClock(Now);
        var review = new GetAdminMcpOperationQueryHandler(_operations, _users, clock);
        var confirm = new ConfirmAdminMcpOperationCommandHandler(_operations, _users, _audit, clock);
        var command = new ConfirmAdminMcpOperationCommand(_actor.Value, operation.Id);

        AdminMcpOperationModel preview = ResultAssert.Success(await review.Handle(
            new GetAdminMcpOperationQuery(_actor.Value, operation.Id), CancellationToken.None));
        Assert.Equal(AdminMcpOperationStatus.Stale, preview.Status);
        Assert.False(operation.IsStale);

        AdminMcpOperationModel result = ResultAssert.Success(await confirm.Handle(command, CancellationToken.None));
        AdminMcpOperationModel replay = ResultAssert.Success(await confirm.Handle(command, CancellationToken.None));

        Assert.Equal(preview, result);
        Assert.Equal(result, replay);
        Assert.True(operation.IsStale);
        Assert.Null(operation.AppliedAtUtc);
        Assert.Empty(_audit.ReceivedCalls());
        await _users.Received(2).Send(new GetUserAdministrationStateQuery(_target), CancellationToken.None);
        await _users.DidNotReceive().Send(Arg.Any<UpdateUserByAdministratorCommand>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(false, AdminMcpOperationStatus.Pending, true)]
    [InlineData(true, AdminMcpOperationStatus.Stale, false)]
    public async Task PremiumReview_OnlyPendingOperationsShowCurrentAssignedCoverage(bool changed, AdminMcpOperationStatus status, bool covered) {
        UserAdministrationStateModel before = Target() with { IsOwner = true };
        DateTimeOffset end = Now.AddDays(30);
        AdminMcpOperation operation = await PrepareAsync(before, AdminMcpOperationKind.ExtendManualPremium, end);
        _users.Send(new GetUserAdministrationStateQuery(_target), CancellationToken.None).Returns(before with {
            HasAssignedPremium = true,
            AssignedPremiumEndsAtUtc = end,
            SecurityVersion = changed ? before.SecurityVersion + 1 : before.SecurityVersion,
        });
        var handler = new GetAdminMcpOperationQueryHandler(_operations, _users, new FixedClock(Now));

        AdminMcpOperationModel result = ResultAssert.Success(await handler.Handle(
            new GetAdminMcpOperationQuery(_actor.Value, operation.Id), CancellationToken.None));

        Assert.Equal(status, result.Status);
        Assert.Equal(covered, result.AssignedPremiumAlreadyCoversRequestedEnd);
    }

    [Fact]
    public async Task Confirm_ExpiredApprovalDoesNotWrite() {
        AdminMcpOperation operation = await PrepareAsync(Target(), AdminMcpOperationKind.DeactivateAccount);
        var handler = new ConfirmAdminMcpOperationCommandHandler(_operations, _users, _audit,
            new FixedClock(operation.ExpiresAtUtc));

        Result<AdminMcpOperationModel> result = await handler.Handle(new ConfirmAdminMcpOperationCommand(_actor.Value, operation.Id), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(AdminMcpOperationStatus.Expired, result.Value.Status);
        Assert.Null(operation.AppliedAtUtc);
        await _users.DidNotReceive().Send(Arg.Any<UpdateUserByAdministratorCommand>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Confirm_RequiresAnActorAndAnOwnedOperation(bool missingActor) {
        var handler = new ConfirmAdminMcpOperationCommandHandler(_operations, _users, _audit, new FixedClock(Now));
        var request = new ConfirmAdminMcpOperationCommand(missingActor ? Guid.Empty : _actor.Value, Guid.NewGuid());

        ResultAssert.Failure(await handler.Handle(request, CancellationToken.None),
            missingActor ? AdminMcpOperationErrors.InvalidActor.Code : AdminMcpOperationErrors.NotFound.Code);
        Assert.Empty(_users.ReceivedCalls());
        Assert.Empty(_audit.ReceivedCalls());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Confirm_HandlesOwnerCommandFailureWithoutApplyingOrAuditing(bool missingUser) {
        UserAdministrationStateModel before = Target();
        AdminMcpOperation operation = await PrepareAsync(before, AdminMcpOperationKind.DeactivateAccount);
        var expectedUpdate = new UserAdminUpdateModel(_target, IsActive: false, IsEmailConfirmed: null, Roles: null,
            Language: null, AiInputTokenLimit: null, AiOutputTokenLimit: null, _actor, Now.UtcDateTime, before.SecurityVersion);
        Error error = missingUser ? UserErrors.NotFound(_target) : new Error("Users.UpdateRejected", "Update rejected.");
        _users.Send(new UpdateUserByAdministratorCommand(expectedUpdate), CancellationToken.None).Returns(Result.Failure<UserAdminReadModel>(error));
        var handler = new ConfirmAdminMcpOperationCommandHandler(_operations, _users, _audit, new FixedClock(Now));

        Result<AdminMcpOperationModel> result = await handler.Handle(new ConfirmAdminMcpOperationCommand(_actor.Value, operation.Id), CancellationToken.None);

        if (missingUser) {
            Assert.Equal(AdminMcpOperationStatus.Stale, ResultAssert.Success(result).Status);
        } else {
            Assert.Equal(error, ResultAssert.Failure(result, error.Code));
        }
        Assert.Multiple(
            () => Assert.Equal(missingUser, operation.IsStale),
            () => Assert.Null(operation.AppliedAtUtc),
            () => Assert.Empty(_audit.ReceivedCalls()));
        await _users.Received(1).Send(new UpdateUserByAdministratorCommand(expectedUpdate), CancellationToken.None);
    }

    [Fact]
    public async Task Confirm_RechecksExpiryAfterReadingTarget() {
        UserAdministrationStateModel target = Target();
        AdminMcpOperation operation = await PrepareAsync(target, AdminMcpOperationKind.DeactivateAccount);
        var clock = new FixedClock(Now);
        _users.Send(new GetUserAdministrationStateQuery(_target), CancellationToken.None).Returns(_ => {
            clock.UtcNow = operation.ExpiresAtUtc;
            return target;
        });
        var handler = new ConfirmAdminMcpOperationCommandHandler(_operations, _users, _audit, clock);

        AdminMcpOperationModel result = ResultAssert.Success(await handler.Handle(
            new ConfirmAdminMcpOperationCommand(_actor.Value, operation.Id), CancellationToken.None));

        Assert.Equal(AdminMcpOperationStatus.Expired, result.Status);
        Assert.Null(operation.AppliedAtUtc);
        Assert.Empty(_audit.ReceivedCalls());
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

    [Fact]
    public async Task Status_RequiresAnActorBeforeReadingTheOperation() {
        var handler = new GetAdminMcpOperationQueryHandler(_operations, _users, new FixedClock(Now));
        var query = new GetAdminMcpOperationQuery(Guid.Empty, Guid.NewGuid());

        Result<AdminMcpOperationModel> result = await handler.Handle(query, CancellationToken.None);

        ResultAssert.Failure(result, AdminMcpOperationErrors.InvalidActor.Code);
        Assert.Empty(_operations.ReceivedCalls());
        Assert.Empty(_users.ReceivedCalls());
    }

    [Theory]
    [InlineData(true, false, AdminMcpOperationStatus.Expired)]
    [InlineData(false, false, AdminMcpOperationStatus.Pending)]
    [InlineData(false, true, AdminMcpOperationStatus.Stale)]
    public async Task Status_RefreshesPendingApprovalsAndOnlyPendingApprovals(bool expired, bool targetChanged, AdminMcpOperationStatus expected) {
        UserAdministrationStateModel target = Target();
        AdminMcpOperation operation = await PrepareAsync(target, AdminMcpOperationKind.DeactivateAccount);
        _users.ClearReceivedCalls();
        _users.Send(new GetUserAdministrationStateQuery(_target), CancellationToken.None)
            .Returns(targetChanged ? target with { SecurityVersion = target.SecurityVersion + 1 } : target);
        var handler = new GetAdminMcpOperationQueryHandler(_operations, _users, new FixedClock(expired ? operation.ExpiresAtUtc : Now));

        AdminMcpOperationModel result = ResultAssert.Success(await handler.Handle(new GetAdminMcpOperationQuery(_actor.Value, operation.Id), CancellationToken.None));

        Assert.Equal(expected, result.Status);
        Assert.False(operation.IsStale);
        await _users.Received(expired ? 0 : 1).Send(new GetUserAdministrationStateQuery(_target), CancellationToken.None);
    }

    [Theory]
    [InlineData(AdminMcpOperationStatus.Applied)]
    [InlineData(AdminMcpOperationStatus.Stale)]
    public async Task Status_PreservesStoredTerminalStateAfterTheApprovalDeadline(AdminMcpOperationStatus expected) {
        var operationId = Guid.NewGuid();
        DateTimeOffset? appliedAt = expected == AdminMcpOperationStatus.Applied ? Now.AddMinutes(-20) : null;
        var storedOperation = new AdminMcpOperationReadModel(operationId, _target, "fixture@example.test",
            TargetWasActive: true, TargetSecurityVersion: 1, TargetManualPremiumEndsAtUtc: null, "Support decision",
            PremiumEndsAtUtc: null, Now.AddMinutes(-10), appliedAt, IsStale: expected == AdminMcpOperationStatus.Stale);
        _operations.FindAsync(_actor, operationId, CancellationToken.None).Returns(storedOperation);
        var handler = new GetAdminMcpOperationQueryHandler(_operations, _users, new FixedClock(Now));

        AdminMcpOperationModel result = ResultAssert.Success(
            await handler.Handle(new GetAdminMcpOperationQuery(_actor.Value, operationId), CancellationToken.None));

        Assert.Equal(expected, result.Status);
        Assert.Equal(appliedAt, result.AppliedAtUtc);
        Assert.Empty(_users.ReceivedCalls());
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
        _operations.FindAsync(_actor, operation.Id, CancellationToken.None).Returns(new AdminMcpOperationReadModel(operation.Id,
            _target, snapshot.Email, snapshot.IsActive, snapshot.SecurityVersion, snapshot.ManualPremiumEndsAtUtc, operation.Reason,
            operation.PremiumEndsAtUtc, operation.ExpiresAtUtc, AppliedAtUtc: null, IsStale: false));
        _operations.FindForConfirmationAsync(_actor, operation.Id, CancellationToken.None).Returns(operation);
        return operation;
    }

    private UserAdministrationStateModel Target(DateTimeOffset? premiumEndsAtUtc = null) =>
        new(_target, "account@example.com", IsActive: true, IsOwner: false, SecurityVersion: 5, premiumEndsAtUtc);

    [ExcludeFromCodeCoverage]
    private sealed class FixedClock(DateTimeOffset now) : TimeProvider {
        public DateTimeOffset UtcNow { get; set; } = now;

        public override DateTimeOffset GetUtcNow() => UtcNow;
    }
}
