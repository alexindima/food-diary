using FoodDiary.Modules.Lessons.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Testing;
using FoodDiary.Modules.Lessons.Application.Commands.CreateLesson;
using FoodDiary.Modules.Lessons.Application.Commands.DeleteLesson;
using FoodDiary.Modules.Lessons.Application.Commands.ImportLessons;
using FoodDiary.Modules.Lessons.Application.Commands.UpdateLesson;
using FoodDiary.Modules.Lessons.Application.Queries.GetLessonsForAdministration;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Commands.CreateAdminLesson;
using FoodDiary.Modules.Admin.Application.Commands.DeleteAdminLesson;
using FoodDiary.Modules.Admin.Application.Commands.ImportAdminLessons;
using FoodDiary.Modules.Admin.Application.Commands.UpdateAdminLesson;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminLessons;
using FoodDiary.Modules.Lessons.Application.Abstractions.Common;
using FoodDiary.Modules.Lessons.Application.Abstractions.Models;
using FoodDiary.Modules.Lessons.Contracts.Models;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.Admin.Application.Models;
using FluentValidation.Results;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
public class AdminLessonFeatureTests {
    [Fact]
    public async Task CreateAdminLessonHandler_WithValidData_ReturnsSuccess() {
        var repo = new InMemoryLessonRepository();
        var handler = new CreateAdminLessonCommandHandler(RequestTestSender.Create(new CreateLessonCommandHandler(repo), new UpdateLessonCommandHandler(repo, repo), new DeleteLessonCommandHandler(repo), new ImportLessonsCommandHandler(repo, repo)));

        Result<AdminLessonModel> result = await handler.Handle(
            new CreateAdminLessonCommand(
                Title: "Basics of Nutrition",
                Content: "<p>Content here</p>",
                Summary: "A short summary",
                Locale: "ru",
                Category: "NutritionBasics",
                Difficulty: "Beginner",
                EstimatedReadMinutes: 5,
                SortOrder: 1),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("Basics of Nutrition", result.Value.Title);
        Assert.Equal("<p>Content here</p>", result.Value.Content);
        Assert.Equal("A short summary", result.Value.Summary);
        Assert.Equal("ru", result.Value.Locale);
        Assert.Equal("NutritionBasics", result.Value.Category);
        Assert.Equal("Beginner", result.Value.Difficulty);
        Assert.Equal(5, result.Value.EstimatedReadMinutes);
        Assert.Equal(1, result.Value.SortOrder);
        Assert.Single(repo.Lessons);
    }

    [Fact]
    public async Task CreateAdminLessonHandler_WithInvalidCategory_ReturnsFailure() {
        var repo = new InMemoryLessonRepository();
        var handler = new CreateAdminLessonCommandHandler(RequestTestSender.Create(new CreateLessonCommandHandler(repo), new UpdateLessonCommandHandler(repo, repo), new DeleteLessonCommandHandler(repo), new ImportLessonsCommandHandler(repo, repo)));

        Result<AdminLessonModel> result = await handler.Handle(
            new CreateAdminLessonCommand(
                Title: "Title",
                Content: "Content",
                Summary: null,
                Locale: "en",
                Category: "Invalid/Category",
                Difficulty: "Beginner",
                EstimatedReadMinutes: 5,
                SortOrder: 0),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("category", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task CreateAdminLessonHandler_WithInvalidDifficulty_ReturnsFailure() {
        var repo = new InMemoryLessonRepository();
        var handler = new CreateAdminLessonCommandHandler(RequestTestSender.Create(new CreateLessonCommandHandler(repo), new UpdateLessonCommandHandler(repo, repo), new DeleteLessonCommandHandler(repo), new ImportLessonsCommandHandler(repo, repo)));

        Result<AdminLessonModel> result = await handler.Handle(
            new CreateAdminLessonCommand(
                Title: "Title",
                Content: "Content",
                Summary: null,
                Locale: "en",
                Category: "NutritionBasics",
                Difficulty: "Expert",
                EstimatedReadMinutes: 5,
                SortOrder: 0),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("difficulty", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task UpdateAdminLessonHandler_WithValidData_UpdatesLesson() {
        var lesson = NutritionLesson.Create("Old Title", "Old Content", summary: null, "en",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, 3);
        var repo = new InMemoryLessonRepository(lesson);
        var handler = new UpdateAdminLessonCommandHandler(RequestTestSender.Create(new CreateLessonCommandHandler(repo), new UpdateLessonCommandHandler(repo, repo), new DeleteLessonCommandHandler(repo), new ImportLessonsCommandHandler(repo, repo)));

        Result<AdminLessonModel> result = await handler.Handle(
            new UpdateAdminLessonCommand(
                Id: lesson.Id.Value,
                Title: "New Title",
                Content: "<p>New HTML Content</p>",
                Summary: "Updated summary",
                Locale: "ru",
                Category: "Macronutrients",
                Difficulty: "Intermediate",
                EstimatedReadMinutes: 10,
                SortOrder: 5,
                CategoryLabel: "Макронутриенты",
                CategoryIcon: "nutrition",
                CategoryColor: "teal"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("New Title", result.Value.Title);
        Assert.Equal("<p>New HTML Content</p>", result.Value.Content);
        Assert.Equal("Updated summary", result.Value.Summary);
        Assert.Equal("ru", result.Value.Locale);
        Assert.Equal("Macronutrients", result.Value.Category);
        Assert.Equal("Макронутриенты", result.Value.CategoryLabel);
        Assert.Equal("nutrition", result.Value.CategoryIcon);
        Assert.Equal("teal", result.Value.CategoryColor);
        Assert.Equal("Intermediate", result.Value.Difficulty);
        Assert.Equal(10, result.Value.EstimatedReadMinutes);
        Assert.Equal(5, result.Value.SortOrder);
    }

    [Fact]
    public async Task UpdateAdminLesson_RejectsRenamingToAnExistingTitleBeforeMutationAsync() {
        var first = NutritionLesson.Create("Original", "First", summary: null, "ru", LessonCategory.Hydration, LessonDifficulty.Beginner, 3);
        var second = NutritionLesson.Create("Taken", "Second", summary: null, "ru", LessonCategory.Hydration, LessonDifficulty.Beginner, 3);
        var repo = new InMemoryLessonRepository(first, second);
        var handler = new UpdateAdminLessonCommandHandler(RequestTestSender.Create(new UpdateLessonCommandHandler(repo, repo)));

        Result<AdminLessonModel> result = await handler.Handle(new UpdateAdminLessonCommand(
            first.Id.Value, " Taken ", "Edited", Summary: null, "RU", "Hydration", "Beginner", 3, 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Original", first.Title);
        Assert.Equal("First", first.Content);
    }

    [Fact]
    public async Task UpdateAdminLessonHandler_WhenLessonNotFound_ReturnsFailure() {
        var repo = new InMemoryLessonRepository();
        var handler = new UpdateAdminLessonCommandHandler(RequestTestSender.Create(new CreateLessonCommandHandler(repo), new UpdateLessonCommandHandler(repo, repo), new DeleteLessonCommandHandler(repo), new ImportLessonsCommandHandler(repo, repo)));

        Result<AdminLessonModel> result = await handler.Handle(
            new UpdateAdminLessonCommand(
                Id: Guid.NewGuid(),
                Title: "Title",
                Content: "Content",
                Summary: null,
                Locale: "en",
                Category: "NutritionBasics",
                Difficulty: "Beginner",
                EstimatedReadMinutes: 5,
                SortOrder: 0),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Lesson.NotFound", result.Error.Code);
    }

    [Fact]
    public async Task UpdateAdminLessonHandler_WithInvalidCategory_ReturnsFailure() {
        var lesson = NutritionLesson.Create("Title", "Content", summary: null, "en",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, 3);
        var repo = new InMemoryLessonRepository(lesson);
        var handler = new UpdateAdminLessonCommandHandler(RequestTestSender.Create(new CreateLessonCommandHandler(repo), new UpdateLessonCommandHandler(repo, repo), new DeleteLessonCommandHandler(repo), new ImportLessonsCommandHandler(repo, repo)));

        Result<AdminLessonModel> result = await handler.Handle(
            new UpdateAdminLessonCommand(
                Id: lesson.Id.Value,
                Title: "Title",
                Content: "Content",
                Summary: null,
                Locale: "en",
                Category: "Bad@Category",
                Difficulty: "Beginner",
                EstimatedReadMinutes: 5,
                SortOrder: 0),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task UpdateAdminLessonHandler_WithInvalidDifficulty_ReturnsFailure() {
        var lesson = NutritionLesson.Create("Title", "Content", summary: null, "en",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, 3);
        var repo = new InMemoryLessonRepository(lesson);
        var handler = new UpdateAdminLessonCommandHandler(RequestTestSender.Create(new CreateLessonCommandHandler(repo), new UpdateLessonCommandHandler(repo, repo), new DeleteLessonCommandHandler(repo), new ImportLessonsCommandHandler(repo, repo)));

        Result<AdminLessonModel> result = await handler.Handle(
            new UpdateAdminLessonCommand(
                Id: lesson.Id.Value,
                Title: "Title",
                Content: "Content",
                Summary: null,
                Locale: "en",
                Category: "NutritionBasics",
                Difficulty: "Expert",
                EstimatedReadMinutes: 5,
                SortOrder: 0),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("difficulty", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task DeleteAdminLessonHandler_WhenLessonExists_Succeeds() {
        var lesson = NutritionLesson.Create("Title", "Content", summary: null, "en",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, 3);
        var repo = new InMemoryLessonRepository(lesson);
        var handler = new DeleteAdminLessonCommandHandler(RequestTestSender.Create(new CreateLessonCommandHandler(repo), new UpdateLessonCommandHandler(repo, repo), new DeleteLessonCommandHandler(repo), new ImportLessonsCommandHandler(repo, repo)));

        Result result = await handler.Handle(
            new DeleteAdminLessonCommand(lesson.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(repo.Lessons);
    }

    [Fact]
    public async Task DeleteAdminLessonHandler_WhenLessonNotFound_ReturnsFailure() {
        var repo = new InMemoryLessonRepository();
        var handler = new DeleteAdminLessonCommandHandler(RequestTestSender.Create(new CreateLessonCommandHandler(repo), new UpdateLessonCommandHandler(repo, repo), new DeleteLessonCommandHandler(repo), new ImportLessonsCommandHandler(repo, repo)));

        Result result = await handler.Handle(
            new DeleteAdminLessonCommand(Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Lesson.NotFound", result.Error.Code);
    }

    [Fact]
    public async Task GetAdminLessonsHandler_ReturnsAllLessons() {
        var lesson1 = NutritionLesson.Create("Lesson 1", "Content 1", summary: null, "en",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, 3);
        var lesson2 = NutritionLesson.Create("Lesson 2", "Content 2", "Summary", "ru",
            LessonCategory.Macronutrients, LessonDifficulty.Advanced, 10);
        var repo = new InMemoryLessonRepository(lesson1, lesson2);
        GetAdminLessonsQueryHandler handler = new(RequestTestSender.Create(new GetLessonsForAdministrationQueryHandler(repo)));

        Result<IReadOnlyList<AdminLessonModel>> result = await handler.Handle(new GetAdminLessonsQuery(), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(2, result.Value.Count);
    }

    [Fact]
    public async Task GetAdminLessonsHandler_WhenEmpty_ReturnsEmptyList() {
        var repo = new InMemoryLessonRepository();
        GetAdminLessonsQueryHandler handler = new(RequestTestSender.Create(new GetLessonsForAdministrationQueryHandler(repo)));

        Result<IReadOnlyList<AdminLessonModel>> result = await handler.Handle(new GetAdminLessonsQuery(), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(result.Value);
    }

    [Fact]
    public async Task ImportAdminLessonsHandler_WithValidLessons_AddsAllAndReturnsModels() {
        var repo = new InMemoryLessonRepository();
        var handler = new ImportAdminLessonsCommandHandler(RequestTestSender.Create(new CreateLessonCommandHandler(repo), new UpdateLessonCommandHandler(repo, repo), new DeleteLessonCommandHandler(repo), new ImportLessonsCommandHandler(repo, repo)));

        Result<AdminLessonsImportModel> result = await handler.Handle(
            new ImportAdminLessonsCommand(
                Version: 1,
                Lessons: [
                    new ImportAdminLessonItem(" Intro ", " Content ", " Summary ", "EN", "NutritionBasics", "Beginner", 3, 2),
                    new ImportAdminLessonItem("Advanced", "Details", Summary: null, "ru", "Macronutrients", "Advanced", 8, 4),
                ]),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(2, result.Value.ImportedCount);
        Assert.Equal(2, result.Value.CreatedCount);
        Assert.Equal(2, repo.Lessons.Count);
        Assert.Equal("Intro", result.Value.Lessons[0].Title);
        Assert.Equal("en", result.Value.Lessons[0].Locale);
    }

    [Fact]
    public async Task ImportAdminLessonsHandler_WhenSamePayloadIsRetried_ReturnsOriginalLessonsWithoutDuplicates() {
        var repo = new InMemoryLessonRepository();
        var handler = new ImportAdminLessonsCommandHandler(RequestTestSender.Create(new CreateLessonCommandHandler(repo), new UpdateLessonCommandHandler(repo, repo), new DeleteLessonCommandHandler(repo), new ImportLessonsCommandHandler(repo, repo)));
        var command = new ImportAdminLessonsCommand(
            Version: 1,
            Lessons: [
                new ImportAdminLessonItem("Intro", "Content", "Summary", "en", "NutritionBasics", "Beginner", 3, 2),
            ]);

        Result<AdminLessonsImportModel> first = await handler.Handle(command, CancellationToken.None);
        Result<AdminLessonsImportModel> replay = await handler.Handle(command, CancellationToken.None);

        ResultAssert.Success(first);
        ResultAssert.Success(replay);
        Assert.Multiple(
            () => Assert.Single(repo.Lessons),
            () => Assert.Equal(first.Value.Lessons[0].Id, replay.Value.Lessons[0].Id),
            () => Assert.Equal(1, replay.Value.ImportedCount),
            () => Assert.Equal(1, first.Value.CreatedCount),
            () => Assert.Equal(0, replay.Value.CreatedCount),
            () => Assert.Equal(0, replay.Value.UpdatedCount),
            () => Assert.Equal(1, replay.Value.UnchangedCount));
    }

    [Fact]
    public async Task ImportAdminLessons_PreservesStableIdsAndSupportsCustomCategoriesAsync() {
        var repo = new InMemoryLessonRepository();
        var handler = new ImportAdminLessonsCommandHandler(RequestTestSender.Create(new ImportLessonsCommandHandler(repo, repo)));
        var id = Guid.NewGuid();
        var item = new ImportAdminLessonItem("First", "Text", Summary: null, "ru", "Sport-food", "Beginner", 3, 0,
            IsPublished: false, CategoryLabel: "Спорт", CategoryIcon: "run", CategoryColor: "green", Id: id);

        Result<AdminLessonsImportModel> first = await handler.Handle(new ImportAdminLessonsCommand(1, [item]), CancellationToken.None);
        Result<AdminLessonsImportModel> edited = await handler.Handle(new ImportAdminLessonsCommand(1,
            [item with { Title = "Second", Category = "SPORT-FOOD", IsPublished = null }]), CancellationToken.None);

        ResultAssert.Success(first);
        ResultAssert.Success(edited);
        Assert.Equal(1, edited.Value.UpdatedCount);
        Assert.Equal(0, edited.Value.CreatedCount);
        Assert.Equal(id, Assert.Single(repo.Lessons).Id.Value);
        AdminLessonModel lesson = Assert.Single(edited.Value.Lessons);
        Assert.Multiple(
            () => Assert.Equal("Second", lesson.Title),
            () => Assert.Equal("sport-food", lesson.Category),
            () => Assert.Equal("Спорт", lesson.CategoryLabel),
            () => Assert.Equal("run", lesson.CategoryIcon),
            () => Assert.Equal("green", lesson.CategoryColor),
            () => Assert.False(lesson.IsPublished));
    }

    [Fact]
    public async Task CreateAdminLesson_RejectsSameTitleOnlyWithinLocaleAsync() {
        var repo = new InMemoryLessonRepository();
        var handler = new CreateAdminLessonCommandHandler(RequestTestSender.Create(new CreateLessonCommandHandler(repo)));
        var command = new CreateAdminLessonCommand("Basics", "Content", Summary: null, "en", "Sports", "Beginner", 3, 0,
            CategoryLabel: "Physical activity", CategoryIcon: "directions_run", CategoryColor: "orange");

        Result<AdminLessonModel> created = await handler.Handle(command, CancellationToken.None);
        Result<AdminLessonModel> duplicate = await handler.Handle(command with { Title = " Basics ", Locale = "EN" }, CancellationToken.None);
        Result<AdminLessonModel> translated = await handler.Handle(command with { Locale = "ru" }, CancellationToken.None);

        ResultAssert.Success(created);
        Assert.Equal("Physical activity", created.Value.CategoryLabel);
        ResultAssert.Failure(duplicate);
        ResultAssert.Success(translated);
        Assert.Equal(2, repo.Lessons.Count);
    }

    [Fact]
    public async Task ImportAdminLessonsHandler_WithInvalidCategory_ReturnsIndexedValidationFailure() {
        var handler = new ImportAdminLessonsCommandHandler(CreateLessonAdministrationService());

        Result<AdminLessonsImportModel> result = await handler.Handle(
            new ImportAdminLessonsCommand(
                Version: 1,
                Lessons: [
                    new ImportAdminLessonItem("Title", "Content", Summary: null, "en", "!!!", "Beginner", 3, 0),
                ]),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("lessons[0].category", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ImportAdminLessonsHandler_WithInvalidDifficulty_ReturnsIndexedValidationFailure() {
        var handler = new ImportAdminLessonsCommandHandler(CreateLessonAdministrationService());

        Result<AdminLessonsImportModel> result = await handler.Handle(
            new ImportAdminLessonsCommand(
                Version: 1,
                Lessons: [
                    new ImportAdminLessonItem("Title", "Content", Summary: null, "en", "NutritionBasics", "Expert", 3, 0),
                ]),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("lessons[0].difficulty", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ImportAdminLessonsHandler_WithInvalidLessonState_ReturnsIndexedValidationFailure() {
        var handler = new ImportAdminLessonsCommandHandler(CreateLessonAdministrationService());

        Result<AdminLessonsImportModel> result = await handler.Handle(
            new ImportAdminLessonsCommand(
                Version: 1,
                Lessons: [
                    new ImportAdminLessonItem(" ", "Content", Summary: null, "en", "NutritionBasics", "Beginner", 3, 0),
                ]),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("lessons[0]", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task CreateAdminLessonValidator_WithEmptyTitle_HasError() {
        var validator = new CreateAdminLessonCommandValidator();

        ValidationResult result = await validator.ValidateAsync(
            new CreateAdminLessonCommand("", "Content", Summary: null, "en", "NutritionBasics", "Beginner", 5, 0));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => string.Equals(e.PropertyName, "Title", StringComparison.Ordinal));
    }

    [Fact]
    public async Task CreateAdminLessonValidator_WithEmptyContent_HasError() {
        var validator = new CreateAdminLessonCommandValidator();

        ValidationResult result = await validator.ValidateAsync(
            new CreateAdminLessonCommand("Title", "", Summary: null, "en", "NutritionBasics", "Beginner", 5, 0));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => string.Equals(e.PropertyName, "Content", StringComparison.Ordinal));
    }

    [Fact]
    public async Task CreateAdminLessonValidator_WithZeroReadMinutes_HasError() {
        var validator = new CreateAdminLessonCommandValidator();

        ValidationResult result = await validator.ValidateAsync(
            new CreateAdminLessonCommand("Title", "Content", Summary: null, "en", "NutritionBasics", "Beginner", 0, 0));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => string.Equals(e.PropertyName, "EstimatedReadMinutes", StringComparison.Ordinal));
    }

    [Fact]
    public async Task CreateAdminLessonValidator_WithValidData_Passes() {
        var validator = new CreateAdminLessonCommandValidator();

        ValidationResult result = await validator.ValidateAsync(
            new CreateAdminLessonCommand("Title", "Content", "Summary", "ru", "NutritionBasics", "Beginner", 5, 0));

        Assert.True(result.IsValid);
    }

    [Fact]
    public async Task UpdateAdminLessonValidator_WithEmptyId_HasError() {
        var validator = new UpdateAdminLessonCommandValidator();

        ValidationResult result = await validator.ValidateAsync(
            new UpdateAdminLessonCommand(Guid.Empty, "Title", "Content", Summary: null, "en", "NutritionBasics", "Beginner", 5, 0));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => string.Equals(e.PropertyName, "Id", StringComparison.Ordinal));
    }

    [Fact]
    public async Task UpdateAdminLessonValidator_WithValidData_Passes() {
        var validator = new UpdateAdminLessonCommandValidator();

        ValidationResult result = await validator.ValidateAsync(
            new UpdateAdminLessonCommand(Guid.NewGuid(), "Title", "Content", Summary: null, "en", "NutritionBasics", "Beginner", 5, 0));

        Assert.True(result.IsValid);
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryLessonRepository : INutritionLessonRepository {
        private readonly List<NutritionLesson> _lessons = [];

        public Task<IReadOnlyDictionary<NutritionLessonId, int>> GetCompletionCountsAsync(
            IReadOnlyCollection<NutritionLessonId> lessonIds,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<NutritionLessonId, int>>(new Dictionary<NutritionLessonId, int>());

        public IReadOnlyList<NutritionLesson> Lessons => _lessons;

        public InMemoryLessonRepository(params NutritionLesson[] lessons) {
            _lessons.AddRange(lessons);
        }

        public Task<IReadOnlyList<NutritionLesson>> GetAllAsync(CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<NutritionLesson>>(_lessons);

        public Task<IReadOnlyList<NutritionLesson>> GetImportCandidatesAsync(
            IReadOnlyCollection<NutritionLessonId> ids, IReadOnlyCollection<string> titles,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<NutritionLesson>>(
                [.. _lessons.Where(lesson => ids.Contains(lesson.Id) || titles.Contains(lesson.Title, StringComparer.Ordinal))]);

        public Task SetCategoryAsync(LessonCategory category, string locale, string? label, string? icon, string? color,
            CancellationToken cancellationToken = default) => Task.CompletedTask;

        public Task<NutritionLesson?> GetByIdAsync(NutritionLessonId id, CancellationToken cancellationToken = default) =>
            Task.FromResult(_lessons.FirstOrDefault(l => l.Id == id));

        public Task<NutritionLesson?> GetByIdTrackingAsync(NutritionLessonId id, CancellationToken cancellationToken = default) =>
            Task.FromResult(_lessons.FirstOrDefault(l => l.Id == id));

        public Task AddAsync(NutritionLesson lesson, CancellationToken cancellationToken = default) {
            _lessons.Add(lesson);
            return Task.CompletedTask;
        }

        public Task AddRangeAsync(IReadOnlyCollection<NutritionLesson> lessons, CancellationToken cancellationToken = default) {
            _lessons.AddRange(lessons);
            return Task.CompletedTask;
        }

        public Task UpdateAsync(NutritionLesson lesson, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

        public Task DeleteAsync(NutritionLesson lesson, CancellationToken cancellationToken = default) {
            _lessons.Remove(lesson);
            return Task.CompletedTask;
        }

        public Task<IReadOnlyList<LessonSummaryReadModel>> GetSummaryReadModelsByLocaleAsync(
            string locale,
            LessonCategory? category = null,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<LessonSummaryReadModel>>([
                .. _lessons
                    .Where(lesson => string.Equals(lesson.Locale, locale, StringComparison.Ordinal)
                        && (!category.HasValue || lesson.Category == category.Value))
                    .Select(static lesson => new LessonSummaryReadModel(
                        lesson.Id.Value,
                        lesson.Title,
                        lesson.Summary,
                        lesson.Category.ToString(),
                        lesson.Difficulty.ToString(),
                        lesson.EstimatedReadMinutes,
                        lesson.SortOrder)),
            ]);

        public Task<LessonSummaryPageReadModel> GetCatalogPageAsync(
            LessonCatalogRequest request, CancellationToken cancellationToken = default) =>
            GetSummaryPageByLocaleAsync(request.Locale, request.Category, request.Difficulty, request.Search,
                request.Sort, request.Skip, request.Take, cancellationToken);

        public async Task<LessonSummaryPageReadModel> GetSummaryPageByLocaleAsync(
            string locale,
            LessonCategory? category,
            LessonDifficulty? difficulty,
            string? search,
            LessonSortOption sort,
            int skip,
            int take,
            CancellationToken cancellationToken = default) {
            IReadOnlyList<LessonSummaryReadModel> lessons = await GetSummaryReadModelsByLocaleAsync(locale, category, cancellationToken);
            var filtered = lessons
                .Where(lesson => !difficulty.HasValue || string.Equals(lesson.Difficulty, difficulty.Value.ToString(), StringComparison.Ordinal))
                .Where(lesson => string.IsNullOrWhiteSpace(search) || $"{lesson.Title} {lesson.Summary}".Contains(search, StringComparison.OrdinalIgnoreCase))
                .ToList();
            IReadOnlyList<string> availableCategories = [.. lessons
                .Select(lesson => lesson.Category)
                .Distinct(StringComparer.Ordinal)
                .Order(StringComparer.Ordinal)];
            return new LessonSummaryPageReadModel([.. filtered.Skip(skip).Take(take)], filtered.Count, lessons.Count, availableCategories);
        }

        public Task<int> CountReadLessonsByLocaleAsync(
            UserId userId,
            string locale,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(0);

        public Task<IReadOnlyList<LessonAdminReadModel>> GetAdminReadModelsAsync(CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<LessonAdminReadModel>>([
                .. _lessons.Select(static lesson => new LessonAdminReadModel(
                    lesson.Id.Value,
                    lesson.Title,
                    lesson.Content,
                    lesson.Summary,
                    lesson.Locale,
                    lesson.Category.ToString(),
                    lesson.Difficulty.ToString(),
                    lesson.EstimatedReadMinutes,
                    lesson.SortOrder,
                    lesson.CreatedOnUtc,
                    lesson.ModifiedOnUtc)),
            ]);

        public Task<LessonDetailReadModel?> GetDetailReadModelByIdAsync(
            NutritionLessonId id,
            CancellationToken cancellationToken = default) {
            NutritionLesson? lesson = _lessons.FirstOrDefault(l => l.Id == id);
            return Task.FromResult(lesson is null
                ? null
                : new LessonDetailReadModel(
                    lesson.Id.Value,
                    lesson.Title,
                    lesson.Content,
                    lesson.Summary,
                    lesson.Category.ToString(),
                    lesson.Difficulty.ToString(),
                    lesson.EstimatedReadMinutes));
        }

        public Task<IReadOnlyList<NutritionLesson>> GetByLocaleAsync(string locale, LessonCategory? category = null, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<Guid>> GetReadLessonIdsAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<Guid>>([]);

        public Task<IReadOnlyList<UserLessonProgress>> GetUserProgressAsync(UserId userId, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<bool> IsLessonReadAsync(UserId userId, NutritionLessonId lessonId, CancellationToken cancellationToken = default) =>
            Task.FromResult(false);

        public Task<UserLessonProgress?> GetUserProgressForLessonAsync(UserId userId, NutritionLessonId lessonId, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<UserLessonProgress> AddProgressAsync(UserLessonProgress progress, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }

    private static ISender CreateLessonAdministrationService() {
        var repository = new InMemoryLessonRepository();
        return RequestTestSender.Create(new CreateLessonCommandHandler(repository), new UpdateLessonCommandHandler(repository, repository), new DeleteLessonCommandHandler(repository), new ImportLessonsCommandHandler(repository, repository));
    }

}
