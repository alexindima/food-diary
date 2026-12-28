using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpOperation;

public sealed record ConfirmAdminMcpOperationCommand(Guid ActorUserId, Guid OperationId, ConfirmAdminMcpOperationCommand.PremiumApproval? Premium = null)
    : ICommand<Result<AdminMcpOperationModel>>, IAtomicCommand {
    public sealed record PremiumApproval(Guid TargetUserId, DateTimeOffset EndsAt);
}
