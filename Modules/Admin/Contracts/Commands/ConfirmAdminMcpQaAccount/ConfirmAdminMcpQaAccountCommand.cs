using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpQaAccount;

public sealed record ConfirmAdminMcpQaAccountCommand(Guid ActorUserId, Guid OperationId) : ICommand<Result<AdminMcpQaAccountModel>>, IAtomicCommand;
