using FoodDiary.Modules.Images.Service.Contracts.Commands.CleanupOrphanImages;
using FoodDiary.Modules.Images.Service.Contracts.Commands.ProcessOwnedImageDeletions;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Images.Service.Contracts.Models;
using Microsoft.EntityFrameworkCore.Metadata;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using System.Reflection;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class ModuleAggregateIsolationTests {
    [Fact]
    public void DomainState_DoesNotContainForeignEntitiesEvenInCollections() {
        string[] violations = [.. ModuleDomainAssemblyCatalog.LoadAssemblies().SelectMany(assembly => assembly.GetTypes())
            .SelectMany(type => type.GetFields(BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly)
                .SelectMany(field => TypeClosure(field.FieldType)
                    .Where(target => IsEntity(target) && target.Assembly != type.Assembly)
                    .Select(target => $"{type.FullName}.{field.Name} -> {target.FullName}")))
            .Order(StringComparer.Ordinal)];
        Assert.Empty(violations);
    }

    [Fact]
    public void EfNavigations_DoNotTraverseModuleOwners() {
        using FoodDiaryDbContext context = CreateContext();
        string[] violations = [.. context.Model.GetEntityTypes()
            .SelectMany(entity => entity.GetNavigations())
            .Where(navigation => !string.Equals(ModuleOwner(navigation.DeclaringEntityType.ClrType), ModuleOwner(navigation.TargetEntityType.ClrType), StringComparison.Ordinal))
            .Select(navigation => $"{navigation.DeclaringEntityType.ClrType.Name}.{navigation.Name} -> {navigation.TargetEntityType.ClrType.Name}")
            .Order(StringComparer.Ordinal)];
        Assert.Empty(violations);
    }

    [Fact]
    public void ScalarBoundaryMappings_RequireNoRelationalMigration() {
        using FoodDiaryDbContext context = CreateContext();
        Assert.False(context.Database.HasPendingModelChanges());
    }

    [Theory]
    [InlineData("EmailTemplates", "EmailTemplate", "EmailTemplateRevision", "EmailTemplates", "EmailTemplateRevisions")]
    [InlineData("AiPromptTemplates", "AiPromptTemplate", "AiPromptRevision", "AiPromptTemplates", "AiPromptRevisions")]
    public void TemplateRelocation_PreservesExistingTablesAndRevisionOwnership(
        string module, string templateName, string revisionName, string templateTable, string revisionTable) {
        using FoodDiaryDbContext context = CreateContext();
        IEntityType template = Assert.Single(context.Model.GetEntityTypes(), entity => string.Equals(entity.ClrType.Name, templateName, StringComparison.Ordinal));
        IEntityType revision = Assert.Single(context.Model.GetEntityTypes(), entity => string.Equals(entity.ClrType.Name, revisionName, StringComparison.Ordinal));
        IForeignKey? ownership = revision.FindOwnership();
        Assert.NotNull(ownership);
        Assert.Multiple(
            () => Assert.Equal($"FoodDiary.Modules.{module}.Domain.Entities.{templateName}", template.ClrType.FullName),
            () => Assert.Equal($"FoodDiary.Modules.{module}.Domain.Entities.{revisionName}", revision.ClrType.FullName),
            () => Assert.Equal(templateTable, template.GetTableName()),
            () => Assert.Equal(revisionTable, revision.GetTableName()),
            () => Assert.Same(template, ownership.PrincipalEntityType),
            () => Assert.Equal("TemplateId", Assert.Single(ownership.Properties).Name),
            () => Assert.Equal(DeleteBehavior.Cascade, ownership.DeleteBehavior));
    }

    [Fact]
    public void ImageForeignKeys_NeverNullForeignReferencesDuringDeletion() {
        using FoodDiaryDbContext context = CreateContext();
        IForeignKey[] imageLinks = [.. context.Model.GetEntityTypes().SelectMany(entity => entity.GetForeignKeys())
            .Where(key => string.Equals(key.PrincipalEntityType.ClrType.Name, "ImageAsset", StringComparison.Ordinal))];
        Assert.Equal(12, imageLinks.Length);
        IForeignKey publication = Assert.Single(imageLinks, key =>
            string.Equals(key.DeclaringEntityType.ClrType.Name, "RecipePublicationImageReference", StringComparison.Ordinal));
        Assert.Equal("ActiveAssetId", Assert.Single(publication.Properties).Name);
        Assert.Equal("FK_RecipePublicationImages_ActiveAsset", publication.GetConstraintName());
        Assert.False(publication.IsRequired);
        Assert.Contains(imageLinks, key => string.Equals(key.DeclaringEntityType.ClrType.Name, "RecipeImage", StringComparison.Ordinal));
        Assert.Contains(imageLinks, key => string.Equals(key.DeclaringEntityType.GetTableName(), "RecipeStepImages", StringComparison.Ordinal));
        Assert.Contains(imageLinks, key => string.Equals(key.DeclaringEntityType.ClrType.Name, "FoodRecognitionJobImage", StringComparison.Ordinal));
        Assert.All(imageLinks, key => Assert.Equal(DeleteBehavior.ClientNoAction, key.DeleteBehavior));
    }

    [Fact]
    public void LegacyImagesContracts_ContainsOnlyTheDomainIdentifier() =>
        Assert.Equal([typeof(ImageAssetId)], typeof(ImageAssetId).Assembly.GetExportedTypes());

    [Fact]
    public void ImagesServiceContracts_ExposeOnlyAggregateFreeCapabilities() {
        Assembly assembly = typeof(ImageAssetReadModel).Assembly;
        Assert.Equal(
            new[] {
                typeof(CleanupOrphanImagesCommand),
                typeof(ImageCleanupResult),
                typeof(ProcessOwnedImageDeletionsCommand),
                typeof(DeleteImageAssetResult),
                typeof(DeleteImageAssetResult.Removed),
                typeof(DeleteImageAssetResult.Refused),
                typeof(IImageAssetAccessService),
                typeof(IImageAssetCleanupService),
                typeof(IImageAssetContentService),
                typeof(IImageAssetOwnershipService),
                typeof(IPrivateImageUploadService),
                typeof(IRecipeImagePromotionService),
                typeof(ImageAssetReadModel),
                typeof(ImageAssetIdParser),
                typeof(ImageAssetResolution),
                typeof(ImageAssetResolution.Resolved),
                typeof(ImageAssetResolution.Unresolved),
                typeof(ImageAssetResolver),
            }.OrderBy(type => type.FullName, StringComparer.Ordinal),
            assembly.GetExportedTypes().OrderBy(type => type.FullName, StringComparer.Ordinal));
        Assert.DoesNotContain(assembly.GetReferencedAssemblies(), reference =>
            reference.Name!.EndsWith(".Domain", StringComparison.Ordinal) ||
            reference.Name.EndsWith(".Application.Abstractions", StringComparison.Ordinal));
        Assert.All(assembly.GetExportedTypes().SelectMany(type => type.GetMethods()), method => {
            Assert.DoesNotContain(TypeClosure(method.ReturnType), IsEntity);
            Assert.All(method.GetParameters(), parameter => Assert.DoesNotContain(TypeClosure(parameter.ParameterType), IsEntity));
        });
    }

    private static string ModuleOwner(Type type) {
        string assembly = type.Assembly.GetName().Name!;
        const string prefix = "FoodDiary.Modules.";
        return assembly.StartsWith(prefix, StringComparison.Ordinal) ? assembly[prefix.Length..].Split('.')[0] : assembly;
    }

    private static FoodDiaryDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql("Host=localhost;Database=food_diary_architecture;Username=test;Password=test").Options);

    private static IEnumerable<Type> TypeClosure(Type type) {
        yield return type;
        if (type.HasElementType) {
            foreach (Type nested in TypeClosure(type.GetElementType()!)) { yield return nested; }
        }
        foreach (Type argument in type.GetGenericArguments()) {
            foreach (Type nested in TypeClosure(argument)) { yield return nested; }
        }
    }

    private static bool IsEntity(Type type) {
        for (Type? candidate = type; candidate is not null; candidate = candidate.BaseType) {
            if (candidate.IsGenericType && candidate.GetGenericTypeDefinition() == typeof(Entity<>)) { return true; }
        }
        return false;
    }
}
