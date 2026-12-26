using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Lessons.Application.Abstractions.Common;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using FoodDiary.Results;

namespace FoodDiary.Modules.Lessons.Application.Common;

internal static class LessonTitleAvailability {
    public static async Task<Result> CheckAsync(INutritionLessonWriteRepository repository, string title, string locale,
        CancellationToken cancellationToken) {
        IReadOnlyList<NutritionLesson> candidates = await repository.GetImportCandidatesAsync([], [title], cancellationToken);
        if (candidates.Count > INutritionLessonWriteRepository.MaxImportCandidates) {
            return Result.Failure(Errors.Validation.Invalid("title", "Too many lessons match this title."));
        }

        return candidates.Any(candidate => string.Equals(candidate.Locale, locale, StringComparison.Ordinal))
            ? Result.Failure(Errors.Validation.Invalid("title", "A lesson with this title already exists in this locale."))
            : Result.Success();
    }
}
