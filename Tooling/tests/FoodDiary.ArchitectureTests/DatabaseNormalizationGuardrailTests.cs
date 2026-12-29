using System.Text.RegularExpressions;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Recipes.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed partial class DatabaseNormalizationGuardrailTests {
    // ADR 0037: immutable operation outcomes depend on the whole owner/operation key.
    // These receipts are not link tables and survive deletion of the recorded entry.
    private static readonly HashSet<string> AllowedCompositeKeyFacts = [with(StringComparer.Ordinal),
        // ADR 0071. An operation ID is unique only within an owner. The charge and outcome
        // describe the complete (UserId, OperationId) dispatch and survive conversation erasure.
        "AssistantReceipt.Ambiguous",
        "AssistantReceipt.InputTokens",
        "AssistantReceipt.Microusd",
        "AssistantReceipt.OutputTokens",
        "AssistantReceipt.PriceVersion",
        "AssistantReceipt.PromptVersion",
        "AssistantReceipt.Published",
        "AssistantReceipt.ReservedAtUtc",
        "AssistantReceipt.Settled",
        "HydrationOperationReceipt.AmountMl",
        "HydrationOperationReceipt.EntryId",
        "HydrationOperationReceipt.TimestampUtc",
        // A category can have a different label, icon and color in each locale.
        // These values belong to the complete (Locale, Category) key.
        "LessonCategoryDefinition.Color",
        "LessonCategoryDefinition.Icon",
        "LessonCategoryDefinition.Label",
        // Minute and day counters can start at the same UTC instant. The request count belongs
        // to the full provider, start time, and window size key.
        "RecipeModerationBudget.Requests",
        // Only a live (revision, image) pair protects the asset. Its history survives release.
        "RecipePublicationImageReference.ActiveAssetId",
    ];

    private static readonly HashSet<string> AllowedDocumentColumns = [with(StringComparer.Ordinal),
        // ADRs 0070/0071. Each revision is one bounded, replaceable context. The independent
        // allowance checkpoint survives a content wipe. Both are read and written atomically,
        // with owner, revision and itemized dispatch receipts stored relationally.
        "AssistantConversation.Content",
        "AssistantConversation.Allowance",
        "BillingPayment.ProviderMetadataJson",
        "BillingSubscription.ProviderMetadataJson",
        "BillingWebhookEvent.PayloadJson",
        // Durable inbox retries need the already signature-verified provider event; it is opaque transport evidence, not queryable business data.
        "BillingWebhookEvent.ParsedEventJson",
        // User-entered symptom tags are small per-entry annotations, not shared facts or reporting dimensions.
        "CycleSymptomEntry.TagsJson",
        "Notification.PayloadJson",
        // Each submitted revision binds to a fixed rule version. The document holds the version's
        // supported category lists and sampling settings, which are read together.
        "RecipePublicationPolicy.RulesJson",
        // A revision captures the proposed public edit and the exact input reviewed by providers.
        // The worker applies and reviews these snapshots as whole documents. Media references remain relational.
        "RecipePublicationRevision.ChangeJson",
        "RecipePublicationRevision.ContentJson",
        // Per-provider evidence has sparse, model-specific categories. Keep the primary and
        // observation results as the two audit documents attached to this revision.
        "RecipePublicationRevision.PrimaryResult",
        "RecipePublicationRevision.ShadowResult",
        // User-owned display preferences moved with their existing opaque layout document in ADR 0052.
        "UserPreferences.DashboardLayoutJson",
        // Immutable, versioned report documents preserve exactly the reviewed response and
        // display evidence. Period identity, authorization and scheduling remain relational.
        "WeeklyNutritionAnalysis.FactsJson",
        "WeeklyNutritionAnalysis.VerifiedResultJson",
    ];

    private static readonly HashSet<string> AllowedSnapshotColumns = [with(StringComparer.Ordinal),
        "FavoriteMeal.Name",
        "FavoriteProduct.Name",
        "FavoriteRecipe.Name",
        "ShoppingListItem.Category",
        "ShoppingListItem.Name",
        "UserRoleAuditEvent.RoleName",
    ];

    private static readonly HashSet<string> AllowedDerivedColumns = [with(StringComparer.Ordinal),
        "AiUsage.TotalTokens",
        "Meal.ManualAlcohol",
        "Meal.ManualCalories",
        "Meal.ManualCarbs",
        "Meal.ManualFats",
        "Meal.ManualFiber",
        "Meal.ManualProteins",
        "Meal.TotalAlcohol",
        "Meal.TotalCalories",
        "Meal.TotalCarbs",
        "Meal.TotalFats",
        "Meal.TotalFiber",
        "Meal.TotalProteins",
        "Recipe.ManualAlcohol",
        "Recipe.ManualCalories",
        "Recipe.ManualCarbs",
        "Recipe.ManualFats",
        "Recipe.ManualFiber",
        "Recipe.ManualProteins",
        "Recipe.TotalAlcohol",
        "Recipe.TotalCalories",
        "Recipe.TotalCarbs",
        "Recipe.TotalFats",
        "Recipe.TotalFiber",
        "Recipe.TotalProteins",
        // The administrator supplies these independent grant facts on the owning user.
        "User.ManualPremiumEndsAtUtc",
        "User.ManualPremiumReason",
    ];

    private static readonly HashSet<string> AllowedRawSqlDocumentColumns = [with(StringComparer.Ordinal),
        "Services/MailInbox/FoodDiary.MailInbox.Infrastructure/Services/NpgsqlInboundMailStore.cs:to_recipients_json",
        "Services/MailRelay/FoodDiary.MailRelay.Infrastructure/Services/MailRelayQueueSchema.cs:to_recipients_json",
    ];

    private static readonly BusinessKeyExpectation[] ExpectedBusinessKeys = [
        new("User", ["Email"]),
        new("User", ["TelegramUserId"]),
        new("Role", ["Name"]),
        new("UserRole", ["UserId", "RoleId"]),
        new("WeightEntry", ["UserId", "Date"]),
        new("WaistEntry", ["UserId", "Date"]),
        new("RecentItem", ["UserId", "ItemType", "ItemId"]),
        new("RecipeLike", ["UserId", "RecipeId"]),
        new("RecipeModerationBudget", ["Provider", "WindowStart", "WindowSeconds"]),
        new("LessonCategoryDefinition", ["Locale", "Category"]),
        new("UserLessonProgress", ["UserId", "LessonId"]),
        new("FavoriteMeal", ["UserId", "MealId"]),
        new("FavoriteProduct", ["UserId", "ProductId"]),
        new("FavoriteRecipe", ["UserId", "RecipeId"]),
        new("WearableConnection", ["UserId", "Provider"]),
        new("WearableSyncEntry", ["UserId", "Provider", "SourceRevision", "DataType", "Date"]),
        new("BillingSubscription", ["UserId"]),
        new("BillingSubscription", ["Provider", "ExternalCustomerId"]),
        new("BillingSubscription", ["Provider", "ExternalSubscriptionId"]),
        new("BillingPayment", ["Provider", "ExternalPaymentId"]),
        new("BillingWebhookEvent", ["Provider", "EventId"]),
        new("EmailTemplate", ["Key", "Locale"]),
        new("AiPromptTemplate", ["Key", "Locale"]),
        new("MealPlanDay", ["MealPlanId", "DayNumber"]),
        new("FastingOccurrence", ["PlanId", "SequenceNumber"]),
        new("UsdaFoodNutrient", ["FdcId", "NutrientId"]),
        new("DailyReferenceValue", ["NutrientId", "AgeGroup", "Gender"]),
    ];

    [Fact]
    public void FirstNormalForm_DocumentColumnsRemainExplicitlyApproved() {
        string[] violations = [.. RelationalEntityTypes()
            .SelectMany(entity => entity.GetProperties()
                .Where(IsPersistedApplicationColumn)
                .Where(IsDocumentShapedColumn)
                .Select(property => FormatProperty(entity, property)))
            .Where(column => !AllowedDocumentColumns.Contains(column))
            .Order(StringComparer.Ordinal)];

        Assert.True(
            violations.Length == 0,
            "New document-shaped columns weaken the relational 1NF guardrail. Normalize the data, or add an explicit exception with a product reason. Violations:" +
            Environment.NewLine +
            string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void FirstNormalForm_RawSqlSchemasDoNotIntroduceUnapprovedJsonColumns() {
        string[] violations = [.. SourceScanner.SourceFiles([
                ArchitectureTestPaths.FromRoot("Services/MailInbox/FoodDiary.MailInbox.Infrastructure"),
                ArchitectureTestPaths.FromRoot("Services/MailRelay/FoodDiary.MailRelay.Infrastructure"),
            ])
            .SelectMany(ReadRawSqlJsonColumns)
            .Where(column => !AllowedRawSqlDocumentColumns.Contains(column))
            .Order(StringComparer.Ordinal)];

        Assert.True(
            violations.Length == 0,
            "Raw SQL schemas should not add JSON columns without an explicit normalization exception. Violations:" +
            Environment.NewLine +
            string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void Moderation_OnlyTheActiveReferenceRestrictsImageDeletion() {
        IEntityType reference = Assert.Single(RelationalEntityTypes(), entity => entity.ClrType == typeof(RecipePublicationImageReference));
        IForeignKey link = Assert.Single(reference.GetForeignKeys(), key => key.PrincipalEntityType.ClrType.Name is "ImageAsset");
        IProperty asset = Assert.Single(link.Properties);
        Assert.Equal(nameof(RecipePublicationImageReference.ActiveAssetId), asset.Name);
        Assert.True(asset.IsNullable);
        Assert.True(link.DeleteBehavior is DeleteBehavior.ClientNoAction or DeleteBehavior.Restrict or DeleteBehavior.NoAction);
        Assert.Contains(reference.FindPrimaryKey()!.Properties, property => property.Name is nameof(RecipePublicationImageReference.AssetId));
    }

    [Fact]
    public void SecondNormalForm_CompositePrimaryKeyTablesDoNotCarryNonKeyFacts() {
        string[] violations = [.. RelationalEntityTypes()
            .Where(static entity => entity.FindPrimaryKey()?.Properties.Count > 1)
            .SelectMany(entity => {
                var keyProperties = entity.FindPrimaryKey()!.Properties.ToHashSet();

                return entity.GetProperties()
                    .Where(property => !keyProperties.Contains(property))
                    .Where(IsPersistedApplicationColumn)
                    .Select(property => FormatProperty(entity, property))
                    .Where(column => !AllowedCompositeKeyFacts.Contains(column));
            })
            .Order(StringComparer.Ordinal)];

        Assert.True(
            violations.Length == 0,
            "Composite-key link tables should not carry non-key facts unless the dependency is intentionally modeled elsewhere. Violations:" +
            Environment.NewLine +
            string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void ThirdNormalForm_SnapshotColumnsRemainExplicitlyApproved() {
        string[] violations = [.. RelationalEntityTypes()
            .SelectMany(entity => FindSnapshotLikeColumns(entity)
                .Select(property => FormatProperty(entity, property)))
            .Where(column => !AllowedSnapshotColumns.Contains(column))
            .Order(StringComparer.Ordinal)];

        Assert.True(
            violations.Length == 0,
            "Columns that duplicate facts reachable through a foreign key should be deliberate snapshots/audit data. Violations:" +
            Environment.NewLine +
            string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void ThirdNormalForm_DerivedColumnsRemainExplicitlyApproved() {
        string[] violations = [.. RelationalEntityTypes()
            .SelectMany(entity => entity.GetProperties()
                .Where(IsPersistedApplicationColumn)
                .Where(IsDerivedColumn)
                .Select(property => FormatProperty(entity, property)))
            .Where(column => !AllowedDerivedColumns.Contains(column))
            .Order(StringComparer.Ordinal)];

        Assert.True(
            violations.Length == 0,
            "Columns that cache derived values should be deliberate performance/product denormalizations. Violations:" +
            Environment.NewLine +
            string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void BcnfStyle_BusinessKeysStayUnique() {
        var entityTypes = RelationalEntityTypes()
            .ToDictionary(static entity => entity.ClrType.Name, StringComparer.Ordinal);

        string[] violations = [.. ExpectedBusinessKeys
            .Where(expectation => !HasUniqueKey(entityTypes, expectation))
            .Select(expectation => $"{expectation.EntityName}({string.Join(", ", expectation.PropertyNames)})")
            .Order(StringComparer.Ordinal)];

        Assert.True(
            violations.Length == 0,
            "Expected business determinants should stay backed by primary keys or unique indexes. Missing unique keys:" +
            Environment.NewLine +
            string.Join(Environment.NewLine, violations));
    }

    [Theory]
    [InlineData("FoodDiary.Modules.Users.Domain.Entities", true)]
    [InlineData("FoodDiary.Modules.Ai.Domain.Entities", true)]
    [InlineData("FoodDiary.Modules.Admin.Domain.Entities", true)]
    [InlineData("FoodDiary.Modules.Ai.PersistenceModel", false)]
    [InlineData("FoodDiary.Modules.Ai.Domain.EntitiesHelpers", false)]
    public void DomainEntityDiscovery_RecognizesCanonicalModuleNamespaces(string value, bool expected) =>
        Assert.Equal(expected, IsDomainEntityNamespace(value));

    private static bool IsDomainEntityNamespace(string? value) =>
        value?.Split('.') is ["FoodDiary", "Domain", "Entities", ..]
            or ["FoodDiary", "Modules", _, "Domain", "Entities", ..];

    private static IReadOnlyList<IEntityType> RelationalEntityTypes() {
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql("Host=localhost;Database=food_diary_architecture;Username=test;Password=test")
            .Options;

        using var context = new FoodDiaryDbContext(options);

        return context.Model.GetEntityTypes()
            .Where(static entity => IsDomainEntityNamespace(entity.ClrType.Namespace))
            .Where(static entity => !entity.IsOwned())
            .OrderBy(static entity => entity.ClrType.FullName, StringComparer.Ordinal)
            .ToArray();
    }

    private static bool IsPersistedApplicationColumn(IProperty property) =>
        !property.IsShadowProperty() &&
        !property.IsIndexerProperty() &&
        !property.Name.Equals("xmin", StringComparison.Ordinal) &&
        property.DeclaringType is IEntityType declaringEntity &&
        property.GetColumnName(StoreObjectIdentifier.Table(declaringEntity.GetTableName()!, declaringEntity.GetSchema())) is not null;

    private static bool IsDocumentShapedColumn(IProperty property) {
        string columnType = property.GetColumnType();
        if (columnType?.Contains("json", StringComparison.OrdinalIgnoreCase) == true) {
            return true;
        }

        return property.Name.EndsWith("Json", StringComparison.Ordinal) ||
               property.Name.EndsWith("Jsonb", StringComparison.Ordinal) ||
               property.Name.EndsWith("Csv", StringComparison.Ordinal);
    }

    private static bool IsDerivedColumn(IProperty property) =>
        property.Name.StartsWith("Total", StringComparison.Ordinal) ||
        property.Name.StartsWith("Manual", StringComparison.Ordinal);

    private static IEnumerable<IProperty> FindSnapshotLikeColumns(IEntityType entity) {
        var foreignKeyStems = entity.GetForeignKeys()
            .SelectMany(static key => key.Properties)
            .Select(static property => property.Name)
            .Where(static name => name.EndsWith("Id", StringComparison.Ordinal))
            .Select(static name => name[..^2])
            .ToHashSet(StringComparer.Ordinal);

        foreach (IProperty? property in entity.GetProperties().Where(IsPersistedApplicationColumn)) {
            if (property.ClrType != typeof(string)) {
                continue;
            }

            if (foreignKeyStems.Any(stem => property.Name.Equals($"{stem}Name", StringComparison.Ordinal))) {
                yield return property;
                continue;
            }

            if (property.Name is "Name" or "Category" &&
                foreignKeyStems.Overlaps(["Product", "Recipe", "Meal"])) {
                yield return property;
            }
        }
    }

    private static bool HasUniqueKey(
        IReadOnlyDictionary<string, IEntityType> entityTypes,
        BusinessKeyExpectation expectation) {
        if (!entityTypes.TryGetValue(expectation.EntityName, out IEntityType? entity)) {
            return false;
        }

        string[] expected = [.. expectation.PropertyNames.Order(StringComparer.Ordinal)];

        IKey? primaryKey = entity.FindPrimaryKey();
        if (primaryKey is not null && PropertyNamesMatch(primaryKey.Properties, expected)) {
            return true;
        }

        return entity.GetIndexes()
            .Any(index => index.IsUnique && PropertyNamesMatch(index.Properties, expected));
    }

    private static bool PropertyNamesMatch(IReadOnlyList<IPropertyBase> properties, string[] expected) {
        string[] actual = [.. properties
            .Select(static property => property.Name)
            .Order(StringComparer.Ordinal)];

        return actual.SequenceEqual(expected, StringComparer.Ordinal);
    }

    private static IEnumerable<string> ReadRawSqlJsonColumns(string path) {
        string relativePath = Path.GetRelativePath(ArchitectureTestPaths.RepositoryRoot, path)
            .Replace(Path.DirectorySeparatorChar, '/');

        foreach (string line in File.ReadLines(path)) {
            Match declaration = SqlJsonTypeToken().Match(line.TrimStart());
            if (declaration.Success) {
                yield return $"{relativePath}:{declaration.Groups["column"].Value}";
            }
        }
    }

    [Theory]
    [InlineData("details jsonb not null,", true)]
    [InlineData("details json,", true)]
    [InlineData("details pg_catalog.jsonb[]", true)]
    [InlineData("join unread on recipients @> jsonb_build_array(address)", false)]
    [InlineData("select address, recipients::jsonb as payload", false)]
    public void RawSqlDocumentScan_RecognizesTypeTokens(string line, bool expected) {
        Assert.Equal(expected, SqlJsonTypeToken().IsMatch(line));
    }

    [GeneratedRegex(@"^(?<column>""[^""]+""|[a-z_][a-z0-9_$]*)[ \t]+(?:pg_catalog\.)?jsonb?(?:\[\])?(?=\s|[,)]|$)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, matchTimeoutMilliseconds: 1000)]
    private static partial Regex SqlJsonTypeToken();

    private static string FormatProperty(IEntityType entity, IProperty property) =>
        $"{entity.ClrType.Name}.{property.Name}";

    [ExcludeFromCodeCoverage]
    private sealed record BusinessKeyExpectation(string EntityName, string[] PropertyNames);
}
