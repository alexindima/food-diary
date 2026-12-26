using FoodDiary.Mediator;
using FoodDiary.Modules.Lessons.Application.Abstractions.Common;
using FoodDiary.Modules.Lessons.Application.Common;
using FoodDiary.Modules.Lessons.Contracts.Commands.UpdateLesson;
using FoodDiary.Modules.Lessons.Contracts.Models;
using FoodDiary.Modules.Lessons.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using FoodDiary.Results;

namespace FoodDiary.Modules.Lessons.Application.Commands.UpdateLesson;

public sealed class UpdateLessonCommandHandler(
    INutritionLessonWriteRepository repository,
    INutritionLessonReadRepository readRepository) : IRequestHandler<UpdateLessonCommand, Result<LessonAdminReadModel>> {
    public async Task<Result<LessonAdminReadModel>> Handle(UpdateLessonCommand request, CancellationToken cancellationToken) {
        Result<LessonCategoryMetadata> parsed = LessonCategoryMetadata.Parse(
            request.CategoryLabel, request.CategoryIcon, request.CategoryColor);
        if (parsed.IsFailure) {
            return Result.Failure<LessonAdminReadModel>(parsed.Error);
        }

        NutritionLesson? lesson = await repository.GetByIdTrackingAsync(request.LessonId, cancellationToken);
        if (lesson is null) {
            return Result.Failure<LessonAdminReadModel>(LessonErrors.NotFound(request.LessonId.Value));
        }

        string title = request.Title.Trim();
        string locale = request.Locale.Trim().ToLowerInvariant();
        if (!string.Equals(lesson.Title, title, StringComparison.Ordinal)
            || !string.Equals(lesson.Locale, locale, StringComparison.Ordinal)) {
            Result available = await LessonTitleAvailability.CheckAsync(repository, title, locale, cancellationToken);
            if (available.IsFailure) {
                return Result.Failure<LessonAdminReadModel>(available.Error);
            }
        }

        IReadOnlyDictionary<NutritionLessonId, int> completionCounts = await readRepository
            .GetCompletionCountsAsync([request.LessonId], cancellationToken);
        lesson.Update(request.Title, request.Content, request.Summary, request.Locale,
            request.Category, request.Difficulty, request.EstimatedReadMinutes, request.SortOrder);
        lesson.SetPublication(request.IsPublished);
        LessonCategoryMetadata metadata = parsed.Value;
        await repository.SetCategoryAsync(lesson.Category, lesson.Locale,
            metadata.Label, metadata.Icon, metadata.Color, cancellationToken);
        await repository.UpdateAsync(lesson, cancellationToken);
        return Result.Success(metadata.ToAdminReadModel(lesson, completionCounts.GetValueOrDefault(request.LessonId)));
    }
}
