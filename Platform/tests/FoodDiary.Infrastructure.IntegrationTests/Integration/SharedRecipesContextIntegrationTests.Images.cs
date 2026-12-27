using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Application.Commands.DeleteRecipe;
using FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedRecipesContextIntegrationTests {
    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task RemovingRecipePhotos_CleansDetachedCoverAndStepGalleriesButRetainsSharedReferencesAsync(bool delete) {
        await using FoodDiaryDbContext observer = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("recipe-photos@example.com", "hash");
        var cover = ImageAsset.Create(user.Id, "recipes/cover.jpg", "https://example.test/cover.jpg");
        var detail = ImageAsset.Create(user.Id, "recipes/detail.jpg", "https://example.test/detail.jpg");
        var shared = ImageAsset.Create(user.Id, "recipes/shared.jpg", "https://example.test/shared.jpg");
        cover.Confirm();
        detail.Confirm();
        shared.Confirm();
        Recipe recipe = CreateRecipe(user);
        recipe.ReplaceImages([new RecipeImage(cover.Id, cover.Url, 0), new RecipeImage(shared.Id, shared.Url, 1)]);
        recipe.AddStep(1, "Prepare").ReplaceImages([
            new RecipeImage(cover.Id, cover.Url, 0), new RecipeImage(detail.Id, detail.Url, 1),
        ]);
        recipe.SetManualNutrition(100, 5, 4, 11, 0, 0);
        var retained = Recipe.Create(user.Id, "Other", 1, imageAssetId: shared.Id);
        retained.AddStep(1, "Mix");
        observer.AddRange(user, cover, detail, shared, recipe, retained);
        await observer.SaveChangesAsync();
        observer.ChangeTracker.Clear();

        await using ServiceProvider services = CreateProvider(observer.Database.GetConnectionString()!);
        IRecipeReadRepository read = services.GetRequiredService<IRecipeReadRepository>();
        IRecipeWriteRepository write = services.GetRequiredService<IRecipeWriteRepository>();
        IRecipeMutationTransactionRunner runner = services.GetRequiredService<IRecipeMutationTransactionRunner>();
        IImageAssetCleanupService cleanup = services.GetRequiredService<IImageAssetCleanupService>();
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        if (delete) {
            var handler = new DeleteRecipeCommandHandler(read, write, cleanup, access, runner);
            ResultAssert.Success(await handler.Handle(new DeleteRecipeCommand(user.Id.Value, recipe.Id.Value), CancellationToken.None));
        } else {
            var handler = new UpdateRecipeCommandHandler(read, write, services.GetRequiredService<IRecipeNutritionWriter>(),
                cleanup, access, services.GetRequiredService<IImageAssetAccessService>(), Substitute.For<IProductMeasurementReadService>(),
                services.GetRequiredService<IRecipeLookupService>(), runner);
            var edit = new UpdateRecipeCommand(user.Id.Value, recipe.Id.Value, "Updated", Description: null, ClearDescription: false,
                Comment: null, ClearComment: false, Category: null, ClearCategory: false, ImageUrl: null, ClearImageUrl: true,
                ImageAssetId: null, ClearImageAssetId: true, PrepTime: null, CookTime: null, Servings: null, "Private",
                CalculateNutritionAutomatically: false, ManualCalories: 100, ManualProteins: 5, ManualFats: 4, ManualCarbs: 11,
                ManualFiber: 0, ManualAlcohol: 0, Steps: [
                    new RecipeStepInput(1, "Replaced", Title: null, ImageUrl: null, ImageAssetId: null, Ingredients: []),
                ]) { ExpectedRevision = recipe.GetEditRevision(), ImageAssetIds = [] };
            ResultAssert.Success(await handler.Handle(edit, CancellationToken.None));
        }
        string[] keys = await observer.ImageObjectDeletionOutbox.Select(row => row.ObjectKey).OrderBy(key => key).ToArrayAsync();
        Assert.Equal([cover.ObjectKey, detail.ObjectKey], keys);
        Assert.Equal(shared.Id, (await observer.ImageAssets.SingleAsync()).Id);
        Assert.Equal(!delete, await observer.Recipes.AnyAsync(item => item.Id == recipe.Id));
    }

    [RequiresDockerFact]
    public async Task FlushingRecipeLinks_RequiresTransactionAndRollsBackWithCleanupAsync() {
        await using FoodDiaryDbContext observer = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("recipe-rollback@example.com", "hash");
        var photo = ImageAsset.Create(owner.Id, "recipes/private.jpg", "https://example.test/private.jpg", keepPrivate: true);
        photo.Confirm();
        var recipe = Recipe.Create(owner.Id, "Rollback", 1, imageAssetId: photo.Id);
        recipe.AddStep(1, "Prepare");
        observer.AddRange(owner, recipe, photo);
        await observer.SaveChangesAsync();
        observer.ChangeTracker.Clear();
        await using ServiceProvider services = CreateProvider(observer.Database.GetConnectionString()!);
        IRecipeMutationTransactionRunner runner = services.GetRequiredService<IRecipeMutationTransactionRunner>();
        await Assert.ThrowsAsync<InvalidOperationException>(() => runner.FlushImageReferencesAsync(CancellationToken.None));
        Result result = await runner.ExecuteAsync(async token => {
            await services.GetRequiredService<IRecipeWriteRepository>().DeleteAsync(recipe, token);
            await runner.FlushImageReferencesAsync(token);
            DeleteImageAssetResult removed = await services.GetRequiredService<IImageAssetCleanupService>().DeleteIfUnusedAsync(photo.Id, token);
            Assert.True(removed.Deleted);
            return Result.Failure(Errors.Validation.Invalid("Recipe", "Abort after staging cleanup"));
        });
        ResultAssert.Failure(result);
        Assert.Equal(photo.Id, (await observer.Recipes.AsNoTracking().SingleAsync()).ImageAssetId);
        Assert.True(await observer.ImageAssets.AnyAsync(item => item.Id == photo.Id));
        Assert.False(await observer.ImageObjectDeletionOutbox.AnyAsync());
    }
}
