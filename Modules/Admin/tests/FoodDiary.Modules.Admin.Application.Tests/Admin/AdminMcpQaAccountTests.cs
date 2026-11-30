using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Commands.ConfirmAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Application.Commands.PrepareAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Commands.CreateUserByAdministrator;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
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
        IPostCommitActionQueue postCommit = Substitute.For<IPostCommitActionQueue>();
        var handler = new ConfirmAdminMcpQaAccountCommandHandler(_accounts, users, Substitute.For<IAuditLogger>(), postCommit, new FixedClock());
        var request = new ConfirmAdminMcpQaAccountCommand(missingActor ? Guid.Empty : _actor.Value, Guid.NewGuid());

        ResultAssert.Failure(await handler.Handle(request, CancellationToken.None),
            missingActor ? AdminMcpOperationErrors.InvalidActor.Code : AdminMcpOperationErrors.NotFound.Code);
        Assert.Empty(users.ReceivedCalls());
        Assert.Empty(postCommit.ReceivedCalls());
    }

    [Fact]
    public async Task Confirm_DoesNotConsumeReservationWhenUserCreationFails() {
        var slot = AdminMcpQaAccount.Reserve(1, _actor, Now);
        ISender users = Substitute.For<ISender>();
        IPostCommitActionQueue postCommit = Substitute.For<IPostCommitActionQueue>();
        var error = new Error("Users.CreateRejected", "User creation rejected.");
        using var cancellation = new CancellationTokenSource();
        _accounts.FindForConfirmationAsync(_actor, slot.OperationId, cancellation.Token).Returns(slot);
        users.Send(Arg.Any<CreateUserByAdministratorCommand>(), cancellation.Token).Returns(Result.Failure<UserAdminReadModel>(error));
        var handler = new ConfirmAdminMcpQaAccountCommandHandler(_accounts, users, Substitute.For<IAuditLogger>(), postCommit, new FixedClock());

        Result<AdminMcpQaAccountModel> result = await handler.Handle(new ConfirmAdminMcpQaAccountCommand(_actor.Value, slot.OperationId), cancellation.Token);

        Assert.Equal(error, ResultAssert.Failure(result, error.Code));
        Assert.True(slot.IsPending(Now));
        Assert.Empty(postCommit.ReceivedCalls());
        await users.Received(1).Send(Arg.Any<CreateUserByAdministratorCommand>(), cancellation.Token);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedClock : TimeProvider {
        public override DateTimeOffset GetUtcNow() => Now;
    }
}
