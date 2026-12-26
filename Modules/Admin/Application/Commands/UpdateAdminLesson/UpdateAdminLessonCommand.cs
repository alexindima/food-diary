using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Commands.UpdateAdminLesson;

public sealed record UpdateAdminLessonCommand(
    Guid Id,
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
    string? CategoryColor = null) : ICommand<Result<AdminLessonModel>>, IAtomicCommand;
