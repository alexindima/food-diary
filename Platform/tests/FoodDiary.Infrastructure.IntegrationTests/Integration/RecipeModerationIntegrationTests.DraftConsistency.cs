using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Modules.Images.Application.Services;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Images.Domain.ValueObjects;
using FoodDiary.Modules.Images.Infrastructure.Persistence.Images;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Application.Commands.DeleteRecipe;
using FoodDiary.Modules.Recipes.Application.Commands.DuplicateRecipe;
using FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Recipes.Infrastructure.Moderation;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.ReadModel.Composition.Images;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class RecipeModerationIntegrationTests {
    [RequiresDockerFact]
    public async Task PrivatePatch_RetainsDisplayedDraftAndWithdrawsOnlyAfterSuccessAsync() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("pending-private@example.test", "hash");
        var original = Recipe.Create(owner.Id, "Original", 1, description: "Old description", comment: "Personal",
            prepTime: 15, visibility: Visibility.Public);
        original.AddStep(1, "Original instructions");
        var cover = ImageAsset.Create(owner.Id, "draft/cover", "https://example.test/cover.jpg", keepPrivate: true);
        var photo = ImageAsset.Create(owner.Id, "draft/step", "https://example.test/step.jpg", keepPrivate: true);
        database.AddRange(owner, original, cover, photo);
        await database.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(database.Database.GetConnectionString()!, CreateProviderStub("OpenAi"),
            privateAssets: [cover, photo]);
        var change = new UpdateRecipeCommand(
            owner.Id.Value, original.Id.Value, "Proposed", Description: null, ClearDescription: true,
            Comment: null, ClearComment: false, Category: null, ClearCategory: false,
            ImageUrl: null, ClearImageUrl: false, ImageAssetId: null, ClearImageAssetId: false,
            PrepTime: null, CookTime: 12, Servings: 3, nameof(Visibility.Public), CalculateNutritionAutomatically: true,
            ManualCalories: null, ManualProteins: null, ManualFats: null, ManualCarbs: null, ManualFiber: null, ManualAlcohol: null,
            Steps: [new RecipeStepInput(1, "New instructions", Title: null, ImageUrl: null, ImageAssetId: null, Ingredients: [
                new RecipeIngredientInput(ProductId: null, NestedRecipeId: null, Amount: 0) { TextName = "Salt", AmountText = "1 tsp" },
            ]) { ImageAssetIds = [photo.Id.Value] }]) {
            ExpectedRevision = original.GetEditRevision(),
            ClearPrepTime = true,
            ImageAssetIds = [cover.Id.Value],
            Language = "ru",
            LanguageConfirmed = true,
        };

        RecipeModel proposal = ResultAssert.Success(await SaveAsync(change));
        Guid revisionId = GetRevisionId(proposal);
        UpdateRecipeCommand privatize = change with {
            Name = null,
            ClearDescription = false,
            Comment = "Updated note",
            CookTime = null,
            ClearPrepTime = false,
            Servings = null,
            Language = null,
            LanguageConfirmed = null,
            ImageAssetIds = null,
            Steps = null,
            Visibility = nameof(Visibility.Private),
            ExpectedRevision = proposal.Revision!,
        };
        ResultAssert.Failure(await SaveAsync(privatize with { ImageAssetIds = [Guid.Empty] }));
        Assert.Equal(RecipePublicationStatuses.Pending, (await GetItemAsync(provider, revisionId)).Status);
        Assert.Equal("Original", (await ReadRecipeAsync(provider, original.Id, owner.Id))?.Name);

        RecipeModel response = ResultAssert.Success(await SaveAsync(privatize));
        Assert.Null(response.PublicationRevisionId);
        Assert.Equal(RecipePublicationStatuses.Superseded, (await GetItemAsync(provider, revisionId)).Status);
        await using AsyncServiceScope reopened = provider.CreateAsyncScope();
        Assert.Null(await reopened.ServiceProvider.GetRequiredService<IRecipePublicationQueue>()
            .GetCurrentAsync(original.Id, CancellationToken.None));
        Recipe saved = await database.Recipes.AsNoTracking().Include(recipe => recipe.Steps)
            .ThenInclude(step => step.Ingredients).SingleAsync(recipe => recipe.Id == original.Id);
        RecipeStep step = Assert.Single(saved.Steps);
        Assert.Equal(Visibility.Private, saved.Visibility);
        Assert.Equal("Proposed", saved.Name);
        Assert.Null(saved.Description);
        Assert.Equal("Updated note", saved.Comment);
        Assert.Equal(3, saved.Servings);
        Assert.Null(saved.PrepTime);
        Assert.Equal(12, saved.CookTime);
        Assert.Equal("ru", saved.Language);
        Assert.True(saved.LanguageConfirmed);
        Assert.Equal(cover.Id, saved.ImageAssetId);
        Assert.Equal(cover.Id, Assert.Single(saved.Images).ImageAssetId);
        Assert.Equal("New instructions", step.Instruction);
        Assert.Equal(photo.Id, Assert.Single(step.Images).ImageAssetId);
        Assert.Equal("Salt", Assert.Single(step.Ingredients).TextName);

        async Task<Result<RecipeModel>> SaveAsync(UpdateRecipeCommand command) {
            await using AsyncServiceScope scope = provider.CreateAsyncScope();
            return await scope.ServiceProvider.GetRequiredService<IRequestHandler<UpdateRecipeCommand, Result<RecipeModel>>>()
                .Handle(command, CancellationToken.None);
        }
    }

    [RequiresDockerFact]
    public async Task DuplicatedCover_RemainsInUseUntilLastRecipeIsDeletedAsync() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("duplicate-cover@example.test", "hash");
        var cover = ImageAsset.Create(owner.Id, "owned/soup", "https://example.test/soup.jpg");
        cover.Confirm();
        var original = Recipe.Create(owner.Id, "Soup", 1, imageUrl: cover.Url, imageAssetId: cover.Id,
            visibility: Visibility.Private);
        original.AddStep(1, "Stir");
        database.AddRange(owner, original, cover);
        await database.SaveChangesAsync();
        database.ChangeTracker.Clear();
        await using ServiceProvider provider = CreateProvider(database.Database.GetConnectionString()!, CreateProviderStub("OpenAi"));
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        RecipeModel duplicate = ResultAssert.Success(await scope.ServiceProvider
            .GetRequiredService<IRequestHandler<DuplicateRecipeCommand, Result<RecipeModel>>>()
            .Handle(new DuplicateRecipeCommand(owner.Id.Value, original.Id.Value), CancellationToken.None));
        IImageObjectDeletionOutbox outbox = Substitute.For<IImageObjectDeletionOutbox>();
        var cleanup = new ImageAssetCleanupService(
            new ImageAssetRepository(database.ImageAssets, new ImageAssetUsageQuery(database)), outbox);

        await DeleteAsync(original.Id);
        DeleteImageAssetResult kept = await cleanup.DeleteIfUnusedAsync(cover.Id, CancellationToken.None);
        Assert.Equal("in_use", kept.ErrorCode);
        Assert.Empty(outbox.ReceivedCalls());
        Assert.Equal(cover.Id, (await ReadRecipeAsync(provider, new RecipeId(duplicate.Id), owner.Id))?.ImageAssetId);

        await DeleteAsync(new RecipeId(duplicate.Id));
        DeleteImageAssetResult removed = await cleanup.DeleteIfUnusedAsync(cover.Id, CancellationToken.None);
        Assert.True(removed.Deleted);
        await database.SaveChangesAsync();
        await outbox.Received(1).EnqueueAsync(ObjectStorageKey.FromStoredValue(cover.ObjectKey), isConfirmed: true, CancellationToken.None);
        Assert.False(await database.ImageAssets.AsNoTracking().AnyAsync(asset => asset.Id == cover.Id));

        async Task DeleteAsync(RecipeId id) {
            await using AsyncServiceScope deleting = provider.CreateAsyncScope();
            ResultAssert.Success(await deleting.ServiceProvider.GetRequiredService<IRequestHandler<DeleteRecipeCommand, Result>>()
                .Handle(new DeleteRecipeCommand(owner.Id.Value, id.Value), CancellationToken.None));
        }
    }
}
