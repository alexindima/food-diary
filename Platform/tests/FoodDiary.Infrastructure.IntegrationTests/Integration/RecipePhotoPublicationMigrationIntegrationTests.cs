using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class RecipePhotoPublicationMigrationIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    private const string BeforePrivateUploads = "20261119211057_AddRecipePublicationModeration";
    private const string BeforeActiveReferences = "20261216002626_TrackRenewalAttemptsAndAiUsageEstimates";

    [RequiresDockerFact]
    public async Task Upgrade_BlocksMissingCurrentImagesAndProtectsOnlyCurrentReferencesAfterRecoveryAsync() {
        await using FoodDiaryDbContext database = databaseFixture.CreateDbContext(await databaseFixture.CreateIsolatedDatabaseAsync());
        await database.GetService<IMigrator>().MigrateAsync(BeforeActiveReferences);
        var author = User.Create("active-image@example.test", "hash");
        var recipe = Recipe.Create(author.Id, "Draft", 2);
        var photo = ImageAsset.Create(author.Id, "draft/cover.jpg", "https://example.test/cover.jpg", keepPrivate: true);
        photo.Confirm();
        var expiredPhotoId = Guid.NewGuid();
        RecipePublicationRevision draft = Revision(current: true);
        RecipePublicationRevision history = Revision(current: false);
        await InitialBaselineUserFixture.InsertAccountsAsync(database, author);
        await InitialBaselineRecipeFixture.InsertAsync(database, recipe);
        database.AddRange(draft, history);
        await database.SaveChangesAsync();
        await database.Database.ExecuteSqlAsync($"""
            INSERT INTO "RecipePublicationImageReferences" ("RevisionId", "AssetId")
            VALUES ({draft.Id}, {photo.Id.Value}), ({history.Id}, {expiredPhotoId})
            """);

        PostgresException error = await Assert.ThrowsAsync<PostgresException>(() => database.Database.MigrateAsync());
        Assert.Contains("Current recipe publication references a missing image", error.MessageText, StringComparison.Ordinal);
        Assert.True(await database.Set<RecipePublicationRevision>().AsNoTracking()
            .AnyAsync(item => item.Id == draft.Id && item.IsCurrent));

        database.ImageAssets.Add(photo);
        await database.SaveChangesAsync();
        await database.Database.MigrateAsync();
        List<RecipePublicationImageReference> references = await database.Set<RecipePublicationImageReference>().AsNoTracking().ToListAsync();
        RecipePublicationImageReference active = Assert.Single(references, item => item.RevisionId == draft.Id);
        RecipePublicationImageReference retired = Assert.Single(references, item => item.RevisionId == history.Id);
        Assert.Multiple(
            () => Assert.Equal(photo.Id, active.AssetId),
            () => Assert.Equal(photo.Id, active.ActiveAssetId),
            () => Assert.Equal(expiredPhotoId, retired.AssetId.Value),
            () => Assert.Null(retired.ActiveAssetId),
            () => Assert.False(database.Database.HasPendingModelChanges()));

        RecipePublicationRevision Revision(bool current) => new() {
            Id = Guid.NewGuid(),
            RecipeId = recipe.Id,
            OwnerId = author.Id.Value,
            PolicyVersionId = Guid.NewGuid(),
            ChangeJson = "{}",
            ContentJson = "{}",
            CreatedAt = DateTimeOffset.UtcNow,
            IsCurrent = current,
            Status = current ? "Pending" : "Superseded",
        };
    }

    [RequiresDockerFact]
    public async Task Upgrade_PreservesConfirmedLegacyAssetsAsPublicAsync() {
        await using FoodDiaryDbContext database = databaseFixture.CreateDbContext(await databaseFixture.CreateIsolatedDatabaseAsync());
        await database.GetService<IMigrator>().MigrateAsync(BeforePrivateUploads);
        var author = User.Create("legacy-photo@example.test", "hash");
        await InitialBaselineUserFixture.InsertAccountsAsync(database, author);

        var legacy = ImageAsset.Create(author.Id, "legacy/cover.jpg", "https://cdn.example.com/legacy/cover.jpg");
        await database.Database.ExecuteSqlAsync($"""
            INSERT INTO "ImageAssets" ("Id", "UserId", "ObjectKey", "Url", "IsConfirmed", "CreatedOnUtc")
            VALUES ({legacy.Id.Value}, {author.Id.Value}, {legacy.ObjectKey}, {legacy.Url}, TRUE, {legacy.CreatedOnUtc})
            """, CancellationToken.None);

        await database.Database.MigrateAsync();
        ImageAsset migrated = await database.ImageAssets.AsNoTracking().SingleAsync(asset => asset.Id == legacy.Id);

        Assert.Multiple(
            () => Assert.True(migrated.IsConfirmed),
            () => Assert.False(migrated.IsPrivate),
            () => Assert.Equal(legacy.Url, migrated.Url),
            () => Assert.False(database.Database.HasPendingModelChanges()));
    }
}
