using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Commands.SendAssistantMessage;

public sealed record SendAssistantMessageCommand(Guid? UserId, Guid OperationId, long Revision, string Text, int OnceDiaryDays, Guid? ReportId)
    : IRequest<Result<AssistantState>>, IUserRequest, IIndependentlyCommittedRequest;
