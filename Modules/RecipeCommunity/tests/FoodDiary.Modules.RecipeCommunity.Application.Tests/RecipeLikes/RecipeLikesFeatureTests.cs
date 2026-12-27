using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.RecipeCommunity.Application.RecipeLikes.Commands.ToggleRecipeLike;
using FoodDiary.Modules.RecipeCommunity.Application.Abstractions.RecipeLikes.Common;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.RecipeCommunity.Application.RecipeLikes.Queries.GetRecipeLikeStatus;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.RecipeCommunity.Domain.Entities.Social;

using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.RecipeCommunity.Application.RecipeLikes.Models;

namespace FoodDiary.Modules.RecipeCommunity.Application.Tests.RecipeLikes;

[ExcludeFromCodeCoverage]
public class RecipeLikesFeatureTests {
    [Fact]
    public async Task ToggleRecipeLike_WhenNotLiked_AddsLike() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var repo = new InMemoryRecipeLikeRepository();
        IRecipeAccessService recipeAccessService = new StubRecipeAccessService(userId);

        var handler = new ToggleRecipeLikeCommandHandler(repo, recipeAccessService, CreateCurrentUserAccessService());
        Result<RecipeLikeStatusModel> result = await handler.Handle(
            new ToggleRecipeLikeCommand(userId.Value, recipeId.Value, IsLiked: true), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(result.Value.IsLiked);
        Assert.Equal(1, result.Value.TotalLikes);
    }

    [Fact]
    public async Task ToggleRecipeLike_WhenAlreadyLiked_RemovesLike() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var repo = new InMemoryRecipeLikeRepository();
        repo.Seed(RecipeLike.Create(userId, recipeId));
        IRecipeAccessService recipeAccessService = new StubRecipeAccessService(userId);

        var handler = new ToggleRecipeLikeCommandHandler(repo, recipeAccessService, CreateCurrentUserAccessService());
        Result<RecipeLikeStatusModel> result = await handler.Handle(
            new ToggleRecipeLikeCommand(userId.Value, recipeId.Value, IsLiked: false), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.False(result.Value.IsLiked);
        Assert.Equal(0, result.Value.TotalLikes);
    }

