using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpDiaryFeedback;

public sealed record GetAdminMcpDiaryFeedbackQuery(Guid ActorUserId, string? Email, int Limit)
    : IRequest<Result<IReadOnlyList<AdminMcpDiaryFeedbackModel>>>;
