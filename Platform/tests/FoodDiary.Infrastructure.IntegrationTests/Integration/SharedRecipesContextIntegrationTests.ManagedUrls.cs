using FluentValidation.Results;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Application.Commands.DeleteRecipe;
using FoodDiary.Modules.Recipes.Application.Commands.DuplicateRecipe;
using FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedRecipesContextIntegrationTests {
    [RequiresDockerTheory]
    [InlineData("clear-id")]
    [InlineData("clear-both")]
    [InlineData("duplicate")]
    [InlineData("duplicate-gallery")]
    public async Task RemovingLastManagedReference_DoesNotLeaveUrlsForDeletedObjects(string mode) {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("managed-recipe@example.test", "hash");
        var viewer = User.Create("managed-copy@example.test", "hash");
        var asset = ImageAsset.Create(owner.Id, "recipes/owner.jpg", "https://example.test/recipes/owner.jpg");
        asset.Confirm();
        bool duplicate = mode.StartsWith("duplicate", StringComparison.Ordinal);
        var original = Recipe.Create(owner.Id, "Soup", 1, imageUrl: asset.Url, imageAssetId: asset.Id,
            visibility: duplicate ? Visibility.Public : Visibility.Private);
        RecipeStep step = original.AddStep(1, "Prepare");
        if (string.Equals(mode, "duplicate-gallery", StringComparison.Ordinal)) {
            original.ReplaceImages([new RecipeImage(asset.Id, asset.Url, 0)]);
            step.ReplaceImages([new RecipeImage(asset.Id, asset.Url, 0)]);
        }
        original.SetManualNutrition(100, 5, 4, 11, 0, 0);
        db.AddRange(owner, viewer, asset, original);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        string connection = db.Database.GetConnectionString()!;
        await using ServiceProvider services = CreateProvider(connection);
        IRecipeReadRepository read = services.GetRequiredService<IRecipeReadRepository>();
        IRecipeWriteRepository write = services.GetRequiredService<IRecipeWriteRepository>();
        IRecipeNutritionWriter nutrition = services.GetRequiredService<IRecipeNutritionWriter>();
        IImageAssetCleanupService cleanup = services.GetRequiredService<IImageAssetCleanupService>();
        IRecipeMutationTransactionRunner runner = services.GetRequiredService<IRecipeMutationTransactionRunner>();
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        string? responseUrl;
        if (duplicate) {
            var copy = new DuplicateRecipeCommandHandler(read, write, nutrition, access, runner, Substitute.For<IRecipeAchievementEvaluationRequest>());
            RecipeModel copied = ResultAssert.Success(await copy.Handle(
                new DuplicateRecipeCommand(viewer.Id.Value, original.Id.Value), CancellationToken.None));
            responseUrl = copied.ImageUrl;
            Assert.Null(copied.ImageAssetId);
            Assert.Empty(copied.Images);
            Assert.Null(Assert.Single(copied.Steps).ImageUrl);
            Assert.Empty(Assert.Single(copied.Steps).Images);
            await using ServiceProvider another = CreateProvider(connection);
            var delete = new DeleteRecipeCommandHandler(another.GetRequiredService<IRecipeReadRepository>(),
                another.GetRequiredService<IRecipeWriteRepository>(), another.GetRequiredService<IImageAssetCleanupService>(),
                access, another.GetRequiredService<IRecipeMutationTransactionRunner>());
            ResultAssert.Success(await delete.Handle(new DeleteRecipeCommand(owner.Id.Value, original.Id.Value), CancellationToken.None));
        } else {
            var update = new UpdateRecipeCommandHandler(read, write, nutrition, cleanup, access,
                services.GetRequiredService<IImageAssetAccessService>(), Substitute.For<IProductMeasurementReadService>(),
                services.GetRequiredService<IRecipeLookupService>(), runner);
            var edit = new UpdateRecipeCommand(owner.Id.Value, original.Id.Value, "Soup", Description: null, ClearDescription: false,
                Comment: null, ClearComment: false, Category: null, ClearCategory: false, ImageUrl: null, ClearImageUrl: string.Equals(mode, "clear-both", StringComparison.Ordinal),
                ImageAssetId: null, ClearImageAssetId: true, PrepTime: null, CookTime: null, Servings: null, "Private",
                CalculateNutritionAutomatically: false, ManualCalories: 100, ManualProteins: 5, ManualFats: 4, ManualCarbs: 11,
                ManualFiber: 0, ManualAlcohol: 0, Steps: null) { ExpectedRevision = original.GetEditRevision() };
            ValidationResult validation = await new UpdateRecipeCommandValidator().ValidateAsync(edit);
            Assert.True(validation.IsValid, validation.ToString());
            responseUrl = ResultAssert.Success(await update.Handle(edit, CancellationToken.None)).ImageUrl;
        }

        Recipe persisted = await db.Recipes.AsNoTracking().AsSplitQuery()
            .Include(recipe => recipe.Images)
            .Include(recipe => recipe.Steps).ThenInclude(item => item.Images)
            .SingleAsync();
        Assert.Null(persisted.ImageAssetId);
        Assert.Null(responseUrl);
        Assert.Null(persisted.ImageUrl);
        Assert.Empty(persisted.Images);
        RecipeStep persistedStep = Assert.Single(persisted.Steps);
        Assert.Null(persistedStep.ImageAssetId);
        Assert.Null(persistedStep.ImageUrl);
        Assert.Empty(persistedStep.Images);
        Assert.False(await db.ImageAssets.AnyAsync(x => x.Id == asset.Id));
        Assert.True(await db.ImageObjectDeletionOutbox.AnyAsync(x => x.ObjectKey == asset.ObjectKey));
    }
}