    [Fact]
    public async Task ToggleRecipeLike_WhenRecipeNotFound_ReturnsFailure() {
        var repo = new InMemoryRecipeLikeRepository();
        IRecipeAccessService recipeAccessService = new StubRecipeAccessService(ownerId: null);

        var handler = new ToggleRecipeLikeCommandHandler(repo, recipeAccessService, CreateCurrentUserAccessService());
        Result<RecipeLikeStatusModel> result = await handler.Handle(
            new ToggleRecipeLikeCommand(Guid.NewGuid(), Guid.NewGuid(), IsLiked: true), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NotFound", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ToggleRecipeLike_WithNullUserId_ReturnsFailure() {
        var handler = new ToggleRecipeLikeCommandHandler(
            new InMemoryRecipeLikeRepository(),
            new StubRecipeAccessService(ownerId: null),
            CreateCurrentUserAccessService());

        Result<RecipeLikeStatusModel> result = await handler.Handle(
            new ToggleRecipeLikeCommand(UserId: null, Guid.NewGuid(), IsLiked: true), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ToggleRecipeLike_WhenRequestedStateAlreadyApplied_DoesNotChangeTotal(bool isLiked) {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var repo = new InMemoryRecipeLikeRepository();
        if (isLiked) {
            repo.Seed(RecipeLike.Create(userId, recipeId));
        }

        var handler = new ToggleRecipeLikeCommandHandler(repo, new StubRecipeAccessService(userId), CreateCurrentUserAccessService());

        Result<RecipeLikeStatusModel> result = await handler.Handle(
            new ToggleRecipeLikeCommand(userId.Value, recipeId.Value, isLiked), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(isLiked, result.Value.IsLiked),
            () => Assert.Equal(isLiked ? 1 : 0, result.Value.TotalLikes));
    }

    [Fact]
    public async Task GetRecipeLikeStatus_ReturnsCorrectStatus() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var repo = new InMemoryRecipeLikeRepository();
        repo.Seed(RecipeLike.Create(userId, recipeId));

        GetRecipeLikeStatusQueryHandler handler = CreateRecipeLikeStatusHandler(repo);
        Result<RecipeLikeStatusModel> result = await handler.Handle(
            new GetRecipeLikeStatusQuery(userId.Value, recipeId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(result.Value.IsLiked);
        Assert.Equal(1, result.Value.TotalLikes);
    }

    [Fact]
    public async Task GetRecipeLikeStatus_WhenNotLiked_ReturnsFalse() {
        var repo = new InMemoryRecipeLikeRepository();

        GetRecipeLikeStatusQueryHandler handler = CreateRecipeLikeStatusHandler(repo);
        Result<RecipeLikeStatusModel> result = await handler.Handle(
            new GetRecipeLikeStatusQuery(Guid.NewGuid(), Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.False(result.Value.IsLiked);
        Assert.Equal(0, result.Value.TotalLikes);
    }

    [Fact]
    public async Task GetRecipeLikeStatus_WhenRecipeInaccessible_DoesNotReadLikes() {
        IRecipeLikeReadRepository repository = Substitute.For<IRecipeLikeReadRepository>();
        var handler = new GetRecipeLikeStatusQueryHandler(repository, new StubRecipeAccessService(ownerId: null), CreateCurrentUserAccessService());
        var recipeId = RecipeId.New();
        Result<RecipeLikeStatusModel> result = await handler.Handle(new GetRecipeLikeStatusQuery(UserId.New().Value, recipeId.Value), CancellationToken.None);
        ResultAssert.Failure(result);
        Assert.Equal(RecipeErrors.NotFound(recipeId.Value), result.Error);
        await repository.DidNotReceive().ExistsByUserAndRecipeAsync(Arg.Any<UserId>(), Arg.Any<RecipeId>(), Arg.Any<CancellationToken>());
        await repository.DidNotReceive().CountByRecipeAsync(Arg.Any<RecipeId>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetRecipeLikeStatus_WithNullUserId_ReturnsFailure() {
        GetRecipeLikeStatusQueryHandler handler = CreateRecipeLikeStatusHandler(new InMemoryRecipeLikeRepository());

        Result<RecipeLikeStatusModel> result = await handler.Handle(
            new GetRecipeLikeStatusQuery(UserId: null, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryRecipeLikeRepository : IRecipeLikeRepository {
        private readonly List<RecipeLike> _likes = [];

        public void Seed(RecipeLike like) => _likes.Add(like);

        public Task<RecipeLike?> GetByUserAndRecipeAsync(UserId userId, RecipeId recipeId, CancellationToken ct = default) =>
            Task.FromResult(_likes.FirstOrDefault(l => l.UserId == userId && l.RecipeId == recipeId));

        public Task<RecipeLike> AddAsync(RecipeLike like, CancellationToken ct = default) {
            _likes.Add(like);
            return Task.FromResult(like);
        }

        public Task DeleteAsync(RecipeLike like, CancellationToken ct = default) {
            _likes.Remove(like);
            return Task.CompletedTask;
        }

        public Task<int> CountByRecipeAsync(RecipeId recipeId, CancellationToken ct = default) =>
            Task.FromResult(_likes.Count(l => l.RecipeId == recipeId));
    }

    private static GetRecipeLikeStatusQueryHandler CreateRecipeLikeStatusHandler(
        IRecipeLikeReadRepository likeRepository) =>
        new(likeRepository, new StubRecipeAccessService(UserId.New()), CreateCurrentUserAccessService());

    private static ICurrentUserAccessService CreateCurrentUserAccessService(Error? accessError = null) {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        service
            .EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(accessError));
        return service;
    }
}
