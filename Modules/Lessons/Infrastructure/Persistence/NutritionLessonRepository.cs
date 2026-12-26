using FoodDiary.Modules.Lessons.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Modules.Lessons.Application.Abstractions.Common;
using FoodDiary.Modules.Lessons.Application.Abstractions.Models;
using FoodDiary.Modules.Lessons.Contracts.Models;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;

namespace FoodDiary.Modules.Lessons.Infrastructure.Persistence;

public sealed class NutritionLessonRepository(
    DbSet<NutritionLesson> lessonSet,
    DbSet<UserLessonProgress> progressSet,
    DbSet<LessonCategoryDefinition> categories,
    DatabaseFacade database) : INutritionLessonRepository {
    private const string LikeEscapeCharacter = "\\";
    public async Task<IReadOnlyList<NutritionLesson>> GetByLocaleAsync(
        string locale,
        LessonCategory? category = null,
        CancellationToken cancellationToken = default) {
        IQueryable<NutritionLesson> query = lessonSet
            .AsNoTracking()
            .Where(l => l.Locale == locale && l.IsPublished);

        if (category.HasValue) {
            query = query.Where(l => l.Category == category.Value);
        }

        return await query
            .OrderBy(l => l.Category)
            .ThenBy(l => l.SortOrder)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<LessonSummaryReadModel>> GetSummaryReadModelsByLocaleAsync(
        string locale,
        LessonCategory? category = null,
        CancellationToken cancellationToken = default) {
        IQueryable<NutritionLesson> query = lessonSet
            .AsNoTracking()
            .Where(l => l.Locale == locale && l.IsPublished);

        if (category.HasValue) {
            query = query.Where(l => l.Category == category.Value);
        }

        return await query
            .OrderBy(l => l.Category)
            .ThenBy(l => l.SortOrder)
            .Select(l => new LessonSummaryReadModel(
                l.Id.Value,
                l.Title,
                l.Summary,
                l.Category.ToString(),
                l.Difficulty.ToString(),
                l.EstimatedReadMinutes,
                l.SortOrder))
            .ToListAsync(cancellationToken);
    }

    public Task<LessonSummaryPageReadModel> GetSummaryPageByLocaleAsync(
        string locale,
        LessonCategory? category,
        LessonDifficulty? difficulty,
        string? search,
        LessonSortOption sort,
        int skip,
        int take,
        CancellationToken cancellationToken = default) =>
        GetCatalogPageAsync(new LessonCatalogRequest(locale, category, difficulty, search, sort, skip, take,
            UserId.Empty, UnreadOnly: false, SeparateNext: false), cancellationToken);

    public async Task<LessonSummaryPageReadModel> GetCatalogPageAsync(
        LessonCatalogRequest request,
        CancellationToken cancellationToken = default) {
        IQueryable<NutritionLesson> published = lessonSet.AsNoTracking()
            .Where(lesson => lesson.Locale == request.Locale && lesson.IsPublished);
        IQueryable<UserLessonProgress> reads = progressSet.AsNoTracking().Where(p => p.UserId == request.UserId);
        IReadOnlyList<LessonCategoryProgressReadModel> progress = await GetCategoryProgressAsync(published, reads, cancellationToken);
        if (progress.Count == 0) {
            return new LessonSummaryPageReadModel([], 0, 0, []);
        }

        IQueryable<NutritionLesson> filtered = Filter(published, request);
        IQueryable<NutritionLesson> unread = filtered.Where(lesson => !reads.Any(read => read.LessonId == lesson.Id));
        LessonSummaryReadModel? next = request.SeparateNext
            ? await Summaries(Order(unread, request.Sort), reads).FirstOrDefaultAsync(cancellationToken)
            : null;

        IQueryable<NutritionLesson> listed = request.UnreadOnly ? unread : filtered;
        if (next is not null) {
            var nextId = new NutritionLessonId(next.Id);
            listed = listed.Where(lesson => lesson.Id != nextId);
        }

        int count = await listed.CountAsync(cancellationToken);
        IQueryable<NutritionLesson> page = Order(listed, request.Sort).Skip(request.Skip).Take(request.Take);
        List<LessonSummaryReadModel> items = await Summaries(page, reads).ToListAsync(cancellationToken);
        return new LessonSummaryPageReadModel(items, count, progress.Sum(item => item.TotalCount),
            [.. progress.Select(item => item.Category)]) {
            CategoryProgress = progress,
            NextLesson = next,
        };
    }

    private async Task<IReadOnlyList<LessonCategoryProgressReadModel>> GetCategoryProgressAsync(
        IQueryable<NutritionLesson> published,
        IQueryable<UserLessonProgress> reads,
        CancellationToken cancellationToken) {
        var counts = await (
            from lesson in published
            join read in reads on lesson.Id equals read.LessonId into matches
            from read in matches.DefaultIfEmpty()
            join definition in categories.AsNoTracking()
                on new { lesson.Locale, lesson.Category } equals new { definition.Locale, definition.Category } into definitions
            from definition in definitions.DefaultIfEmpty()
            group read by new { lesson.Locale, lesson.Category, definition.Label, definition.Icon, definition.Color } into grouped
            select new {
                grouped.Key,
                Total = grouped.Count(),
                Read = grouped.Count(read => read != null),
            }).ToListAsync(cancellationToken);

        return [.. counts.OrderBy(item => item.Key.Category).Select(item => LessonCategoryProgressReadModel.Create(
            item.Key.Category, item.Key.Locale, item.Key.Label, item.Key.Icon, item.Key.Color, item.Total, item.Read))];
    }

    private static IQueryable<NutritionLesson> Filter(IQueryable<NutritionLesson> query, LessonCatalogRequest request) {
        if (request.Category.HasValue) {
            query = query.Where(lesson => lesson.Category == request.Category.Value);
        }

        if (request.Difficulty.HasValue) {
            query = query.Where(lesson => lesson.Difficulty == request.Difficulty.Value);
        }

        if (!string.IsNullOrWhiteSpace(request.Search)) {
            string pattern = $"%{EscapeLikePattern(request.Search.Trim())}%";
            query = query.Where(lesson =>
                EF.Functions.ILike(lesson.Title, pattern, LikeEscapeCharacter) ||
                EF.Functions.ILike(lesson.Summary ?? string.Empty, pattern, LikeEscapeCharacter));
        }

        return query;
    }

    private static IOrderedQueryable<NutritionLesson> Order(IQueryable<NutritionLesson> query, LessonSortOption sort) =>
        (sort == LessonSortOption.Shortest
            ? query.OrderBy(lesson => lesson.EstimatedReadMinutes).ThenBy(lesson => lesson.SortOrder)
            : query.OrderBy(lesson => lesson.SortOrder))
        .ThenBy(lesson => lesson.Category)
        .ThenBy(lesson => lesson.Id);

    private static IQueryable<LessonSummaryReadModel> Summaries(
        IQueryable<NutritionLesson> query,
        IQueryable<UserLessonProgress> reads) =>
        query.Select(lesson => new LessonSummaryReadModel(
            lesson.Id.Value, lesson.Title, lesson.Summary, lesson.Category.ToString(), lesson.Difficulty.ToString(),
            lesson.EstimatedReadMinutes, lesson.SortOrder, reads.Any(read => read.LessonId == lesson.Id)));

    public Task<int> CountReadLessonsByLocaleAsync(
        UserId userId,
        string locale,
        CancellationToken cancellationToken = default) =>
        progressSet
            .AsNoTracking()
            .CountAsync(progress => progress.UserId == userId && progress.Lesson.Locale == locale && progress.Lesson.IsPublished, cancellationToken);

    public async Task<IReadOnlyList<NutritionLesson>> GetAllAsync(
        CancellationToken cancellationToken = default) {
        return await lessonSet
            .AsNoTracking()
            .OrderBy(l => l.Locale)
            .ThenBy(l => l.Category)
            .ThenBy(l => l.SortOrder)
            .ThenBy(l => l.CreatedOnUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyDictionary<NutritionLessonId, int>> GetCompletionCountsAsync(
        IReadOnlyCollection<NutritionLessonId> lessonIds,
        CancellationToken cancellationToken = default) {
        if (lessonIds.Count == 0) {
            return new Dictionary<NutritionLessonId, int>();
        }

        NutritionLessonId[] ids = [.. lessonIds];
        return await progressSet
            .AsNoTracking()
            .Where(progress => Enumerable.Contains(ids, progress.LessonId))
            .GroupBy(progress => progress.LessonId)
            .Select(group => new { LessonId = group.Key, CompletedCount = group.Count() })
            .ToDictionaryAsync(item => item.LessonId, item => item.CompletedCount, cancellationToken);
    }

    public async Task<IReadOnlyList<LessonAdminReadModel>> GetAdminReadModelsAsync(
        int page,
        int limit,
        CancellationToken cancellationToken = default) {
        return await lessonSet
            .AsNoTracking()
            .OrderBy(l => l.Locale)
            .ThenBy(l => l.Category)
            .ThenBy(l => l.SortOrder)
            .ThenBy(l => l.CreatedOnUtc)
            .ThenBy(l => l.Id)
            .Skip((page - 1) * limit)
            .Take(limit)
            .LeftJoin(categories.AsNoTracking(), l => new { l.Locale, l.Category }, c => new { c.Locale, c.Category },
                (l, definition) => new LessonAdminReadModel(
                l.Id.Value,
                l.Title,
                l.Content,
                l.Summary,
                l.Locale,
                l.Category.ToString(),
                l.Difficulty.ToString(),
                l.EstimatedReadMinutes,
                l.SortOrder,
                l.CreatedOnUtc,
                l.ModifiedOnUtc, l.IsPublished, progressSet.AsNoTracking().Count(progress => progress.LessonId == l.Id),
                definition == null ? null : definition.Label,
                definition == null ? null : definition.Icon,
                definition == null ? null : definition.Color))
            .ToListAsync(cancellationToken);
    }

    public async Task<NutritionLesson?> GetByIdAsync(
        NutritionLessonId id,
        CancellationToken cancellationToken = default) {
        return await lessonSet
            .AsNoTracking()
            .FirstOrDefaultAsync(l => l.Id == id && l.IsPublished, cancellationToken);
    }

    public async Task<LessonDetailReadModel?> GetDetailReadModelByIdAsync(
        NutritionLessonId id,
        CancellationToken cancellationToken = default) {
        return await lessonSet
            .AsNoTracking()
            .Where(l => l.Id == id && l.IsPublished)
            .LeftJoin(categories.AsNoTracking(), l => new { l.Locale, l.Category }, c => new { c.Locale, c.Category },
                (l, definition) => new LessonDetailReadModel(
                l.Id.Value,
                l.Title,
                l.Content,
                l.Summary,
                l.Category.ToString(),
                l.Difficulty.ToString(),
                l.EstimatedReadMinutes,
                definition == null ? null : definition.Label))
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<NutritionLesson>> GetImportCandidatesAsync(
        IReadOnlyCollection<NutritionLessonId> ids,
        IReadOnlyCollection<string> titles,
        CancellationToken cancellationToken = default) {
        await LockCatalogAsync(cancellationToken);
        NutritionLessonId[] requestedIds = [.. ids];
        string[] requestedTitles = [.. titles];
        return await lessonSet
            .Where(lesson => Enumerable.Contains(requestedIds, lesson.Id) || Enumerable.Contains(requestedTitles, lesson.Title))
            .OrderBy(lesson => lesson.Id)
            .Take(INutritionLessonWriteRepository.MaxImportCandidates + 1)
            .ToListAsync(cancellationToken);
    }

    public async Task SetCategoryAsync(
        LessonCategory category,
        string locale,
        string? label,
        string? icon,
        string? color,
        CancellationToken cancellationToken = default) {
        if (label is null && icon is null && color is null) {
            return;
        }

        await LockCatalogAsync(cancellationToken);
        string key = locale.Trim().ToLowerInvariant();
        LessonCategoryDefinition? definition = await categories.FindAsync([key, category], cancellationToken);
        if (definition is null) {
            definition = new LessonCategoryDefinition(category, key);
            categories.Add(definition);
        }

        definition.Apply(label, icon, color);
    }

    // Hold the same transaction-scoped lock for single edits and batch import, including absent keys.
    private async Task LockCatalogAsync(CancellationToken cancellationToken) {
        if (database.CurrentTransaction is not null && database.IsNpgsql()) {
            await database.ExecuteSqlRawAsync(
                "SELECT pg_advisory_xact_lock(hashtextextended('academy-catalog', 0))", cancellationToken);
        }
    }

    public async Task<NutritionLesson?> GetByIdTrackingAsync(
        NutritionLessonId id,
        CancellationToken cancellationToken = default) {
        await LockCatalogAsync(cancellationToken);
        return await lessonSet
            .FirstOrDefaultAsync(l => l.Id == id, cancellationToken);
    }

    public async Task<IReadOnlyList<UserLessonProgress>> GetUserProgressAsync(
        UserId userId,
        CancellationToken cancellationToken = default) {
        return await progressSet
            .AsNoTracking()
            .Where(p => p.UserId == userId)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Guid>> GetReadLessonIdsAsync(
        UserId userId,
        CancellationToken cancellationToken = default) {
        return await progressSet
            .AsNoTracking()
            .Where(p => p.UserId == userId)
            .Select(p => p.LessonId.Value)
            .ToListAsync(cancellationToken);
    }

    public async Task<UserLessonProgress?> GetUserProgressForLessonAsync(
        UserId userId,
        NutritionLessonId lessonId,
        CancellationToken cancellationToken = default) {
        return await progressSet
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.UserId == userId && p.LessonId == lessonId, cancellationToken);
    }

    public async Task<bool> IsLessonReadAsync(
        UserId userId,
        NutritionLessonId lessonId,
        CancellationToken cancellationToken = default) {
        return await progressSet
            .AsNoTracking()
            .AnyAsync(p => p.UserId == userId && p.LessonId == lessonId, cancellationToken);
    }

    public async Task<UserLessonProgress> AddProgressAsync(
        UserLessonProgress progress,
        CancellationToken cancellationToken = default) {
        await progressSet.AddAsync(progress, cancellationToken);
        return progress;
    }

    public async Task AddAsync(
        NutritionLesson lesson,
        CancellationToken cancellationToken = default) {
        await lessonSet.AddAsync(lesson, cancellationToken);
    }

    public async Task AddRangeAsync(
        IReadOnlyCollection<NutritionLesson> lessons,
        CancellationToken cancellationToken = default) {
        await lessonSet.AddRangeAsync(lessons, cancellationToken);
    }

    public Task UpdateAsync(
        NutritionLesson lesson,
        CancellationToken cancellationToken = default) {
        return Task.CompletedTask;
    }

    public Task DeleteAsync(
        NutritionLesson lesson,
        CancellationToken cancellationToken = default) {
        lessonSet.Remove(lesson);
        return Task.CompletedTask;
    }

    private static string EscapeLikePattern(string value) =>
        value.Replace(LikeEscapeCharacter, "\\\\", StringComparison.Ordinal)
            .Replace("%", "\\%", StringComparison.Ordinal)
            .Replace("_", "\\_", StringComparison.Ordinal);
}
