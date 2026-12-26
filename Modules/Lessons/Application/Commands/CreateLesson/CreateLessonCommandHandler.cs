using FoodDiary.Mediator;
using FoodDiary.Modules.Lessons.Application.Abstractions.Common;
using FoodDiary.Modules.Lessons.Application.Common;
using FoodDiary.Modules.Lessons.Contracts.Commands.CreateLesson;
using FoodDiary.Modules.Lessons.Contracts.Models;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using FoodDiary.Results;

namespace FoodDiary.Modules.Lessons.Application.Commands.CreateLesson;

public sealed class CreateLessonCommandHandler(INutritionLessonWriteRepository repository)
    : IRequestHandler<CreateLessonCommand, Result<LessonAdminReadModel>> {
    public async Task<Result<LessonAdminReadModel>> Handle(CreateLessonCommand request, CancellationToken cancellationToken) {
        Result<LessonCategoryMetadata> parsed = LessonCategoryMetadata.Parse(
            request.CategoryLabel, request.CategoryIcon, request.CategoryColor);
        if (parsed.IsFailure) {
            return Result.Failure<LessonAdminReadModel>(parsed.Error);
        }

        var lesson = NutritionLesson.Create(request.Title, request.Content, request.Summary,
            request.Locale, request.Category, request.Difficulty, request.EstimatedReadMinutes, request.SortOrder);
        lesson.SetPublication(request.IsPublished);
        Result available = await LessonTitleAvailability.CheckAsync(repository, lesson.Title, lesson.Locale, cancellationToken);
        if (available.IsFailure) {
            return Result.Failure<LessonAdminReadModel>(available.Error);
        }

        LessonCategoryMetadata metadata = parsed.Value;
        await repository.SetCategoryAsync(lesson.Category, lesson.Locale,
            metadata.Label, metadata.Icon, metadata.Color, cancellationToken);
        await repository.AddAsync(lesson, cancellationToken);
        return Result.Success(metadata.ToAdminReadModel(lesson));
    }
}
