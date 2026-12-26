using System.Globalization;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Lessons.Application.Abstractions.Common;
using FoodDiary.Modules.Lessons.Contracts.Common;
using FoodDiary.Modules.Lessons.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using FoodDiary.Results;

namespace FoodDiary.Modules.Lessons.Application.Commands.ImportLessons;

// Resolve the entire batch against one snapshot before mutating any tracked lessons.
internal sealed class ImportPlan {
    private sealed record Change(NutritionLesson? Existing, NutritionLesson Incoming, bool? IsPublished);

    private readonly Dictionary<NutritionLessonId, Change> _changes = [];

    private ImportPlan(int count) => Rows = new NutritionLesson[count];

    public NutritionLesson[] Rows { get; }
    public IReadOnlyCollection<NutritionLessonId> Ids => _changes.Keys;
    public int CreatedCount { get; private set; }
    public int UpdatedCount { get; private set; }

    public static Result<ImportPlan> Resolve(IReadOnlyList<LessonAdministrationItem> items,
        NutritionLesson[] parsed, IReadOnlyList<NutritionLesson> candidates) {
        var plan = new ImportPlan(parsed.Length);
        var byId = candidates.ToDictionary(lesson => lesson.Id);
        ILookup<(string Locale, string Title), NutritionLesson> byTitle = candidates.ToLookup(lesson => (lesson.Locale, lesson.Title));
        ILookup<(string Locale, string Title), NutritionLessonId> incomingIds = parsed.Where((_, i) => items[i].Id.HasValue)
            .ToLookup(lesson => (lesson.Locale, lesson.Title), lesson => lesson.Id);
        var legacyIds = new Dictionary<(string Locale, string Title), NutritionLessonId>();

        // Bind explicit IDs first, including when a legacy copy precedes the exported row.
        foreach (int index in Enumerable.Range(0, parsed.Length).OrderByDescending(i => items[i].Id.HasValue)) {
            NutritionLesson incoming = parsed[index];
            NutritionLessonId target = incoming.Id;
            bool? publication = items[index].IsPublished;
            if (!items[index].Id.HasValue) {
                (string Locale, string Title) key = (incoming.Locale, incoming.Title);
                if (!legacyIds.TryGetValue(key, out target)) {
                    NutritionLessonId[] supplied = [.. incomingIds[key].Distinct()];
                    NutritionLesson[] matches = [.. byTitle[key]];
                    if (matches.Length > 1) {
                        matches = [.. matches.Where(item => SameContent(item, incoming)
                            && (!publication.HasValue || item.IsPublished == publication.Value))];
                        if (matches.Length != 1) {
                            return Ambiguous(index);
                        }
                    }

                    if (supplied.Length > 1 || (supplied.Length == 1 && matches.Length == 1 && supplied[0] != matches[0].Id)) {
                        return Ambiguous(index);
                    }

                    target = supplied.Length == 1 ? supplied[0] : matches.FirstOrDefault()?.Id ?? incoming.Id;
                    legacyIds.Add(key, target);
                }
            }

            if (plan._changes.TryGetValue(target, out Change? previous)) {
                if (!SameContent(incoming, previous.Incoming)
                    || (publication.HasValue && previous.IsPublished.HasValue && publication != previous.IsPublished)) {
                    return Ambiguous(index);
                }

                publication ??= previous.IsPublished;
            }

            NutritionLesson? existing = byId.GetValueOrDefault(target);
            NutritionLesson desired = previous?.Incoming ?? incoming;
            plan._changes[target] = new Change(existing, desired, publication);
            plan.Rows[index] = existing ?? desired;
        }

        return Result.Success(plan);
    }

    public async Task ApplyAsync(INutritionLessonWriteRepository repository, CancellationToken cancellationToken) {
        var additions = new List<NutritionLesson>();
        foreach (Change change in _changes.Values) {
            NutritionLesson incoming = change.Incoming;
            if (change.Existing is not { } existing) {
                incoming.SetPublication(change.IsPublished ?? true);
                additions.Add(incoming);
                continue;
            }

            bool publish = change.IsPublished ?? existing.IsPublished;
            if (SameContent(existing, incoming) && existing.IsPublished == publish) {
                continue;
            }

            existing.Update(incoming.Title, incoming.Content, incoming.Summary, incoming.Locale,
                incoming.Category, incoming.Difficulty, incoming.EstimatedReadMinutes, incoming.SortOrder);
            existing.SetPublication(publish);
            await repository.UpdateAsync(existing, cancellationToken);
            UpdatedCount++;
        }

        if (additions.Count > 0) {
            await repository.AddRangeAsync(additions, cancellationToken);
            CreatedCount = additions.Count;
        }
    }

    private static Result<ImportPlan> Ambiguous(int index) =>
        Result.Failure<ImportPlan>(Errors.Validation.Invalid(string.Create(CultureInfo.InvariantCulture, $"lessons[{index}]"),
            "Ambiguous title or conflicting versions of a lesson. Supply one version per lesson ID."));

    private static bool SameContent(NutritionLesson left, NutritionLesson right) =>
        string.Equals(left.Title, right.Title, StringComparison.Ordinal)
        && string.Equals(left.Content, right.Content, StringComparison.Ordinal)
        && string.Equals(left.Summary, right.Summary, StringComparison.Ordinal)
        && string.Equals(left.Locale, right.Locale, StringComparison.Ordinal)
        && left.Category == right.Category
        && left.Difficulty == right.Difficulty
        && left.EstimatedReadMinutes == right.EstimatedReadMinutes
        && left.SortOrder == right.SortOrder;
}
