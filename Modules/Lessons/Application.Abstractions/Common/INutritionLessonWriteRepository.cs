using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Modules.Lessons.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;

namespace FoodDiary.Modules.Lessons.Application.Abstractions.Common;

public interface INutritionLessonWriteRepository : IWriteCapability {
    const int MaxImportCandidates = 300;

    Task<IReadOnlyList<NutritionLesson>> GetImportCandidatesAsync(
        IReadOnlyCollection<NutritionLessonId> ids,
        IReadOnlyCollection<string> titles,
        CancellationToken cancellationToken = default);

    Task SetCategoryAsync(
        LessonCategory category,
        string locale,
        string? label,
        string? icon,
        string? color,
        CancellationToken cancellationToken = default);

    Task<NutritionLesson?> GetByIdTrackingAsync(
        NutritionLessonId id,
        CancellationToken cancellationToken = default);

    Task<UserLessonProgress> AddProgressAsync(
        UserLessonProgress progress,
        CancellationToken cancellationToken = default);

    Task AddAsync(
        NutritionLesson lesson,
        CancellationToken cancellationToken = default);

    Task AddRangeAsync(
        IReadOnlyCollection<NutritionLesson> lessons,
        CancellationToken cancellationToken = default);

    Task UpdateAsync(
        NutritionLesson lesson,
        CancellationToken cancellationToken = default);

    Task DeleteAsync(
        NutritionLesson lesson,
        CancellationToken cancellationToken = default);
}
