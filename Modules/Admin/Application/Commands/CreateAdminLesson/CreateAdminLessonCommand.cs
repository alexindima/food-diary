using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Commands.CreateAdminLesson;

public sealed record CreateAdminLessonCommand(
    string Title,
    string Content,
    string? Summary,
    string Locale,
    string Category,
    string Difficulty,
    int EstimatedReadMinutes,
    int SortOrder,
    bool IsPublished = true,
    string? CategoryLabel = null,
    string? CategoryIcon = null,
    string? CategoryColor = null) : ICommand<Result<AdminLessonModel>>, IUserRequest, IIdempotentAtomicCommand {
    public Guid? UserId { get; init; }
    public AtomicOperation? Operation { get; init; }
}
