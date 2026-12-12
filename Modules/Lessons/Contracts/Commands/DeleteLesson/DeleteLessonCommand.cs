using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Lessons.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Lessons.Contracts.Commands.DeleteLesson;

public sealed record DeleteLessonCommand(
    NutritionLessonId LessonId) : IRequest<Result>, IStagedCommand;
