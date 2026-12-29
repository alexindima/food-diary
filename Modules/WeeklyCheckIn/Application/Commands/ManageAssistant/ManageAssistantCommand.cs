using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Commands.ManageAssistant;

public sealed record ManageAssistantCommand(Guid? UserId, long Revision, string Kind, Guid? Id, string? Text)
    : IRequest<Result<AssistantState>>, IUserRequest, IIndependentlyCommittedRequest;
