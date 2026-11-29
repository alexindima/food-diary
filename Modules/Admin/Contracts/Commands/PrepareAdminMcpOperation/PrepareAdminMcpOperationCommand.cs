using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpOperation;

public sealed record PrepareAdminMcpOperationCommand(
    Guid ActorUserId,
    Guid TargetUserId,
    AdminMcpOperationKind Kind,
    string Reason,
    DateTimeOffset? PremiumEndsAtUtc) : ICommand<Result<AdminMcpOperationModel>>;
