using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpQaAccount;

public sealed record PrepareAdminMcpQaAccountCommand(Guid ActorUserId) : ICommand<Result<AdminMcpQaAccountModel>>, IAtomicCommand;
