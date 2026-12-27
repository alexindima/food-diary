using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.AdminOperations.Mappings;
using FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.AdminOperations.Commands.PrepareAdminMcpQaAccount;

public sealed class PrepareAdminMcpQaAccountCommandHandler(IAdminMcpQaAccountRepository accounts, TimeProvider clock)
    : ICommandHandler<PrepareAdminMcpQaAccountCommand, Result<AdminMcpQaAccountModel>> {
    public async Task<Result<AdminMcpQaAccountModel>> Handle(PrepareAdminMcpQaAccountCommand request, CancellationToken cancellationToken) {
        Result<UserId> actor = UserIdParser.Parse(request.ActorUserId, AdminMcpOperationErrors.InvalidActor);
        if (actor.IsFailure) {
            return UserIdParser.ToFailure<AdminMcpQaAccountModel>(actor);
        }

        IReadOnlyList<AdminMcpQaAccount> slots = await accounts.LockProvisioningSlotsAsync(cancellationToken);
        DateTimeOffset now = clock.GetUtcNow();
        AdminMcpQaAccount? pending = slots.FirstOrDefault(account => account.ActorUserId == actor.Value && account.IsPending(now));
        if (pending is not null) {
            return Result.Success(pending.ToMcpModel(AdminMcpOperationStatus.Pending));
        }

        AdminMcpQaAccount? available = slots.FirstOrDefault(account => account.IsAvailable(now));
        if (available is not null) {
            available.Prepare(actor.Value, now);
            return Result.Success(available.ToMcpModel(AdminMcpOperationStatus.Pending));
        }

        int slot = Enumerable.Range(1, AdminMcpQaAccount.MaximumSlots).Except(slots.Select(account => account.Slot)).FirstOrDefault();
        if (slot == 0) {
            return Result.Failure<AdminMcpQaAccountModel>(AdminMcpQaAccountErrors.CapacityReached);
        }

        var draft = AdminMcpQaAccount.Reserve(slot, actor.Value, now);
        await accounts.AddAsync(draft, cancellationToken);
        return Result.Success(draft.ToMcpModel(AdminMcpOperationStatus.Pending));
    }
}
