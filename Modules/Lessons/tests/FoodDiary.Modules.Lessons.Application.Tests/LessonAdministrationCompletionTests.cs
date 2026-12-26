using FoodDiary.Modules.Lessons.Application.Abstractions.Common;
using FoodDiary.Modules.Lessons.Application.Commands.ImportLessons;
using FoodDiary.Modules.Lessons.Application.Commands.UpdateLesson;
using FoodDiary.Modules.Lessons.Contracts.Commands.ImportLessons;
using FoodDiary.Modules.Lessons.Contracts.Commands.UpdateLesson;
using FoodDiary.Modules.Lessons.Contracts.Common;
using FoodDiary.Modules.Lessons.Contracts.Models;
using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Modules.Lessons.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using FoodDiary.Results;

namespace FoodDiary.Modules.Lessons.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class LessonAdministrationCompletionTests {
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task UpdateLesson_ReturnsRetainedCompletionCountAsync(bool isPublished) {
        var lesson = NutritionLesson.Create("Existing", "Content", summary: null, "en",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, 5);
        INutritionLessonWriteRepository writer = Substitute.For<INutritionLessonWriteRepository>();
        INutritionLessonReadRepository reader = Substitute.For<INutritionLessonReadRepository>();
        using var cancellation = new CancellationTokenSource();
        writer.GetByIdTrackingAsync(lesson.Id, cancellation.Token).Returns(lesson);
        writer.GetImportCandidatesAsync(Arg.Any<IReadOnlyCollection<NutritionLessonId>>(),
            Arg.Any<IReadOnlyCollection<string>>(), cancellation.Token)
            .Returns(Task.FromResult<IReadOnlyList<NutritionLesson>>([]));
        reader.GetCompletionCountsAsync(Arg.Any<IReadOnlyCollection<NutritionLessonId>>(), cancellation.Token)
            .Returns(Task.FromResult<IReadOnlyDictionary<NutritionLessonId, int>>(
                new Dictionary<NutritionLessonId, int> { [lesson.Id] = 2 }));
        var handler = new UpdateLessonCommandHandler(writer, reader);

        Result<LessonAdminReadModel> result = await handler.Handle(
            new UpdateLessonCommand(lesson.Id, "Edited", "Edited content", Summary: null, "en",
                LessonCategory.NutritionBasics, LessonDifficulty.Beginner, 5, 0, isPublished), cancellation.Token);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(2, result.Value.CompletedCount),
            () => Assert.Equal("Edited", result.Value.Title),
            () => Assert.Equal(isPublished, result.Value.IsPublished));
        await reader.Received(1).GetCompletionCountsAsync(
            Arg.Is<IReadOnlyCollection<NutritionLessonId>>(ids => ids.Count == 1 && ids.Contains(lesson.Id)), cancellation.Token);
    }

    [Fact]
    public async Task ImportLessons_ReusedAndNewSnapshotsRetainCountsWithoutDuplicatesAsync() {
        var lesson = NutritionLesson.Create("Existing", "Content", summary: null, "en",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, 5);
        INutritionLessonWriteRepository writer = Substitute.For<INutritionLessonWriteRepository>();
        INutritionLessonReadRepository reader = Substitute.For<INutritionLessonReadRepository>();
        using var cancellation = new CancellationTokenSource();
        writer.GetImportCandidatesAsync(Arg.Any<IReadOnlyCollection<NutritionLessonId>>(),
            Arg.Any<IReadOnlyCollection<string>>(), cancellation.Token)
            .Returns(Task.FromResult<IReadOnlyList<NutritionLesson>>([lesson]));
        reader.GetCompletionCountsAsync(Arg.Any<IReadOnlyCollection<NutritionLessonId>>(), cancellation.Token)
            .Returns(Task.FromResult<IReadOnlyDictionary<NutritionLessonId, int>>(
                new Dictionary<NutritionLessonId, int> { [lesson.Id] = 2 }));
        var existing = new LessonAdministrationItem("Existing", "Content", Summary: null, "en",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, 5, 0);
        LessonAdministrationItem fresh = existing with { Title = "New" };
        var handler = new ImportLessonsCommandHandler(reader, writer);

        Result<LessonImportResult> result = await handler.Handle(
            new ImportLessonsCommand([existing, fresh, existing]), cancellation.Token);

        ResultAssert.Success(result);
        Assert.Equal([2, 0, 2], result.Value.Lessons.Select(item => item.CompletedCount));
        Assert.Equal(lesson.Id.Value, result.Value.Lessons[0].Id);
        Assert.Equal(lesson.Id.Value, result.Value.Lessons[2].Id);
        Assert.Equal(1, result.Value.CreatedCount);
        Assert.Equal(0, result.Value.UpdatedCount);
        Assert.Equal(2, result.Value.UnchangedCount);
        await writer.Received(1).AddRangeAsync(
            Arg.Is<IReadOnlyCollection<NutritionLesson>>(items => items.Count == 1), cancellation.Token);
        await reader.Received(1).GetCompletionCountsAsync(
            Arg.Is<IReadOnlyCollection<NutritionLessonId>>(ids => ids.Count == 2 && ids.Contains(lesson.Id)), cancellation.Token);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ImportLessons_UpdatesInPlaceWithoutRepublishingDraftAsync(bool useId) {
        var lesson = NutritionLesson.Create("Existing", "Before", summary: null, "ru",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, 5);
        lesson.SetPublication(isPublished: false);
        var category = LessonCategory.Parse("Sports");
        var item = new LessonAdministrationItem(useId ? "Renamed" : " Existing ", "After", "Overview", "RU",
            category, LessonDifficulty.Advanced, 7, 8, CategoryLabel: " Спорт ", CategoryIcon: "run",
            CategoryColor: "blue", Id: useId ? lesson.Id.Value : null);
        (ImportLessonsCommandHandler handler, INutritionLessonWriteRepository writer) = CreateImportHandler(lesson);

        Result<LessonImportResult> result = await handler.Handle(new ImportLessonsCommand([item]), CancellationToken.None);

        ResultAssert.Success(result);
        LessonAdminReadModel snapshot = Assert.Single(result.Value.Lessons);
        Assert.Multiple(
            () => Assert.Equal(1, result.Value.UpdatedCount),
            () => Assert.Equal(0, result.Value.CreatedCount),
            () => Assert.Equal(0, result.Value.UnchangedCount),
            () => Assert.Equal(lesson.Id.Value, snapshot.Id),
            () => Assert.Equal(2, snapshot.CompletedCount),
            () => Assert.False(snapshot.IsPublished),
            () => Assert.Equal("After", lesson.Content),
            () => Assert.Equal(item.Title.Trim(), lesson.Title),
            () => Assert.Equal("Спорт", snapshot.CategoryLabel),
            () => Assert.Equal("run", snapshot.CategoryIcon),
            () => Assert.Equal("blue", snapshot.CategoryColor));
        await writer.Received(1).SetCategoryAsync(category, "ru", "Спорт", "run", "blue", CancellationToken.None);
        await writer.Received(1).UpdateAsync(lesson, CancellationToken.None);
    }

    [Fact]
    public async Task ImportLessons_RestoresIdAcrossDatabasesAndMergesRepeatedMetadataAsync() {
        var id = Guid.NewGuid();
        var category = LessonCategory.Parse("sports");
        var legacy = new LessonAdministrationItem("Title", "Body", Summary: null, "ru", category,
            LessonDifficulty.Beginner, 3, 0, CategoryIcon: "run");
        LessonAdministrationItem exported = legacy with { Id = id, CategoryIcon = null, CategoryLabel = "Спорт", IsPublished = false };
        (ImportLessonsCommandHandler handler, INutritionLessonWriteRepository writer) = CreateImportHandler();

        Result<LessonImportResult> result = await handler.Handle(
            new ImportLessonsCommand([legacy, exported, exported]), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(1, result.Value.CreatedCount);
        Assert.Equal(2, result.Value.UnchangedCount);
        Assert.All(result.Value.Lessons, lesson => {
            Assert.Equal(id, lesson.Id);
            Assert.Equal("Спорт", lesson.CategoryLabel);
            Assert.Equal("run", lesson.CategoryIcon);
            Assert.False(lesson.IsPublished);
        });
        await writer.Received(1).SetCategoryAsync(category, "ru", "Спорт", "run", color: null, CancellationToken.None);
        await writer.Received(1).AddRangeAsync(
            Arg.Is<IReadOnlyCollection<NutritionLesson>>(lessons => lessons.Count == 1), CancellationToken.None);
    }

    [Theory]
    [InlineData("id")]
    [InlineData("title")]
    [InlineData("category")]
    [InlineData("empty-id")]
    [InlineData("icon")]
    [InlineData("color")]
    [InlineData("label")]
    [InlineData("publication")]
    public async Task ImportLessons_RejectsConflictsBeforeAnyWritesAsync(string conflict) {
        var lesson = NutritionLesson.Create("Existing", "Before", summary: null, "en",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, 5);
        var first = new LessonAdministrationItem("Existing", "After", Summary: null, "en", lesson.Category,
            LessonDifficulty.Beginner, 5, 0, IsPublished: true, CategoryLabel: "Basics", Id: lesson.Id.Value);
        LessonAdministrationItem second = conflict switch {
            "id" => first with { Title = "Renamed" },
            "title" => first with { Id = null, Content = "Different" },
            "category" => first with { Id = null, Title = "Another", CategoryLabel = "Other" },
            "empty-id" => first with { Id = Guid.Empty },
            "icon" => first with { CategoryIcon = "bad icon" },
            "color" => first with { CategoryColor = "blue;" },
            "label" => first with { CategoryLabel = new string('a', 129) },
            _ => first with { IsPublished = false },
        };
        (ImportLessonsCommandHandler handler, INutritionLessonWriteRepository writer) = CreateImportHandler(lesson);

        Result<LessonImportResult> result = await handler.Handle(
            new ImportLessonsCommand([first, second]), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("lessons[1]", result.Error.Message, StringComparison.Ordinal);
        Assert.Equal("Before", lesson.Content);
        await writer.DidNotReceiveWithAnyArgs().SetCategoryAsync(default, "", label: null, icon: null, color: null, CancellationToken.None);
        await writer.DidNotReceiveWithAnyArgs().UpdateAsync(lesson, CancellationToken.None);
        await writer.DidNotReceiveWithAnyArgs().AddRangeAsync([], CancellationToken.None);
    }

    [Fact]
    public async Task ImportLessons_AmbiguousTitleRequiresIdUnlessExactMatchAsync() {
        var first = NutritionLesson.Create("Shared", "First", summary: null, "en", LessonCategory.Hydration, LessonDifficulty.Beginner, 5);
        var second = NutritionLesson.Create("Shared", "Second", summary: null, "en", LessonCategory.Hydration, LessonDifficulty.Beginner, 5);
        (ImportLessonsCommandHandler handler, INutritionLessonWriteRepository writer) = CreateImportHandler(first, second);
        var item = new LessonAdministrationItem("Shared", "Edited", Summary: null, "en",
            LessonCategory.Hydration, LessonDifficulty.Beginner, 5, 0);

        Result<LessonImportResult> ambiguous = await handler.Handle(
            new ImportLessonsCommand([item]), CancellationToken.None);
        Result<LessonImportResult> replay = await handler.Handle(
            new ImportLessonsCommand([item with { Content = "Second" }]), CancellationToken.None);

        ResultAssert.Failure(ambiguous);
        ResultAssert.Success(replay);
        Assert.Equal(second.Id.Value, Assert.Single(replay.Value.Lessons).Id);
        Assert.Equal(1, replay.Value.UnchangedCount);
        await writer.DidNotReceiveWithAnyArgs().UpdateAsync(first, CancellationToken.None);
    }

    private static (ImportLessonsCommandHandler Handler, INutritionLessonWriteRepository Writer) CreateImportHandler(
        params NutritionLesson[] candidates) {
        INutritionLessonWriteRepository writer = Substitute.For<INutritionLessonWriteRepository>();
        INutritionLessonReadRepository reader = Substitute.For<INutritionLessonReadRepository>();
        writer.GetImportCandidatesAsync(Arg.Any<IReadOnlyCollection<NutritionLessonId>>(),
            Arg.Any<IReadOnlyCollection<string>>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyList<NutritionLesson>>(candidates));
        reader.GetCompletionCountsAsync(Arg.Any<IReadOnlyCollection<NutritionLessonId>>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyDictionary<NutritionLessonId, int>>(
                candidates.ToDictionary(lesson => lesson.Id, _ => 2)));
        return (new ImportLessonsCommandHandler(reader, writer), writer);
    }
}
