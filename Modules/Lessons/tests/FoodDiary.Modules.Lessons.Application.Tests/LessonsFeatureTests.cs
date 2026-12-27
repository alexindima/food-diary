using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Lessons.Application.Mappings;
using FoodDiary.Modules.Lessons.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Results;
using FoodDiary.Modules.Lessons.Application.Abstractions.Common;
using FoodDiary.Modules.Lessons.Application.Abstractions.Models;
using FoodDiary.Modules.Lessons.Application.Commands.MarkLessonRead;

using FoodDiary.Modules.Lessons.Application.Models;
using FoodDiary.Modules.Lessons.Application.Queries.GetLessonById;
using FoodDiary.Modules.Lessons.Application.Queries.GetLessons;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Gamification.Contracts.Achievements.Common;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using NSubstitute.Core;

namespace FoodDiary.Modules.Lessons.Application.Tests;

[ExcludeFromCodeCoverage]
public class LessonsFeatureTests {
    [Fact]
    public async Task MarkLessonRead_WhenLessonExists_Succeeds() {
        var lesson = NutritionLesson.Create("Proteins", "Content", summary: null, "en",
            LessonCategory.Macronutrients, LessonDifficulty.Beginner, 5);
        INutritionLessonRepository repo = CreateLessonRepository(lesson, hasProgress: false, out Func<bool> wasProgressAdded);
        IAchievementEvaluationOutbox outbox = Substitute.For<IAchievementEvaluationOutbox>();
        var handler = new MarkLessonReadCommandHandler(repo, repo, new FixedDateTimeProvider(), Substitute.For<ICurrentUserAccessService>(), outbox, new InlineLessonProgressTransactionRunner());
        var userId = Guid.NewGuid();

        Result result = await handler.Handle(
            new MarkLessonReadCommand(userId, lesson.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(wasProgressAdded());
        await outbox.Received(1).EnqueueAsync(new UserId(userId), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task MarkLessonRead_WhenAlreadyRead_ReturnsSuccessWithoutDuplicate() {
        var lesson = NutritionLesson.Create("Proteins", "Content", summary: null, "en",
            LessonCategory.Macronutrients, LessonDifficulty.Beginner, 5);
        INutritionLessonRepository repo = CreateLessonRepository(lesson, hasProgress: true, out Func<bool> wasProgressAdded);
        IAchievementEvaluationOutbox outbox = Substitute.For<IAchievementEvaluationOutbox>();
        var handler = new MarkLessonReadCommandHandler(repo, repo, new FixedDateTimeProvider(), Substitute.For<ICurrentUserAccessService>(), outbox, new InlineLessonProgressTransactionRunner());

        Result result = await handler.Handle(
            new MarkLessonReadCommand(Guid.NewGuid(), lesson.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.False(wasProgressAdded());
        await outbox.DidNotReceive().EnqueueAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task MarkLessonRead_WhenLessonNotFound_ReturnsFailure() {
        INutritionLessonRepository repo = CreateLessonRepository(lesson: null, hasProgress: false);
        var handler = new MarkLessonReadCommandHandler(repo, repo, new FixedDateTimeProvider(), Substitute.For<ICurrentUserAccessService>(), Substitute.For<IAchievementEvaluationOutbox>(), new InlineLessonProgressTransactionRunner());

        Result result = await handler.Handle(
            new MarkLessonReadCommand(Guid.NewGuid(), Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NotFound", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task MarkLessonRead_WithEmptyLessonId_ReturnsValidationFailure() {
        INutritionLessonRepository repo = CreateLessonRepository(lesson: null, hasProgress: false);
        var handler = new MarkLessonReadCommandHandler(repo, repo, new FixedDateTimeProvider(), Substitute.For<ICurrentUserAccessService>(), Substitute.For<IAchievementEvaluationOutbox>(), new InlineLessonProgressTransactionRunner());

        Result result = await handler.Handle(
            new MarkLessonReadCommand(Guid.NewGuid(), Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("LessonId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task MarkLessonRead_WithNullUserId_ReturnsFailure() {
        var handler = new MarkLessonReadCommandHandler(
            CreateLessonRepository(lesson: null, hasProgress: false),
            CreateLessonRepository(lesson: null, hasProgress: false),
            new FixedDateTimeProvider(),
            Substitute.For<ICurrentUserAccessService>(),
            Substitute.For<IAchievementEvaluationOutbox>(), new InlineLessonProgressTransactionRunner());

        Result result = await handler.Handle(
            new MarkLessonReadCommand(UserId: null, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetLessons_WithLocaleAndCategory_ReturnsSortedLessonsWithReadFlags() {
        var userId = UserId.New();
        NutritionLesson firstLesson = CreateLesson("Second", "ru", LessonCategory.Macronutrients, sortOrder: 2);
        NutritionLesson secondLesson = CreateLesson("First", "ru", LessonCategory.Macronutrients, sortOrder: 1);
        NutritionLesson otherCategoryLesson = CreateLesson("Hydration", "ru", LessonCategory.Hydration, sortOrder: 0);
        var progress = UserLessonProgress.Create(userId, secondLesson.Id, DateTime.UtcNow);
        INutritionLessonRepository repository = CreateLessonRepository(
            [firstLesson, secondLesson, otherCategoryLesson],
            [progress],
            out List<(string Locale, LessonCategory? Category)> localeRequests);
        GetLessonsQueryHandler handler = CreateGetLessonsHandler(repository);

        Result<LessonPageModel> result = await handler.Handle(
            new GetLessonsQuery(userId.Value, " RU ", "macronutrients"), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Collection(
            result.Value.Items,
            item => {
                Assert.Equal(secondLesson.Id.Value, item.Id);
                Assert.Equal("First", item.Title);
                Assert.True(item.IsRead);
            },
            item => {
                Assert.Equal(firstLesson.Id.Value, item.Id);
                Assert.Equal("Second", item.Title);
                Assert.False(item.IsRead);
            });
        Assert.Equal([LessonCategory.Macronutrients.ToString(), LessonCategory.Hydration.ToString()], result.Value.AvailableCategories);
        Assert.Equal(("ru", LessonCategory.Macronutrients), localeRequests.Single());
    }

    [Fact]
    public async Task GetLessons_WhenLocalizedLessonsAreMissing_FallsBackToEnglish() {
        var userId = UserId.New();
        NutritionLesson englishLesson = CreateLesson("English", "en", LessonCategory.NutritionBasics);
        INutritionLessonRepository repository = CreateLessonRepository(
            [englishLesson],
            [],
            out List<(string Locale, LessonCategory? Category)> localeRequests);
        GetLessonsQueryHandler handler = CreateGetLessonsHandler(repository);

        Result<LessonPageModel> result = await handler.Handle(
            new GetLessonsQuery(userId.Value, "fr", Category: null), CancellationToken.None);

        ResultAssert.Success(result);
        LessonSummaryModel lesson = Assert.Single(result.Value.Items);
        Assert.Equal(englishLesson.Id.Value, lesson.Id);
        Assert.Equal([LessonCategory.NutritionBasics.ToString()], result.Value.AvailableCategories);
        Assert.Equal([("fr", null), ("en", null)], localeRequests);
    }

    [Fact]
    public async Task GetLessons_WithDynamicCategory_PreservesCategoryFilter() {
        INutritionLessonRepository repository = CreateLessonRepository(
            [],
            [],
            out List<(string Locale, LessonCategory? Category)> localeRequests);
        GetLessonsQueryHandler handler = CreateGetLessonsHandler(repository);

        Result<LessonPageModel> result = await handler.Handle(
            new GetLessonsQuery(Guid.NewGuid(), "en", "unknown"), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(result.Value.Items);
        Assert.Equal(("en", LessonCategory.Parse("unknown")), localeRequests.Single());
    }

    [Fact]
    public async Task GetLessons_WithNullUserId_ReturnsFailure() {
        GetLessonsQueryHandler handler = CreateGetLessonsHandler(CreateLessonRepository([], []));

        Result<LessonPageModel> result = await handler.Handle(
            new GetLessonsQuery(UserId: null, "en", Category: null), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetLessonById_WhenLessonExists_ReturnsDetailWithReadState() {
        var userId = UserId.New();
        NutritionLesson lesson = CreateLesson("Protein basics", "en", LessonCategory.Macronutrients);
        var progress = UserLessonProgress.Create(userId, lesson.Id, DateTime.UtcNow);
        GetLessonByIdQueryHandler handler = CreateGetLessonByIdHandler(CreateLessonRepository([lesson], [progress]));

        Result<LessonDetailModel> result = await handler.Handle(
            new GetLessonByIdQuery(userId.Value, lesson.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(lesson.Id.Value, result.Value.Id);
        Assert.Equal("Protein basics", result.Value.Title);
        Assert.True(result.Value.IsRead);
    }

    [Fact]
    public async Task GetLessonById_WhenLessonIsMissing_ReturnsNotFound() {
        GetLessonByIdQueryHandler handler = CreateGetLessonByIdHandler(CreateLessonRepository([], []));

        Result<LessonDetailModel> result = await handler.Handle(
            new GetLessonByIdQuery(Guid.NewGuid(), Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NotFound", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetLessonById_WithEmptyLessonId_ReturnsValidationFailure() {
        GetLessonByIdQueryHandler handler = CreateGetLessonByIdHandler(CreateLessonRepository([], []));

        Result<LessonDetailModel> result = await handler.Handle(
            new GetLessonByIdQuery(Guid.NewGuid(), Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("LessonId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task GetLessonById_WithNullUserId_ReturnsFailure() {
        GetLessonByIdQueryHandler handler = CreateGetLessonByIdHandler(CreateLessonRepository([], []));

        Result<LessonDetailModel> result = await handler.Handle(
            new GetLessonByIdQuery(UserId: null, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public void LessonMappings_ToSummaryModel_MapsReadState() {
        NutritionLesson lesson = CreateLesson("Protein basics", "en", LessonCategory.Macronutrients);

        LessonSummaryModel model = lesson.ToSummaryModel(new HashSet<NutritionLessonId> { lesson.Id });

        Assert.Equal(lesson.Id.Value, model.Id);
        Assert.Equal("Protein basics", model.Title);
        Assert.Equal("Macronutrients", model.Category);
        Assert.Equal("Beginner", model.Difficulty);
        Assert.True(model.IsRead);
    }

    [Fact]
    public void LessonMappings_ToDetailModel_MapsContentAndReadState() {
        var lesson = NutritionLesson.Create(
            "Protein basics",
            "Detailed content",
            "Summary",
            "en",
            LessonCategory.Macronutrients,
            LessonDifficulty.Intermediate,
            7);

        LessonDetailModel model = lesson.ToDetailModel(isRead: false);

        Assert.Equal(lesson.Id.Value, model.Id);
        Assert.Equal("Detailed content", model.Content);
        Assert.Equal("Summary", model.Summary);
        Assert.Equal("Intermediate", model.Difficulty);
        Assert.False(model.IsRead);
    }

    private static NutritionLesson CreateLesson(
        string title,
        string locale,
        LessonCategory category,
        int sortOrder = 0) =>
        NutritionLesson.Create(title, "Content", $"{title} summary", locale, category, LessonDifficulty.Beginner, 5, sortOrder);

    private static INutritionLessonRepository CreateLessonRepository(
        NutritionLesson? lesson,
        bool hasProgress) =>
        CreateLessonRepository(lesson, hasProgress, out _);

    private static INutritionLessonRepository CreateLessonRepository(
        NutritionLesson? lesson,
        bool hasProgress,
        out Func<bool> wasProgressAdded) =>
        CreateLessonRepository(lesson is null ? [] : [lesson], [], hasProgress, out wasProgressAdded, out _);

    private static INutritionLessonRepository CreateLessonRepository(
        IReadOnlyCollection<NutritionLesson> lessons,
        IReadOnlyCollection<UserLessonProgress> progress) =>
        CreateLessonRepository(lessons, progress, hasProgress: false, out _, out _);

    private static INutritionLessonRepository CreateLessonRepository(
        IReadOnlyCollection<NutritionLesson> lessons,
        IReadOnlyCollection<UserLessonProgress> progress,
        out List<(string Locale, LessonCategory? Category)> localeRequests) =>
        CreateLessonRepository(lessons, progress, hasProgress: false, out _, out localeRequests);

    private static INutritionLessonRepository CreateLessonRepository(
        IReadOnlyCollection<NutritionLesson> lessons,
        IReadOnlyCollection<UserLessonProgress> progress,
        bool hasProgress,
        out Func<bool> wasProgressAdded,
        out List<(string Locale, LessonCategory? Category)> localeRequests) {
        List<NutritionLesson> storedLessons = [.. lessons];
        List<UserLessonProgress> storedProgress = [.. progress];
        bool progressAdded = false;
        List<(string Locale, LessonCategory? Category)> capturedLocaleRequests = [];

        INutritionLessonRepository repository = Substitute.For<INutritionLessonRepository>();
        ConfigureLessonLookups(repository, storedLessons);
        ConfigureProgressLookups(repository, storedProgress, hasProgress);
        ConfigureLocaleLookups(repository, storedLessons, storedProgress, capturedLocaleRequests);
        repository
            .AddProgressAsync(Arg.Do<UserLessonProgress>(item => {
                progressAdded = true;
                storedProgress.Add(item);
            }), Arg.Any<CancellationToken>())
            .Returns(call => Task.FromResult(call.Arg<UserLessonProgress>()!));

        wasProgressAdded = () => progressAdded;
        localeRequests = capturedLocaleRequests;
        return repository;
    }

    private static void ConfigureLessonLookups(
        INutritionLessonRepository repository,
        IReadOnlyCollection<NutritionLesson> storedLessons) {
        repository
            .GetByIdAsync(Arg.Any<NutritionLessonId>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                NutritionLessonId id = call.Arg<NutritionLessonId>();
                return Task.FromResult(storedLessons.FirstOrDefault(lesson => lesson.Id == id));
            });
        repository
            .GetDetailReadModelByIdAsync(Arg.Any<NutritionLessonId>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                NutritionLessonId id = call.Arg<NutritionLessonId>();
                return Task.FromResult(storedLessons
                    .Where(lesson => lesson.Id == id)
                    .Select(ToDetailReadModel)
                    .FirstOrDefault());
            });
    }

    private static void ConfigureProgressLookups(
        INutritionLessonRepository repository,
        IReadOnlyCollection<UserLessonProgress> storedProgress,
        bool hasProgress) {
        repository
            .GetUserProgressForLessonAsync(
                Arg.Any<UserId>(),
                Arg.Any<NutritionLessonId>(),
                Arg.Any<CancellationToken>())
            .Returns(call => {
                UserId userId = call.ArgAt<UserId>(0);
                NutritionLessonId lessonId = call.ArgAt<NutritionLessonId>(1);
                UserLessonProgress? foundProgress = hasProgress
                    ? UserLessonProgress.Create(userId, lessonId, DateTime.UtcNow)
                    : storedProgress.FirstOrDefault(progress => progress.UserId == userId && progress.LessonId == lessonId);

                return Task.FromResult(foundProgress);
            });
        repository
            .GetUserProgressAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                UserId userId = call.Arg<UserId>();
                IReadOnlyList<UserLessonProgress> matchingProgress = storedProgress
                    .Where(item => item.UserId == userId)
                    .ToList();

                return Task.FromResult(matchingProgress);
            });
        ConfigureReadLessonLookups(repository, storedProgress, hasProgress);
    }

    private static void ConfigureReadLessonLookups(
        INutritionLessonRepository repository,
        IReadOnlyCollection<UserLessonProgress> storedProgress,
        bool hasProgress) {
        repository
            .GetReadLessonIdsAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => ResolveReadLessonIds(call, storedProgress));
        ((INutritionLessonReadModelRepository)repository)
            .GetReadLessonIdsAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => ResolveReadLessonIds(call, storedProgress));
        repository
            .IsLessonReadAsync(
                Arg.Any<UserId>(),
                Arg.Any<NutritionLessonId>(),
                Arg.Any<CancellationToken>())
            .Returns(call => ResolveIsLessonRead(call, storedProgress, hasProgress));
        ((INutritionLessonReadModelRepository)repository)
            .IsLessonReadAsync(
                Arg.Any<UserId>(),
                Arg.Any<NutritionLessonId>(),
                Arg.Any<CancellationToken>())
            .Returns(call => ResolveIsLessonRead(call, storedProgress, hasProgress));
    }

    private static Task<IReadOnlyList<Guid>> ResolveReadLessonIds(
        CallInfo call,
        IReadOnlyCollection<UserLessonProgress> storedProgress) {
        UserId userId = call.Arg<UserId>();
        IReadOnlyList<Guid> readLessonIds = storedProgress
            .Where(item => item.UserId == userId)
            .Select(item => item.LessonId.Value)
            .ToList();

        return Task.FromResult(readLessonIds);
    }

    private static Task<bool> ResolveIsLessonRead(
        CallInfo call,
        IReadOnlyCollection<UserLessonProgress> storedProgress,
        bool hasProgress) {
        UserId userId = call.ArgAt<UserId>(0);
        NutritionLessonId lessonId = call.ArgAt<NutritionLessonId>(1);
        bool isRead = hasProgress ||
            storedProgress.Any(progress => progress.UserId == userId && progress.LessonId == lessonId);

        return Task.FromResult(isRead);
    }

    private static void ConfigureLocaleLookups(
        INutritionLessonRepository repository,
        IReadOnlyCollection<NutritionLesson> storedLessons,
        IReadOnlyCollection<UserLessonProgress> storedProgress,
        List<(string Locale, LessonCategory? Category)> capturedLocaleRequests) {
        repository
            .GetByLocaleAsync(Arg.Any<string>(), Arg.Any<LessonCategory?>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                string locale = call.ArgAt<string>(0);
                LessonCategory? category = call.ArgAt<LessonCategory?>(1);
                capturedLocaleRequests.Add((locale, category));
                IReadOnlyList<NutritionLesson> matchingLessons = storedLessons
                    .Where(lesson => string.Equals(lesson.Locale, locale, StringComparison.OrdinalIgnoreCase))
                    .Where(lesson => !category.HasValue || lesson.Category == category.Value)
                    .ToList();

                return Task.FromResult(matchingLessons);
            });
        repository
            .GetSummaryReadModelsByLocaleAsync(Arg.Any<string>(), Arg.Any<LessonCategory?>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                string locale = call.ArgAt<string>(0);
                LessonCategory? category = call.ArgAt<LessonCategory?>(1);
                capturedLocaleRequests.Add((locale, category));
                IReadOnlyList<LessonSummaryReadModel> matchingLessons = storedLessons
                    .Where(lesson => string.Equals(lesson.Locale, locale, StringComparison.OrdinalIgnoreCase))
                    .Where(lesson => !category.HasValue || lesson.Category == category.Value)
                    .Select(ToSummaryReadModel)
                    .ToList();

                return Task.FromResult(matchingLessons);
            });
        repository
            .GetCatalogPageAsync(Arg.Any<LessonCatalogRequest>(), Arg.Any<CancellationToken>())
            .Returns(call => ResolveSummaryPage(call.Arg<LessonCatalogRequest>(), storedLessons, storedProgress, capturedLocaleRequests));
    }

    private static Task<LessonSummaryPageReadModel> ResolveSummaryPage(
        LessonCatalogRequest request,
        IReadOnlyCollection<NutritionLesson> storedLessons,
        IReadOnlyCollection<UserLessonProgress> storedProgress,
        List<(string Locale, LessonCategory? Category)> capturedLocaleRequests) {
        string locale = request.Locale;
        LessonCategory? category = request.Category;
        LessonDifficulty? difficulty = request.Difficulty;
        string? search = request.Search;
        var read = storedProgress.Where(p => p.UserId == request.UserId).Select(p => p.LessonId).ToHashSet();
        capturedLocaleRequests.Add((locale, category));
        var localeLessons = storedLessons
            .Where(lesson => string.Equals(lesson.Locale, locale, StringComparison.OrdinalIgnoreCase))
            .ToList();
        var filteredLessons = localeLessons
            .Where(lesson => !category.HasValue || lesson.Category == category.Value)
            .Where(lesson => !difficulty.HasValue || lesson.Difficulty == difficulty.Value)
            .Where(lesson => string.IsNullOrWhiteSpace(search) || $"{lesson.Title} {lesson.Summary}".Contains(search, StringComparison.OrdinalIgnoreCase))
            .OrderBy(lesson => lesson.Category)
            .ThenBy(lesson => lesson.SortOrder)
            .ToList();
        IReadOnlyList<LessonSummaryReadModel> items = [.. filteredLessons.Skip(request.Skip).Take(request.Take)
            .Select(lesson => ToSummaryReadModel(lesson) with { IsRead = read.Contains(lesson.Id) })];

        IReadOnlyList<string> availableCategories = [.. localeLessons
            .Select(lesson => lesson.Category)
            .Distinct()
            .Order()
            .Select(category => category.ToString())];
        return Task.FromResult(new LessonSummaryPageReadModel(items, filteredLessons.Count, localeLessons.Count, availableCategories));
    }

    private static LessonSummaryReadModel ToSummaryReadModel(NutritionLesson lesson) =>
        new(
            lesson.Id.Value,
            lesson.Title,
            lesson.Summary,
            lesson.Category.ToString(),
            lesson.Difficulty.ToString(),
            lesson.EstimatedReadMinutes,
            lesson.SortOrder);

    private static LessonDetailReadModel ToDetailReadModel(NutritionLesson lesson) =>
        new(
            lesson.Id.Value,
            lesson.Title,
            lesson.Content,
            lesson.Summary,
            lesson.Category.ToString(),
            lesson.Difficulty.ToString(),
            lesson.EstimatedReadMinutes);

    private static GetLessonsQueryHandler CreateGetLessonsHandler(
        INutritionLessonRepository repository) =>
        new(repository, Substitute.For<ICurrentUserAccessService>(), new InlineSnapshots());

    private sealed class InlineSnapshots : IReadSnapshotExecutor {
        public Task<T> ExecuteAsync<T>(ReadSnapshotBudget budget, Func<CancellationToken, Task<T>> operation,
            CancellationToken cancellationToken = default) => operation(cancellationToken);
    }

    private static GetLessonByIdQueryHandler CreateGetLessonByIdHandler(
        INutritionLessonRepository repository) =>
        new(repository, Substitute.For<ICurrentUserAccessService>());

    [ExcludeFromCodeCoverage]
    private sealed class FixedDateTimeProvider : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(new(2026, 4, 6, 12, 0, 0, DateTimeKind.Utc));
    }
    [ExcludeFromCodeCoverage]
    private sealed class InlineLessonProgressTransactionRunner : ILessonProgressTransactionRunner {
        public Task<T> ExecuteSerializedAsync<T>(UserId userId, NutritionLessonId lessonId,
            Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default) => operation(cancellationToken);
    }
}
