using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.RecipeCommunity.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.RecipeCommunity.Application.RecipeComments.Commands.CreateRecipeComment;
using FoodDiary.Modules.RecipeCommunity.Application.RecipeComments.Commands.DeleteRecipeComment;
using FoodDiary.Modules.RecipeCommunity.Application.RecipeComments.Commands.UpdateRecipeComment;
using FoodDiary.Modules.RecipeCommunity.Application.Abstractions.RecipeComments.Common;
using FoodDiary.Modules.RecipeCommunity.Application.Abstractions.RecipeComments.Models;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.RecipeCommunity.Application.RecipeComments.Queries.GetRecipeComments;
using FoodDiary.Modules.RecipeCommunity.Domain.Entities.Recipes;

using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.RecipeCommunity.Application.RecipeComments.Models;
using FoodDiary.Application.Contracts.Common.Models;

namespace FoodDiary.Modules.RecipeCommunity.Application.Tests.RecipeComments;

[ExcludeFromCodeCoverage]
public class RecipeCommentsFeatureTests {
    [Fact]
    public async Task CreateRecipeComment_WithValidData_Succeeds() {
        var userId = UserId.New();
        var ownerId = UserId.New();
        var recipeId = RecipeId.New();
        var commentRepo = new InMemoryRecipeCommentRepository();
        INotificationWriter notificationWriter = CreateNotificationWriter(out List<NotificationRequest> addedNotifications);

        var handler = new CreateRecipeCommentCommandHandler(
            commentRepo,
            new StubRecipeAccessService(ownerId),
            notificationWriter,
            CreateCurrentUserAccessService());
        Result<RecipeCommentModel> result = await handler.Handle(
            new CreateRecipeCommentCommand(userId.Value, recipeId.Value, "Delicious!"),
            CancellationToken.None);

        ResultAssert.Success(result);
        NotificationRequest notification = Assert.Single(addedNotifications);
        Assert.Multiple(
            () => Assert.Equal("Delicious!", result.Value.Text),
            () => Assert.True(result.Value.IsOwnedByCurrentUser),
            () => Assert.Equal(ownerId, notification.UserId),
            () => Assert.Equal($"{recipeId.Value:D}|{result.Value.Id:D}", notification.ReferenceId));
    }

    [Fact]
    public async Task CreateRecipeComment_OnOwnRecipe_DoesNotCreateNotification() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        INotificationWriter notificationWriter = CreateNotificationWriter(out List<NotificationRequest> addedNotifications);

