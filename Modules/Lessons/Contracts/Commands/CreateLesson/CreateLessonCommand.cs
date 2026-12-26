using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Modules.Lessons.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Lessons.Contracts.Commands.CreateLesson;

public sealed record CreateLessonCommand(
    string Title,
    string Content,
    string? Summary,
    string Locale,
    LessonCategory Category,
    LessonDifficulty Difficulty,
    int EstimatedReadMinutes,
    int SortOrder,
    bool IsPublished = true,
    string? CategoryLabel = null,
    string? CategoryIcon = null,
    string? CategoryColor = null) : IRequest<Result<LessonAdminReadModel>>, IStagedCommand;
