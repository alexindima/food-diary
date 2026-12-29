using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Commands.ChangeAssistantSettings;

public sealed record ChangeAssistantSettingsCommand(Guid? UserId, AssistantSettings Settings, string? NoticeVersion)
    : IRequest<Result<AssistantState>>, IUserRequest, IIndependentlyCommittedRequest;