        var handler = new CreateRecipeCommentCommandHandler(
            new InMemoryRecipeCommentRepository(),
            new StubRecipeAccessService(userId),
            notificationWriter,
            CreateCurrentUserAccessService());
        Result<RecipeCommentModel> result = await handler.Handle(
            new CreateRecipeCommentCommand(userId.Value, recipeId.Value, "My note"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(addedNotifications);
    }

    [Fact]
    public async Task CreateRecipeComment_WhenRecipeNotFound_ReturnsFailure() {
        var handler = new CreateRecipeCommentCommandHandler(
            new InMemoryRecipeCommentRepository(),
            new StubRecipeAccessService(ownerId: null),
            CreateNotificationWriter(),
            CreateCurrentUserAccessService());

        Result<RecipeCommentModel> result = await handler.Handle(
            new CreateRecipeCommentCommand(Guid.NewGuid(), Guid.NewGuid(), "Text"),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task CreateRecipeComment_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new CreateRecipeCommentCommandHandler(
            new InMemoryRecipeCommentRepository(),
            new StubRecipeAccessService(UserId.New()),
            CreateNotificationWriter(),
            CreateCurrentUserAccessService());

        Result<RecipeCommentModel> result = await handler.Handle(
            new CreateRecipeCommentCommand(Guid.Empty, Guid.NewGuid(), "Text"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task UpdateRecipeComment_ByAuthor_Succeeds() {
        var userId = UserId.New();
        var comment = RecipeComment.Create(userId, RecipeId.New(), "Old text");
        var repo = new InMemoryRecipeCommentRepository();
        repo.Seed(comment);

        var handler = new UpdateRecipeCommentCommandHandler(repo, CreateCurrentUserAccessService());
        Result<RecipeCommentModel> result = await handler.Handle(
            new UpdateRecipeCommentCommand(userId.Value, comment.RecipeId.Value, comment.Id.Value, "New text"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("New text", result.Value.Text);
    }

    [Fact]
    public async Task UpdateRecipeComment_ByNonAuthor_ReturnsFailure() {
        var authorId = UserId.New();
        var otherUserId = UserId.New();
        var comment = RecipeComment.Create(authorId, RecipeId.New(), "Text");
        var repo = new InMemoryRecipeCommentRepository();
        repo.Seed(comment);

        var handler = new UpdateRecipeCommentCommandHandler(repo, CreateCurrentUserAccessService());
        Result<RecipeCommentModel> result = await handler.Handle(
            new UpdateRecipeCommentCommand(otherUserId.Value, comment.RecipeId.Value, comment.Id.Value, "Hacked"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NotAuthor", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task UpdateRecipeComment_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new UpdateRecipeCommentCommandHandler(new InMemoryRecipeCommentRepository(), CreateCurrentUserAccessService());

        Result<RecipeCommentModel> result = await handler.Handle(
            new UpdateRecipeCommentCommand(Guid.Empty, Guid.NewGuid(), Guid.NewGuid(), "Text"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task UpdateRecipeComment_WhenCommentMissing_ReturnsNotFound() {
        var handler = new UpdateRecipeCommentCommandHandler(new InMemoryRecipeCommentRepository(), CreateCurrentUserAccessService());

        Result<RecipeCommentModel> result = await handler.Handle(
            new UpdateRecipeCommentCommand(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "Text"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("RecipeComment.NotFound", result.Error.Code);
    }

    [Fact]
    public async Task UpdateRecipeComment_WhenRecipeDoesNotMatch_ReturnsNotFound() {
        var userId = UserId.New();
        var comment = RecipeComment.Create(userId, RecipeId.New(), "Text");
        var repository = new InMemoryRecipeCommentRepository();
        repository.Seed(comment);
        var handler = new UpdateRecipeCommentCommandHandler(repository, CreateCurrentUserAccessService());

        Result<RecipeCommentModel> result = await handler.Handle(
            new UpdateRecipeCommentCommand(userId.Value, Guid.NewGuid(), comment.Id.Value, "Updated"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("RecipeComment.NotFound", result.Error.Code);
        Assert.Equal("Text", comment.Text);
    }

    [Fact]
    public async Task DeleteRecipeComment_ByAuthor_Succeeds() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var comment = RecipeComment.Create(userId, recipeId, "Text");
        var repo = new InMemoryRecipeCommentRepository();
        repo.Seed(comment);

        var handler = new DeleteRecipeCommentCommandHandler(repo, new StubRecipeAccessService(ownerId: null), CreateCurrentUserAccessService());
        Result result = await handler.Handle(
            new DeleteRecipeCommentCommand(userId.Value, recipeId.Value, comment.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
    }

    [Fact]
    public async Task DeleteRecipeComment_CommentNotFound_ReturnsFailure() {
        var handler = new DeleteRecipeCommentCommandHandler(
            new InMemoryRecipeCommentRepository(), new StubRecipeAccessService(ownerId: null), CreateCurrentUserAccessService());

        Result result = await handler.Handle(
            new DeleteRecipeCommentCommand(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task DeleteRecipeComment_ByRecipeOwnerWithCommentFromDifferentRecipe_ReturnsNotFound() {
        var ownerId = UserId.New();
        var recipeId = RecipeId.New();
        var otherRecipeId = RecipeId.New();
        var comment = RecipeComment.Create(UserId.New(), otherRecipeId, "Text");
        var repo = new InMemoryRecipeCommentRepository();
        repo.Seed(comment);

        var handler = new DeleteRecipeCommentCommandHandler(repo, new StubRecipeAccessService(ownerId), CreateCurrentUserAccessService());
        Result result = await handler.Handle(
            new DeleteRecipeCommentCommand(ownerId.Value, recipeId.Value, comment.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("RecipeComment.NotFound", result.Error.Code);
        Assert.NotNull(await repo.GetByIdAsync(comment.Id));
    }

    [Fact]
    public async Task DeleteRecipeComment_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new DeleteRecipeCommentCommandHandler(
            new InMemoryRecipeCommentRepository(),
            new StubRecipeAccessService(ownerId: null),
            CreateCurrentUserAccessService());

        Result result = await handler.Handle(
            new DeleteRecipeCommentCommand(Guid.Empty, Guid.NewGuid(), Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task DeleteRecipeComment_ByNonAuthorWithoutRecipeAccess_ReturnsNotAuthor() {
        var recipeId = RecipeId.New();
        var comment = RecipeComment.Create(UserId.New(), recipeId, "Text");
        var repo = new InMemoryRecipeCommentRepository();
        repo.Seed(comment);

        var handler = new DeleteRecipeCommentCommandHandler(repo, new StubRecipeAccessService(ownerId: null), CreateCurrentUserAccessService());
        Result result = await handler.Handle(
            new DeleteRecipeCommentCommand(Guid.NewGuid(), recipeId.Value, comment.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("RecipeComment.NotAuthor", result.Error.Code);
    }

    [Fact]
    public async Task DeleteRecipeComment_ByPublicRecipeViewer_PreservesAnotherAuthorsComment() {
        var viewer = UserId.New();
        var recipeId = RecipeId.New();
        var comment = RecipeComment.Create(UserId.New(), recipeId, "Text");
        var repo = new InMemoryRecipeCommentRepository();
        repo.Seed(comment);
        var handler = new DeleteRecipeCommentCommandHandler(
            repo, new StubRecipeAccessService(UserId.New(), Visibility.Public), CreateCurrentUserAccessService());

        Result result = await handler.Handle(
            new DeleteRecipeCommentCommand(viewer.Value, recipeId.Value, comment.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result, "RecipeComment.NotAuthor");
        Assert.NotNull(await repo.GetByIdAsync(comment.Id));
    }

    [Fact]
    public async Task DeleteRecipeComment_ByRecipeOwnerWithExistingRecipe_DeletesComment() {
        var ownerId = UserId.New();
        var recipeId = RecipeId.New();
        var comment = RecipeComment.Create(UserId.New(), recipeId, "Text");
        var repo = new InMemoryRecipeCommentRepository();
        repo.Seed(comment);

        var handler = new DeleteRecipeCommentCommandHandler(repo, new StubRecipeAccessService(ownerId), CreateCurrentUserAccessService());
        Result result = await handler.Handle(
            new DeleteRecipeCommentCommand(ownerId.Value, recipeId.Value, comment.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Null(await repo.GetByIdAsync(comment.Id));
    }

    [Fact]
    public async Task GetRecipeComments_WithEmptyUserId_ReturnsInvalidToken() {
        GetRecipeCommentsQueryHandler handler = CreateRecipeCommentsHandler(new InMemoryRecipeCommentRepository());

        Result<PagedResponse<RecipeCommentModel>> result = await handler.Handle(
            new GetRecipeCommentsQuery(Guid.Empty, Guid.NewGuid(), 1, 10),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetRecipeComments_ReturnsPagedCommentsAndOwnershipFlag() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var repo = new InMemoryRecipeCommentRepository();
        repo.Seed(RecipeComment.Create(userId, recipeId, "Mine"));
        repo.Seed(RecipeComment.Create(UserId.New(), recipeId, "Other"));
        repo.Seed(RecipeComment.Create(userId, RecipeId.New(), "Different recipe"));
        GetRecipeCommentsQueryHandler handler = CreateRecipeCommentsHandler(repo);

        Result<PagedResponse<RecipeCommentModel>> result = await handler.Handle(
            new GetRecipeCommentsQuery(userId.Value, recipeId.Value, 0, 0),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(1, result.Value.Page);
        Assert.Equal(1, result.Value.Limit);
        Assert.Equal(2, result.Value.TotalItems);
        Assert.Equal(2, result.Value.TotalPages);
        Assert.Single(result.Value.Data);
        Assert.True(result.Value.Data[0].IsOwnedByCurrentUser);
    }

    [Fact]
    public async Task GetRecipeComments_PinsOldCommentWithinRecipeAcrossPagesAndFallsBackForMissingTargets() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var repo = new InMemoryRecipeCommentRepository();
        RecipeComment[] newer = [.. Enumerable.Range(1, 23).Select(i =>
            RecipeComment.Create(userId, recipeId, FormattableString.Invariant($"Comment {i}")))];
        foreach (RecipeComment comment in newer) {
            repo.Seed(comment);
        }
        var target = RecipeComment.Create(userId, recipeId, "Original");
        var unrelated = RecipeComment.Create(userId, RecipeId.New(), "Unrelated");
        repo.Seed(target);
        repo.Seed(unrelated);
        GetRecipeCommentsQueryHandler handler = CreateRecipeCommentsHandler(repo);
        var query = new GetRecipeCommentsQuery(userId.Value, recipeId.Value, 1, 20, target.Id.Value);

        Result<PagedResponse<RecipeCommentModel>> first = await handler.Handle(query, CancellationToken.None);
        Result<PagedResponse<RecipeCommentModel>> second = await handler.Handle(query with { Page = 2 }, CancellationToken.None);
        Result<PagedResponse<RecipeCommentModel>> missing = await handler.Handle(
            query with { PinnedCommentId = unrelated.Id.Value }, CancellationToken.None);

        ResultAssert.Success(first);
        ResultAssert.Success(second);
        ResultAssert.Success(missing);
        Assert.Multiple(
            () => Assert.Equal(24, first.Value.TotalItems),
            () => Assert.Equal(target.Id.Value, first.Value.Data[0].Id),
            () => Assert.Equal(newer.Select(comment => comment.Id.Value),
                first.Value.Data.Skip(1).Concat(second.Value.Data).Select(comment => comment.Id)),
            () => Assert.Equal(newer[0].Id.Value, missing.Value.Data[0].Id),
            () => Assert.DoesNotContain(missing.Value.Data, comment => comment.Id == unrelated.Id.Value));
    }

    [Fact]
    public async Task GetRecipeComments_WithExtremePaging_BoundsLimitAndPreventsOffsetOverflow() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        GetRecipeCommentsQueryHandler handler = CreateRecipeCommentsHandler(new InMemoryRecipeCommentRepository());

        Result<PagedResponse<RecipeCommentModel>> result = await handler.Handle(
            new GetRecipeCommentsQuery(userId.Value, recipeId.Value, int.MaxValue, int.MaxValue),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(100, result.Value.Limit),
            () => Assert.Equal(10_000, result.Value.Page),
            () => Assert.Empty(result.Value.Data));
    }

    [Fact]
    public async Task GetRecipeComments_ForPrivateRecipeOwner_ReturnsComments() {
        var ownerId = UserId.New();
        var recipeId = RecipeId.New();
        var repo = new InMemoryRecipeCommentRepository();
        repo.Seed(RecipeComment.Create(ownerId, recipeId, "Private comment"));
        GetRecipeCommentsQueryHandler handler = CreateRecipeCommentsHandler(
            repo,
            new StubRecipeAccessService(ownerId, Visibility.Private));

        Result<PagedResponse<RecipeCommentModel>> result = await handler.Handle(
            new GetRecipeCommentsQuery(ownerId.Value, recipeId.Value, 1, 10),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("Private comment", Assert.Single(result.Value.Data).Text);
    }

    [Fact]
    public async Task GetRecipeComments_ForPrivateRecipeNonOwner_ReturnsRecipeNotFoundWithoutReadingComments() {
        var currentUserId = UserId.New();
        var recipeId = RecipeId.New();
        var repo = new InMemoryRecipeCommentRepository();
        GetRecipeCommentsQueryHandler handler = CreateRecipeCommentsHandler(
            repo,
            new StubRecipeAccessService(UserId.New(), Visibility.Private));

        Result<PagedResponse<RecipeCommentModel>> result = await handler.Handle(
            new GetRecipeCommentsQuery(currentUserId.Value, recipeId.Value, 1, 10),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Recipe.NotFound", result.Error.Code),
            () => Assert.Equal(0, repo.ReadModelRequestCount));
    }

    [Fact]
    public async Task GetRecipeComments_ForPublicRecipeNonOwner_ReturnsComments() {
        var ownerId = UserId.New();
        var currentUserId = UserId.New();
        var recipeId = RecipeId.New();
        var repo = new InMemoryRecipeCommentRepository();
        repo.Seed(RecipeComment.Create(ownerId, recipeId, "Public comment"));
        GetRecipeCommentsQueryHandler handler = CreateRecipeCommentsHandler(
            repo,
            new StubRecipeAccessService(ownerId, Visibility.Public));

        Result<PagedResponse<RecipeCommentModel>> result = await handler.Handle(
            new GetRecipeCommentsQuery(currentUserId.Value, recipeId.Value, 1, 10),
            CancellationToken.None);

        ResultAssert.Success(result);
        RecipeCommentModel comment = Assert.Single(result.Value.Data);
        Assert.Multiple(
            () => Assert.Equal("Public comment", comment.Text),
            () => Assert.False(comment.IsOwnedByCurrentUser));
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryRecipeCommentRepository : IRecipeCommentRepository {
        private readonly List<RecipeComment> _comments = [];
        public int ReadModelRequestCount { get; private set; }

        public void Seed(RecipeComment comment) => _comments.Add(comment);

        public Task<RecipeComment> AddAsync(RecipeComment comment, CancellationToken ct = default) {
            _comments.Add(comment);
            return Task.FromResult(comment);
        }

        public Task<RecipeComment?> GetByIdAsync(RecipeCommentId id, bool asTracking = false, CancellationToken ct = default) =>
            Task.FromResult(_comments.FirstOrDefault(c => c.Id == id));

        public Task UpdateAsync(RecipeComment comment, CancellationToken ct = default) => Task.CompletedTask;

        public Task DeleteAsync(RecipeComment comment, CancellationToken ct = default) {
            _comments.Remove(comment);
            return Task.CompletedTask;
        }

        public Task<(IReadOnlyList<RecipeComment> Items, int Total)> GetPagedByRecipeAsync(
            RecipeId recipeId, int page, int limit, CancellationToken ct = default) {
            var matching = _comments.Where(c => c.RecipeId == recipeId).ToList();
            var items = matching.Skip((page - 1) * limit).Take(limit).ToList();
            return Task.FromResult<(IReadOnlyList<RecipeComment>, int)>((items, matching.Count));
        }

        public Task<(IReadOnlyList<RecipeCommentReadModel> Items, int Total)> GetPagedReadModelsByRecipeAsync(
            RecipeId recipeId,
            int page,
            int limit,
            RecipeCommentId? pinnedCommentId = null,
            CancellationToken ct = default) {
            ReadModelRequestCount++;
            var matching = _comments.Where(c => c.RecipeId == recipeId).ToList();
            var items = matching
                .OrderByDescending(comment => comment.Id == pinnedCommentId)
                .Skip((page - 1) * limit)
                .Take(limit)
                .Select(comment => new RecipeCommentReadModel(
                    comment.Id.Value,
                    comment.RecipeId.Value,
                    comment.UserId.Value,
                    AuthorFirstName: null,
                    comment.Text,
                    comment.CreatedOnUtc,
                    comment.ModifiedOnUtc))
                .ToList();
            return Task.FromResult<(IReadOnlyList<RecipeCommentReadModel> Items, int Total)>((items, matching.Count));
        }
    }

    private static INotificationWriter CreateNotificationWriter() =>
        CreateNotificationWriter(out _);

    private static INotificationWriter CreateNotificationWriter(out List<NotificationRequest> addedNotifications) {
        addedNotifications = [];
        List<NotificationRequest> capturedNotifications = addedNotifications;

        INotificationWriter writer = Substitute.For<INotificationWriter>();
        writer
            .AddAsync(Arg.Do<NotificationRequest>(capturedNotifications.Add), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(Task.CompletedTask);
        return writer;
    }

    private static GetRecipeCommentsQueryHandler CreateRecipeCommentsHandler(
        IRecipeCommentReadModelRepository commentRepository,
        IRecipeAccessService? recipeAccessService = null) =>
        new(
            commentRepository,
            recipeAccessService ?? new StubRecipeAccessService(UserId.New()),
            CreateCurrentUserAccessService(),
            new TestReadSnapshot());

    private sealed class TestReadSnapshot : IReadSnapshotExecutor {
        public Task<T> ExecuteAsync<T>(ReadSnapshotBudget budget, Func<CancellationToken, Task<T>> operation,
            CancellationToken cancellationToken = default) => operation(cancellationToken);
    }

    private static ICurrentUserAccessService CreateCurrentUserAccessService(Error? accessError = null) {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        service
            .EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(accessError));
        return service;
    }
}
