using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Lessons.Application.Mappings;
using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Modules.Lessons.Application.Abstractions.Common;
using FoodDiary.Modules.Lessons.Application.Abstractions.Models;
using FoodDiary.Modules.Lessons.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Lessons.Application.Queries.GetLessons;

public sealed class GetLessonsQueryHandler(
    INutritionLessonReadModelRepository readModelRepository,
    ICurrentUserAccessService currentUserAccessService,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetLessonsQuery, Result<LessonPageModel>> {
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(10), MaximumQueries: 12);

    public Task<Result<LessonPageModel>> Handle(GetLessonsQuery query, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(SnapshotBudget, token => ReadSnapshotAsync(query, token), cancellationToken);

    private async Task<Result<LessonPageModel>> ReadSnapshotAsync(
        GetLessonsQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<LessonPageModel>(userIdResult);
        }

        int page = PaginationPolicy.NormalizePage(query.Page);
        int pageSize = PaginationPolicy.NormalizePageSize(query.PageSize);
        var request = new LessonCatalogRequest(
            string.IsNullOrWhiteSpace(query.Locale) ? "en" : query.Locale.Trim().ToLowerInvariant(),
            LessonCategory.TryParse(query.Category, out LessonCategory category) ? category : null,
            ParseOptional<LessonDifficulty>(query.Difficulty),
            query.Search,
            ParseOptional<LessonSortOption>(query.Sort) ?? LessonSortOption.Recommended,
            (page - 1) * pageSize,
            pageSize,
            userIdResult.Value,
            query.UnreadOnly,
            query.SeparateNext);

        LessonSummaryPageReadModel result = await readModelRepository.GetCatalogPageAsync(request, cancellationToken);
        if (result.TotalLessonCount == 0 && !string.Equals(request.Locale, "en", StringComparison.Ordinal)) {
            result = await readModelRepository.GetCatalogPageAsync(request with { Locale = "en" }, cancellationToken);
        }

        return Result.Success(new LessonPageModel(
            result.Items.Select(lesson => lesson.ToSummaryModel()).ToList(),
            page,
            pageSize,
            result.TotalCount,
            (int)Math.Ceiling(result.TotalCount / (double)pageSize),
            result.TotalLessonCount,
            result.CategoryProgress.Sum(item => item.ReadCount),
            result.AvailableCategories) {
            CategoryProgress = result.CategoryProgress.Select(item => new LessonCategoryProgressModel(
                item.Category, item.Label, item.Icon, item.Color, item.TotalCount, item.ReadCount)).ToList(),
            NextLesson = result.NextLesson?.ToSummaryModel(),
        });
    }

    private static TEnum? ParseOptional<TEnum>(string? value)
        where TEnum : struct, Enum =>
        !string.IsNullOrWhiteSpace(value) && SharedEnumValueParser.TryParse(value, out TEnum parsed)
            ? parsed
            : null;
}
