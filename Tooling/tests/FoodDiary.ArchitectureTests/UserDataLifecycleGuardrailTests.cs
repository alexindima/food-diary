using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class UserDataLifecycleGuardrailTests {
    private static readonly IReadOnlyDictionary<string, UserDataLifecyclePolicy> ClassifiedRelationships =
        CreateClassifications();

    [Fact]
    public void EveryDirectUserForeignKey_HasAnExplicitLifecycleClassification() {
        string[] actualRelationships = GetDirectUserRelationships();
        string[] missing = [.. actualRelationships.Except(ClassifiedRelationships.Keys, StringComparer.Ordinal)];
        string[] stale = [.. ClassifiedRelationships.Keys.Except(actualRelationships, StringComparer.Ordinal)];

        Assert.True(
            missing.Length == 0 && stale.Length == 0,
            $"Every direct User foreign key must be classified as delete, cascade, anonymize, retain, or reassign.{Environment.NewLine}" +
            $"Missing:{Environment.NewLine}{string.Join(Environment.NewLine, missing)}{Environment.NewLine}" +
            $"Stale:{Environment.NewLine}{string.Join(Environment.NewLine, stale)}");
    }

    [Fact]
    public void RetainedOrReassignedUserData_HasDocumentedRationale() {
        string[] violations = [.. ClassifiedRelationships
            .Where(static entry => entry.Value.Disposition is UserDataDisposition.Retain or UserDataDisposition.Reassign or UserDataDisposition.Anonymize)
            .Where(static entry => string.IsNullOrWhiteSpace(entry.Value.Rationale))
            .Select(static entry => entry.Key)
            .Order(StringComparer.Ordinal)];

        Assert.Empty(violations);
    }

    [Theory]
    [InlineData("Modules/Admin/Infrastructure/Persistence/AdminUserDataPurgeParticipant.cs", "context.AdminImpersonationSessions")]
    [InlineData("Modules/Dietologist/Infrastructure/Persistence/DietologistUserDataPurgeParticipant.cs", "context.ClientTasks")]
    [InlineData("Modules/Identity/Infrastructure/Persistence/Authentication/IdentityUserDataPurgeParticipant.cs", "context.Set<TelegramOperation>()")]
    public void RestrictedUserRelationships_AreHandledByTheirOwners(string path, string target) {
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot(path));
        Assert.Contains(target, source, StringComparison.Ordinal);
        Assert.Contains("ExecuteDeleteAsync", source, StringComparison.Ordinal);
    }

    [Fact]
    public void PurgeParticipants_DoNotSaveOrCommitAndCoordinatorDoesNotAcquireForeignTables() {
        string[] participants = [.. ModuleSourceCatalog.InfrastructureFiles()
            .Where(path => path.EndsWith("UserDataPurgeParticipant.cs", StringComparison.Ordinal))];
        Assert.NotEmpty(participants);
        Assert.Contains(participants, path => path.EndsWith("AtomicCommandReceiptsUserDataPurgeParticipant.cs", StringComparison.Ordinal));
        foreach (string path in participants) {
            string source = File.ReadAllText(path);
            Assert.DoesNotContain("SaveChanges", source, StringComparison.Ordinal);
            Assert.DoesNotContain("BeginTransaction", source, StringComparison.Ordinal);
            Assert.DoesNotContain("CommitAsync", source, StringComparison.Ordinal);
        }
        string coordinator = File.ReadAllText(ArchitectureTestPaths.FromRoot("Modules/Users/Infrastructure/Persistence/Users/UserCleanupService.cs"));
        Assert.Contains("participant.PurgeAsync", coordinator, StringComparison.Ordinal);
        foreach (string table in new[] { "Products", "Recipes", "ImageAssets", "Meals", "AiUsages", "ClientTasks", "HydrationEntries" }) {
            Assert.DoesNotContain("dbContext." + table, coordinator, StringComparison.Ordinal);
        }
    }

    private static IReadOnlyDictionary<string, UserDataLifecyclePolicy> CreateClassifications() {
        string[] cascadeRelationships = [
            "AiQuotaPeriod(UserId):Cascade",
            "AiUsage(UserId):Cascade",
            "FoodRecognitionJob(UserId):Cascade",
            "BillingCancellation(UserId):Cascade",
            "AdminMcpOperation(ActorUserId):Cascade",
            "AdminMcpOperation(TargetUserId):Cascade",
            "AdminMcpQaAccount(UserId):Cascade",
            "FeatureTester(UserId):Cascade",
            "BillingPayment(UserId):Cascade",
            "BillingSubscription(UserId):Cascade",
            "ContentReport(UserId):Cascade",
            "CycleProfile(UserId):Cascade",
            "DiaryFeedbackReceipt(UserId):Cascade",
            "DietologistInvitation(ClientUserId):Cascade",
            "ExerciseEntry(UserId):Cascade",
            "FastingCheckIn(UserId):Cascade",
            "FastingOccurrence(UserId):Cascade",
            "FastingPlan(UserId):Cascade",
            "FastingSession(UserId):Cascade",
            "FavoriteMeal(UserId):Cascade",
            "FavoriteProduct(UserId):Cascade",
            "FavoriteRecipe(UserId):Cascade",
            "HydrationEntry(UserId):Cascade",
            "HydrationOperationReceipt(UserId):Cascade",
            "ImageAsset(UserId):Cascade",
            "Meal(UserId):Cascade",
            "MealRecognitionReceipt(UserId):Cascade",
            "MealPlan(UserId):Cascade",
            "Notification(UserId):Cascade",
            "RecentItem(UserId):Cascade",
            "RecipeComment(UserId):Cascade",
            "RecipeLike(UserId):Cascade",
            "Recommendation(ClientUserId):Cascade",
            "Recommendation(DietologistUserId):Cascade",
            "RecommendationBulkDispatch(ClientUserId):Cascade",
            "RecommendationBulkDispatch(DietologistUserId):Cascade",
            "RecommendationComment(AuthorUserId):Cascade",
            "RecommendationTemplate(DietologistUserId):Cascade",
            "ShoppingList(UserId):Cascade",
            "UserAchievement(UserId):Cascade",
            "UserActivity(UserId):Cascade",
            "UserLessonProgress(UserId):Cascade",
            "UserPreferences(Id):Cascade",
            "UserPrivacyConsentEvent(UserId):Cascade",
            "UserNutritionProfile(Id):Cascade",
            "UserLoginEvent(UserId):Cascade",
            "UserPasskey(UserId):Cascade",
            "UserRefreshTokenSession(UserId):Cascade",
            "UserRole(UserId):Cascade",
            "UserRoleAuditEvent(UserId):Cascade",
            "WaistEntry(UserId):Cascade",
            "WaistGoal(UserId):Cascade",
            "WearableConnection(UserId):Cascade",
            "WearableSyncEntry(UserId):Cascade",
            "WebPushSubscription(UserId):Cascade",
            "AssistantConversation(UserId):Cascade",
            "WeeklyAnalysisWindow(UserId):Cascade",
            "WeeklyGoal(UserId):Cascade",
            "WeeklyNutritionAnalysis(UserId):Cascade",
            "WeightEntry(UserId):Cascade",
            "WeightGoal(UserId):Cascade",
        ];
        Dictionary<string, UserDataLifecyclePolicy> policies = cascadeRelationships.ToDictionary(
            static relationship => relationship,
            static _ => new UserDataLifecyclePolicy(UserDataDisposition.Cascade, string.Empty),
            StringComparer.Ordinal);
        policies.Add("AdminImpersonationSession(ActorUserId):Restrict", new UserDataLifecyclePolicy(UserDataDisposition.Delete, "Impersonation sessions are security credentials and are deleted before the user row."));
        policies.Add("AdminImpersonationSession(TargetUserId):Restrict", new UserDataLifecyclePolicy(UserDataDisposition.Delete, "Impersonation sessions are security credentials and are deleted before the user row."));
        policies.Add("AdminMcpQaAccount(ActorUserId):SetNull", new UserDataLifecyclePolicy(UserDataDisposition.Anonymize,
            "Deleting the operator clears that reference while the QA user's owned slot follows the QA account's retention."));
        policies.Add("ClientTask(ClientUserId):Restrict", new UserDataLifecyclePolicy(UserDataDisposition.Delete, "Client collaboration tasks are removed when either participant is deleted."));
        policies.Add("ClientTask(DietologistUserId):Restrict", new UserDataLifecyclePolicy(UserDataDisposition.Delete, "Client collaboration tasks are removed when either participant is deleted."));
        policies.Add("DietologistInvitation(DietologistUserId):SetNull", new UserDataLifecyclePolicy(UserDataDisposition.Anonymize, "The optional dietologist reference is cleared by the database."));
        policies.Add("UserRoleAuditEvent(ActorUserId):SetNull", new UserDataLifecyclePolicy(UserDataDisposition.Anonymize, "The optional actor reference is cleared while the role audit event follows its configured retention."));
        policies.Add("Product(UserId):Cascade", new UserDataLifecyclePolicy(UserDataDisposition.Reassign, "Only referenced numeric catalog composition is reassigned after redaction of identifying text/images; unrelated content is deleted."));
        policies.Add("Recipe(UserId):Cascade", new UserDataLifecyclePolicy(UserDataDisposition.Reassign, "Only referenced recipe composition is reassigned after redaction of identifying text/images; unrelated content is deleted."));
        return policies;
    }

    private static string[] GetDirectUserRelationships() {
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql("Host=localhost;Database=food_diary_architecture;Username=test;Password=test")
            .Options;
        using var context = new FoodDiaryDbContext(options);

        return [.. context.Model.GetEntityTypes()
            .SelectMany(static entity => entity.GetForeignKeys())
            .Where(static foreignKey => foreignKey.PrincipalEntityType.ClrType == typeof(User))
            .Select(static foreignKey => $"{foreignKey.DeclaringEntityType.ClrType.Name}({string.Join(',', foreignKey.Properties.Select(static property => property.Name))}):{foreignKey.DeleteBehavior}")
            .Order(StringComparer.Ordinal)];
    }

    private enum UserDataDisposition {
        Delete = 0,
        Cascade = 1,
        Anonymize = 2,
        Retain = 3,
        Reassign = 4,
    }

    [ExcludeFromCodeCoverage]
    private sealed record UserDataLifecyclePolicy(
        UserDataDisposition Disposition,
        string Rationale);
}
