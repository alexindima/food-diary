using System.Globalization;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Mediator;
using FoodDiary.Modules.Lessons.Application.Abstractions.Common;
using FoodDiary.Modules.Lessons.Application.Common;
using FoodDiary.Modules.Lessons.Contracts.Commands.ImportLessons;
using FoodDiary.Modules.Lessons.Contracts.Common;
using FoodDiary.Modules.Lessons.Contracts.Models;
using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Modules.Lessons.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using FoodDiary.Results;

namespace FoodDiary.Modules.Lessons.Application.Commands.ImportLessons;

public sealed class ImportLessonsCommandHandler(
    INutritionLessonReadRepository readRepository,
    INutritionLessonWriteRepository repository) : IRequestHandler<ImportLessonsCommand, Result<LessonImportResult>> {
    public async Task<Result<LessonImportResult>> Handle(ImportLessonsCommand request, CancellationToken cancellationToken) {
        if (request.Items.Count is < 1 or > 100) {
            return Invalid("lessons", "Import between 1 and 100 lessons at a time.");
        }

        var categories = new Dictionary<(LessonCategory Category, string Locale), LessonCategoryMetadata>();
        var parsed = new NutritionLesson[request.Items.Count];
        for (int index = 0; index < request.Items.Count; index++) {
            LessonAdministrationItem item = request.Items[index];
            string field = Field(index);
            Result<LessonCategoryMetadata> metadata = LessonCategoryMetadata.Parse(
                item.CategoryLabel, item.CategoryIcon, item.CategoryColor, field + ".");
            if (metadata.IsFailure) {
                return Result.Failure<LessonImportResult>(metadata.Error);
            }

            try {
                parsed[index] = NutritionLesson.Create(item.Title, item.Content, item.Summary, item.Locale,
                    item.Category, item.Difficulty, item.EstimatedReadMinutes, item.SortOrder,
                    id: item.Id is Guid id ? new NutritionLessonId(id) : null);
            } catch (ArgumentException exception) {
                return Invalid(field, exception.Message);
            }

            (LessonCategory Category, string Locale) key = (item.Category, parsed[index].Locale);
            if (!categories.GetValueOrDefault(key).TryMerge(metadata.Value, out LessonCategoryMetadata merged)) {
                return Invalid(field + ".category", "Conflicting category settings for the same locale.");
            }
            categories[key] = merged;
        }

        NutritionLessonId[] ids = [.. parsed.Where((_, i) => request.Items[i].Id.HasValue).Select(lesson => lesson.Id).Distinct()];
        string[] titles = [.. parsed.Where((_, i) => !request.Items[i].Id.HasValue).Select(lesson => lesson.Title).Distinct(StringComparer.Ordinal)];
        IReadOnlyList<NutritionLesson> candidates = await repository.GetImportCandidatesAsync(ids, titles, cancellationToken);
        if (candidates.Count > INutritionLessonWriteRepository.MaxImportCandidates) {
            return Invalid("lessons", "Too many matching titles. Specify lesson IDs or import a smaller batch.");
        }

        Result<ImportPlan> result = ImportPlan.Resolve(request.Items, parsed, candidates);
        if (result.IsFailure) {
            return Result.Failure<LessonImportResult>(result.Error);
        }

        foreach (((LessonCategory Category, string Locale) key, LessonCategoryMetadata metadata) in categories) {
            await repository.SetCategoryAsync(key.Category, key.Locale, metadata.Label, metadata.Icon, metadata.Color, cancellationToken);
        }

        ImportPlan plan = result.Value;
        await plan.ApplyAsync(repository, cancellationToken);
        IReadOnlyDictionary<NutritionLessonId, int> counts = await readRepository
            .GetCompletionCountsAsync(plan.Ids, cancellationToken);
        LessonAdminReadModel[] snapshots = [.. plan.Rows.Select(lesson =>
            categories[(lesson.Category, lesson.Locale)].ToAdminReadModel(lesson, counts.GetValueOrDefault(lesson.Id)))];
        return Result.Success(new LessonImportResult(snapshots, plan.CreatedCount, plan.UpdatedCount,
            snapshots.Length - plan.CreatedCount - plan.UpdatedCount));
    }

    private static Result<LessonImportResult> Invalid(string field, string message) =>
        Result.Failure<LessonImportResult>(Errors.Validation.Invalid(field, message));

    private static string Field(int index) => string.Create(CultureInfo.InvariantCulture, $"lessons[{index}]");
}
