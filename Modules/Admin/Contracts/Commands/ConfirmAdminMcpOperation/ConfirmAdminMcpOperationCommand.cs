using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpOperation;

public sealed record ConfirmAdminMcpOperationCommand(Guid ActorUserId, Guid OperationId) : ICommand<Result<AdminMcpOperationModel>>, IAtomicCommand;
