using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Commands.QueueAdminDiaryFeedback;

public sealed record QueueAdminDiaryFeedbackCommand(Guid UserId, Guid ActorUserId, string ConfirmationToken) : ICommand<Result>, IAtomicCommand;
