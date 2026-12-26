using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.AdminOperations.Commands.ConfirmAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Application.AdminOperations.Commands.PrepareAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Application.AdminOperations.Queries.GetAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Application.Mappings;
using FoodDiary.Modules.Users.Contracts.Commands.CreateUserByAdministrator;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
public sealed class AdminMcpQaAccountTests {
    private static readonly DateTimeOffset Now = new(2027, 1, 1, 0, 0, 0, TimeSpan.Zero);
    private readonly IAdminMcpQaAccountRepository _accounts = Substitute.For<IAdminMcpQaAccountRepository>();
    private readonly UserId _actor = UserId.New();

    [Fact]
    public async Task Prepare_RejectsMissingActorBeforeLockingSlots() {
        var handler = new PrepareAdminMcpQaAccountCommandHandler(_accounts, new FixedClock());

        ResultAssert.Failure(await handler.Handle(new PrepareAdminMcpQaAccountCommand(Guid.Empty), CancellationToken.None),
            AdminMcpOperationErrors.InvalidActor.Code);
        Assert.Empty(_accounts.ReceivedCalls());
    }

    [Fact]
    public async Task Prepare_UsesExpiredSlotAndReplaysPendingReservation() {
        var slot = AdminMcpQaAccount.Reserve(slot: 1, UserId.New(), Now.AddHours(-1));
        Guid oldOperationId = slot.OperationId;
        IReadOnlyList<AdminMcpQaAccount> slots = [slot];
        _accounts.LockProvisioningSlotsAsync(CancellationToken.None).Returns(slots);
        var handler = new PrepareAdminMcpQaAccountCommandHandler(_accounts, new FixedClock());
        var request = new PrepareAdminMcpQaAccountCommand(_actor.Value);

        AdminMcpQaAccountModel pending = ResultAssert.Success(await handler.Handle(request, CancellationToken.None));
        AdminMcpQaAccountModel replay = ResultAssert.Success(await handler.Handle(request, CancellationToken.None));

        Assert.Multiple(
            () => Assert.Equal(pending, replay),
            () => Assert.Equal(AdminMcpOperationStatus.Pending, pending.Status),
            () => Assert.NotEqual(oldOperationId, pending.OperationId),
            () => Assert.Equal($"fooddiary-qa-{pending.OperationId:N}@example.invalid", pending.Email),
            () => Assert.Equal(Now.AddMinutes(15), pending.ExpiresAtUtc),
            () => Assert.Null(pending.UserId));
        await _accounts.DidNotReceive().AddAsync(Arg.Any<AdminMcpQaAccount>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Prepare_ReservesFirstUnusedSlotWhenOtherOperatorsHavePendingDrafts() {
        var otherOperator = UserId.New();
        IReadOnlyList<AdminMcpQaAccount> slots = [AdminMcpQaAccount.Reserve(slot: 1, otherOperator, Now), AdminMcpQaAccount.Reserve(slot: 3, otherOperator, Now)];
        using var cancellation = new CancellationTokenSource();
        _accounts.LockProvisioningSlotsAsync(cancellation.Token).Returns(slots);
        var handler = new PrepareAdminMcpQaAccountCommandHandler(_accounts, new FixedClock());

        AdminMcpQaAccountModel result = ResultAssert.Success(await handler.Handle(new PrepareAdminMcpQaAccountCommand(_actor.Value), cancellation.Token));

        Assert.Equal(AdminMcpOperationStatus.Pending, result.Status);
        await _accounts.Received(1).AddAsync(Arg.Is<AdminMcpQaAccount>(account =>
            account.Slot == 2 && account.ActorUserId == _actor && account.OperationId == result.OperationId &&
            string.Equals(account.Email, result.Email, StringComparison.Ordinal)),
            cancellation.Token);
    }

    [Fact]
    public async Task Prepare_RejectsWhenEverySlotHasAnAppliedAccount() {
        AdminMcpQaAccount[] occupied = [.. Enumerable.Range(1, AdminMcpQaAccount.MaximumSlots).Select(slot => {
            var account = AdminMcpQaAccount.Reserve(slot, _actor, Now.AddMinutes(-1));
            account.Apply(UserId.New(), Now);
            return account;
        })];
        _accounts.LockProvisioningSlotsAsync(CancellationToken.None).Returns(occupied);
        var handler = new PrepareAdminMcpQaAccountCommandHandler(_accounts, new FixedClock());

        Result<AdminMcpQaAccountModel> result = await handler.Handle(new PrepareAdminMcpQaAccountCommand(_actor.Value), CancellationToken.None);

        Assert.Equal(ErrorKind.Conflict, ResultAssert.Failure(result, AdminMcpQaAccountErrors.CapacityReached.Code).Kind);
        await _accounts.DidNotReceive().AddAsync(Arg.Any<AdminMcpQaAccount>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetStatus_ExpiresUnappliedProjectionAtItsDeadline() {
        var operationId = Guid.NewGuid();
        const string email = "fixture@example.invalid";
        using var cancellation = new CancellationTokenSource();
        _accounts.FindAsync(_actor, operationId, cancellation.Token)
            .Returns(new AdminMcpQaAccountReadModel(operationId, email, UserId: null, Now, AppliedAtUtc: null));
        var handler = new GetAdminMcpQaAccountQueryHandler(_accounts, new FixedClock());

        AdminMcpQaAccountModel status = ResultAssert.Success(await handler.Handle(
            new GetAdminMcpQaAccountQuery(_actor.Value, operationId), cancellation.Token));

        Assert.Equal(new AdminMcpQaAccountModel(operationId, AdminMcpOperationStatus.Expired, email, UserId: null, Now, AppliedAtUtc: null), status);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task GetStatus_RejectsMissingActorOrReservation(bool missingActor) {
        var handler = new GetAdminMcpQaAccountQueryHandler(_accounts, new FixedClock());
        var request = new GetAdminMcpQaAccountQuery(missingActor ? Guid.Empty : _actor.Value, Guid.NewGuid());

        ResultAssert.Failure(await handler.Handle(request, CancellationToken.None),
            missingActor ? AdminMcpOperationErrors.InvalidActor.Code : AdminMcpOperationErrors.NotFound.Code);
        await _accounts.Received(missingActor ? 0 : 1).FindAsync(_actor, request.OperationId, CancellationToken.None);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Confirm_RejectsMissingActorOrReservationWithoutCreatingUser(bool missingActor) {
        ISender users = Substitute.For<ISender>();
        IAuditLogger audit = Substitute.For<IAuditLogger>();
        var handler = new ConfirmAdminMcpQaAccountCommandHandler(_accounts, users, audit, new FixedClock());
        var request = new ConfirmAdminMcpQaAccountCommand(missingActor ? Guid.Empty : _actor.Value, Guid.NewGuid());

        ResultAssert.Failure(await handler.Handle(request, CancellationToken.None),
            missingActor ? AdminMcpOperationErrors.InvalidActor.Code : AdminMcpOperationErrors.NotFound.Code);
        Assert.Empty(users.ReceivedCalls());
        Assert.Empty(audit.ReceivedCalls());
    }

    [Theory]
    [InlineData(true, AdminMcpOperationStatus.Applied)]
    [InlineData(false, AdminMcpOperationStatus.Expired)]
    public async Task AtDeadline_ReviewAndConfirmationAgreeWithoutCreatingOrAuditing(bool applied, AdminMcpOperationStatus expected) {
        var slot = AdminMcpQaAccount.Reserve(1, _actor, Now.AddMinutes(-15));
        if (applied) {
            slot.Apply(UserId.New(), Now.AddMinutes(-1));
        }
        _accounts.FindAsync(_actor, slot.OperationId, CancellationToken.None).Returns(
            new AdminMcpQaAccountReadModel(slot.OperationId, slot.Email, slot.UserId, slot.ExpiresAtUtc, slot.AppliedAtUtc));
        _accounts.FindForConfirmationAsync(_actor, slot.OperationId, CancellationToken.None).Returns(slot);
        ISender users = Substitute.For<ISender>();
        IAuditLogger audit = Substitute.For<IAuditLogger>();
        var review = new GetAdminMcpQaAccountQueryHandler(_accounts, new FixedClock());
        var confirm = new ConfirmAdminMcpQaAccountCommandHandler(_accounts, users, audit, new FixedClock());

        AdminMcpQaAccountModel preview = ResultAssert.Success(await review.Handle(
            new GetAdminMcpQaAccountQuery(_actor.Value, slot.OperationId), CancellationToken.None));
        AdminMcpQaAccountModel result = ResultAssert.Success(await confirm.Handle(
            new ConfirmAdminMcpQaAccountCommand(_actor.Value, slot.OperationId), CancellationToken.None));

        Assert.Equal(expected, preview.Status);
        Assert.Equal(preview, result);
        Assert.Empty(users.ReceivedCalls());
        Assert.Empty(audit.ReceivedCalls());
    }

    [Fact]
    public async Task Confirm_DoesNotConsumeReservationWhenUserCreationFails() {
        var slot = AdminMcpQaAccount.Reserve(1, _actor, Now);
        ISender users = Substitute.For<ISender>();
        IAuditLogger audit = Substitute.For<IAuditLogger>();
        var error = new Error("Users.CreateRejected", "User creation rejected.");
        using var cancellation = new CancellationTokenSource();
        _accounts.FindForConfirmationAsync(_actor, slot.OperationId, cancellation.Token).Returns(slot);
        users.Send(Arg.Any<CreateUserByAdministratorCommand>(), cancellation.Token).Returns(Result.Failure<UserAdminReadModel>(error));
        var handler = new ConfirmAdminMcpQaAccountCommandHandler(_accounts, users, audit, new FixedClock());

        Result<AdminMcpQaAccountModel> result = await handler.Handle(new ConfirmAdminMcpQaAccountCommand(_actor.Value, slot.OperationId), cancellation.Token);

        Assert.Equal(error, ResultAssert.Failure(result, error.Code));
        Assert.True(slot.IsPending(Now));
        Assert.Empty(audit.ReceivedCalls());
        await users.Received(1).Send(Arg.Any<CreateUserByAdministratorCommand>(), cancellation.Token);
    }

    [Fact]
    public async Task Confirm_CreatesOneOrdinaryAccountAndSchedulesOneAuditEvenOnReplay() {
        var slot = AdminMcpQaAccount.Reserve(1, _actor, Now);
        var user = User.Create(slot.Email, "fixture-hash");
        ISender users = Substitute.For<ISender>();
        IAuditLogger audit = Substitute.For<IAuditLogger>();
        using var cancellation = new CancellationTokenSource();
        _accounts.FindForConfirmationAsync(_actor, slot.OperationId, cancellation.Token).Returns(slot);
        UserAdminCreateModel? sent = null;
        users.Send(Arg.Do<CreateUserByAdministratorCommand>(command => sent = command.Request), cancellation.Token)
            .Returns(Result.Success(user.ToAdminReadModel()));
        const string action = "admin.mcp.user.qa.create";
        var handler = new ConfirmAdminMcpQaAccountCommandHandler(_accounts, users, audit, new FixedClock());
        var command = new ConfirmAdminMcpQaAccountCommand(_actor.Value, slot.OperationId);

        AdminMcpQaAccountModel result = ResultAssert.Success(await handler.Handle(command, cancellation.Token));
        AdminMcpQaAccountModel replay = ResultAssert.Success(await handler.Handle(command, cancellation.Token));

        Assert.NotNull(sent);
        Assert.Multiple(
            () => Assert.Equal(AdminMcpOperationStatus.Applied, result.Status),
            () => Assert.Equal(user.Id.Value, result.UserId),
            () => Assert.Equal(Now, result.AppliedAtUtc),
            () => Assert.Equal(result, replay),
            () => Assert.Equal(slot.Email, sent.Email),
            () => Assert.Empty(sent.Roles),
            () => Assert.True(sent.IsEmailConfirmed),
            () => Assert.True(sent.RequirePasswordChange),
            () => Assert.False(string.IsNullOrWhiteSpace(sent.TemporaryPassword)),
            () => Assert.Equal(_actor, sent.ActorUserId));
        await users.Received(1).Send(Arg.Any<CreateUserByAdministratorCommand>(), cancellation.Token);
        audit.Received(1).Log(action, _actor, "User", user.Id.Value.ToString("D"), $"operationId={slot.OperationId:D}");
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedClock : TimeProvider {
        public override DateTimeOffset GetUtcNow() => Now;
    }
}
