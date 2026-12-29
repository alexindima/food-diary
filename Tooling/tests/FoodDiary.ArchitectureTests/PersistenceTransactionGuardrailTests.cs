using System.Globalization;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class PersistenceTransactionGuardrailTests {
    [Fact]
    public void PersistenceRepositories_UseTimeProviderInsteadOfDirectUtcNow() {
        string[] persistenceRoots = [
            ArchitectureTestPaths.FromRoot("FoodDiary.Infrastructure", "Persistence"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.Runtime", "Persistence"),
        ];

        string[] violations = SourceScanner.FindLinePatternViolations(persistenceRoots, [
            "DateTime.UtcNow",
            "DateTimeOffset.UtcNow",
        ]);

        Assert.Empty(violations);
    }

    [Fact]
    public void PersistenceSaveChangesAsyncUsage_StaysInsideCurrentExplicitAllowlist() {
        string persistenceRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Infrastructure", "Persistence");
        string mealsContext = ArchitectureTestPaths.FromRoot("Modules", "Meals", "Infrastructure", "Persistence", "MealsDbContext.cs");
        string[] allowedFiles = [
            ArchitectureTestPaths.FromRoot("Modules", "Ai", "Infrastructure", "Persistence", "FoodRecognitionJobStore.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Admin", "Infrastructure", "Integrations", "MailInbox", "BugAcknowledgementReceipts.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Ai", "Infrastructure", "Persistence", "AiQuotaRepository.cs"),
            // Framework save override translates exact provider conflicts; the shared unit of work still owns completion.
            ArchitectureTestPaths.FromRoot("Modules", "AiPromptTemplates", "Infrastructure", "Persistence", "AiPromptTemplatesDbContext.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "BodyMetrics", "Infrastructure", "Persistence", "BodyMetricsDbContext.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "MealPlanning", "Infrastructure", "Persistence", "MealPlanningDbContext.cs"),
            mealsContext,
            ArchitectureTestPaths.FromRoot("Modules", "Fasting", "Infrastructure", "Persistence", "FastingDbContext.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "ContentReports", "Infrastructure", "Persistence", "ContentReportsDbContext.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "ContentReports", "Infrastructure", "Persistence", "ContentReportsDbContext.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Images", "Infrastructure", "Persistence", "Images", "ImageAssetCleanupBatch.cs"),
            // Flush detached links through the shared unit of work before checking cross-module usage.
            ArchitectureTestPaths.FromRoot("Modules", "Products", "Infrastructure", "Persistence", "Products", "EfProductMutationTransactionRunner.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Recipes", "Infrastructure", "Persistence", "Recipes", "EfRecipeMutationTransactionRunner.cs"),
            // ImageStorageTransactionBoundaryTests requires the delete fence to delegate to the framework exactly once.
            ArchitectureTestPaths.FromRoot("Modules", "Images", "Infrastructure", "Persistence", "ImagesDbContext.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.Runtime", "Persistence", "EfUnitOfWork.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.Runtime", "Persistence", "SharedPersistenceDbContext.Session.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.Runtime", "Persistence", "Shared", "ModuleContextSaveCoordinator.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.Runtime", "Persistence", "Shared", "EfModuleSessionCoordinator.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Meals", "Infrastructure", "Persistence", "Meals", "EfMealRecognitionTransactionRunner.cs"),
            // Release the source's unique Telegram keys before assigning them to the target in the same transaction.
            ArchitectureTestPaths.FromRoot("Modules", "Users", "Infrastructure", "Persistence", "Users", "UserTelegramDiaryTransfer.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Outbox.Infrastructure", "Persistence", "OutboxProcessingEngine.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Outbox.Infrastructure", "Persistence", "OutboxMessageClaimer.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.Runtime", "Persistence", "Outbox", "OutboxDeadLetterReplayService.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "RecentItems", "Infrastructure", "Persistence", "RecentItems", "PostCommitRecentItemUsageRecorder.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.Runtime", "Persistence", "Shared", "EfModuleTransactionCoordinator.cs"),
        ];

        HashSet<string> allowed = allowedFiles.ToHashSet(StringComparer.OrdinalIgnoreCase);

        string[] violations = [.. ModuleSourceCatalog.InfrastructureFiles()
            .Where(path => !allowed.Contains(path))
            .SelectMany(path => SourceScanner.ReadCodeLines(path)
                .Select((line, index) => new { path, index, line }))
            .Where(entry => entry.line.Contains("SaveChangesAsync(", StringComparison.Ordinal))
            .Select(entry => string.Create(
                CultureInfo.InvariantCulture,
                $"{Path.GetRelativePath(ArchitectureTestPaths.RepositoryRoot, entry.path)}:{entry.index + 1}"))
            .Order(StringComparer.Ordinal)];

        Assert.Empty(violations);

        // Meals translates a duplicate plan entry into a concurrency conflict during the shared save.
        CompilationUnitSyntax root = CSharpSyntaxTree.ParseText(File.ReadAllText(mealsContext)).GetCompilationUnitRoot();
        InvocationExpressionSyntax save = Assert.Single(root.DescendantNodes().OfType<InvocationExpressionSyntax>(),
            static call => call.Expression is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "SaveChangesAsync" }
                or IdentifierNameSyntax { Identifier.ValueText: "SaveChangesAsync" });
        Assert.Equal("base.SaveChangesAsync", save.Expression.ToString());
        MethodDeclarationSyntax method = Assert.Single(save.Ancestors().OfType<MethodDeclarationSyntax>());
        Assert.Equal("SaveChangesAsync", method.Identifier.ValueText);
        Assert.Contains(method.Modifiers, static modifier => modifier.IsKind(SyntaxKind.OverrideKeyword));
    }

    [Fact]
    public void InfrastructureManualTransactionUsage_StaysInsideCurrentExplicitAllowlist() {
        string infrastructureRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Infrastructure");
        string[] allowedFiles = [
            // ADR 0052 shared runtime owns bounded read snapshots and uncertain COMMIT verification.
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.Runtime", "Persistence", "Shared", "EfReadSnapshotExecutor.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.PostgreSql", "VerifiedTransactionCommit.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Ai", "Infrastructure", "Persistence", "FoodRecognitionJobStore.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Ai", "Infrastructure", "Persistence", "AiQuotaRepository.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.Runtime", "Persistence", "Shared", "ModuleContextSaveCoordinator.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.Runtime", "Persistence", "Outbox", "OutboxDeadLetterReplayService.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Outbox.Infrastructure", "Persistence", "OutboxMessageClaimer.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.Runtime", "Persistence", "Shared", "EfModuleTransactionCoordinator.cs"),
        ];
        string[] forbiddenPatterns = [
            "BeginTransaction(",
            "BeginTransactionAsync(",
            "CommitAsync(",
            "RollbackAsync(",
        ];

        HashSet<string> allowed = allowedFiles.ToHashSet(StringComparer.OrdinalIgnoreCase);

        string[] violations = [.. ModuleSourceCatalog.InfrastructureFiles()
            .Where(path => !allowed.Contains(path))
            .SelectMany(path => SourceScanner.ReadCodeLines(path)
                .Select((line, index) => new { path, index, line })
                .Where(entry => forbiddenPatterns.Any(pattern => entry.line.Contains(pattern, StringComparison.Ordinal)))
                .Select(entry => string.Create(
                    CultureInfo.InvariantCulture,
                    $"{Path.GetRelativePath(ArchitectureTestPaths.RepositoryRoot, entry.path)}:{entry.index + 1}")))
            .Order(StringComparer.Ordinal)];

        Assert.Empty(violations);
    }

    [Fact]
    public void InfrastructureBulkMutationUsage_StaysInsideCurrentExplicitAllowlist() {
        string infrastructureRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Infrastructure");
        string identityLoginEvents = ArchitectureTestPaths.FromRoot("Modules", "Identity", "Infrastructure", "Persistence", "Users", "UserLoginEventRepository.cs");
        string emailLoginCodes = ArchitectureTestPaths.FromRoot("Modules", "Identity", "Infrastructure", "Persistence", "Authentication", "EmailLoginCodeStore.cs");
        string recipePublicationStore = ArchitectureTestPaths.FromRoot("Modules", "Recipes", "Infrastructure", "Moderation", "RecipePublicationStore.cs");
        string invitationRepository = ArchitectureTestPaths.FromRoot("Modules", "Dietologist", "Infrastructure", "Persistence", "DietologistInvitationRepository.cs");
        string adminMcpOperationStore = ArchitectureTestPaths.FromRoot("Modules", "Admin", "Infrastructure", "Persistence", "AdminMcpOperationRepository.cs");
        string mealPlanRepository = ArchitectureTestPaths.FromRoot("Modules", "MealPlanning", "Infrastructure", "Persistence", "MealPlans", "MealPlanRepository.cs");
        string[] allowedFiles = [
            // ADR 0052: only shared receipts are deleted for expired-key replacement, bounded retention and owner purge.
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.Runtime", "Persistence", "Shared", "EfAtomicCommandExecutor.cs"),
            ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Persistence.Runtime", "Persistence", "Shared", "AtomicCommandReceiptMaintenance.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Ai", "Infrastructure", "Persistence", "FoodRecognitionJobStore.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Notifications", "Infrastructure", "Persistence", "NotificationRepository.cs"),
            // Mark only Telegram delivery after HTTP, without saving stale cancellation/feedback/email state.
            ArchitectureTestPaths.FromRoot("Modules", "Billing", "Infrastructure", "Persistence", "BillingCancellationRepository.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Fasting", "Infrastructure", "Persistence", "FastingTelemetryEventRepository.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Marketing", "Infrastructure", "Persistence", "MarketingAttributionEventRepository.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Marketing", "Infrastructure", "Persistence", "MarketingUserDataPurgeParticipant.cs"),
            identityLoginEvents,
            // Fence credential use/revocation, single-use challenges and bounded expiry cleanup in the owner transaction.
            emailLoginCodes,
            ArchitectureTestPaths.FromRoot("Modules", "Identity", "Infrastructure", "Persistence", "Authentication", "PasskeyStore.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Identity", "Infrastructure", "Persistence", "Authentication", "TelegramLoginTicketStore.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Identity", "Infrastructure", "Persistence", "Authentication", "TelegramOperationStore.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Identity", "Infrastructure", "Persistence", "Authentication", "IdentityUserDataPurgeParticipant.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Identity", "Infrastructure", "Persistence", "Users", "RefreshTokenSessionRepository.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Users", "Infrastructure", "Persistence", "Users", "UserCleanupService.cs"),
            adminMcpOperationStore,
            ArchitectureTestPaths.FromRoot("Modules", "Admin", "Infrastructure", "Persistence", "AdminUserDataPurgeParticipant.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Ai", "Infrastructure", "Persistence", "AiUserDataPurgeParticipant.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "BodyMetrics", "Infrastructure", "Persistence", "BodyMetricsUserDataPurgeParticipant.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Cycles", "Infrastructure", "Persistence", "CyclesUserDataPurgeParticipant.cs"),
            // Expire a stale offer under the client lock before inserting the next one into the unique slot.
            invitationRepository,
            ArchitectureTestPaths.FromRoot("Modules", "Dietologist", "Infrastructure", "Persistence", "DietologistUserDataPurgeParticipant.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Hydration", "Infrastructure", "Persistence", "HydrationUserDataPurgeParticipant.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Images", "Infrastructure", "Persistence", "Images", "ImageAssetOwnershipService.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Images", "Infrastructure", "Persistence", "ImagesUserDataPurgeParticipant.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "MealPlanning", "Infrastructure", "Persistence", "MealPlanningUserDataPurgeParticipant.cs"),
            // Release the active schedule slot before assigning the selected plan in the same transaction.
            mealPlanRepository,
            ArchitectureTestPaths.FromRoot("Modules", "Meals", "Infrastructure", "Persistence", "MealsDiaryContentTransfer.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Meals", "Infrastructure", "Persistence", "MealsUserDataPurgeParticipant.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Products", "Infrastructure", "Persistence", "ProductsUserDataPurgeParticipant.cs"),
            // ADR 0054: selective retention changes only source-owned catalog rows in the shared cleanup transaction.
            ArchitectureTestPaths.FromRoot("Modules", "Products", "Infrastructure", "Persistence", "ProductsUserContentRetentionParticipant.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "RecentItems", "Infrastructure", "Persistence", "RecentItemsUserDataPurgeParticipant.cs"),
            // Supersession clears the current revision's unique slot before staging its replacement.
            // Cancellation also clears outstanding observation leases in the same owner transaction.
            recipePublicationStore,
            ArchitectureTestPaths.FromRoot("Modules", "Recipes", "Infrastructure", "Persistence", "RecipesUserDataPurgeParticipant.cs"),
            ArchitectureTestPaths.FromRoot("Modules", "Recipes", "Infrastructure", "Persistence", "RecipesUserContentRetentionParticipant.cs"),
        ];
        string[] forbiddenPatterns = [
            "ExecuteDeleteAsync(",
            "ExecuteUpdateAsync(",
        ];

        HashSet<string> allowed = allowedFiles.ToHashSet(StringComparer.OrdinalIgnoreCase);

        string[] violations = [.. ModuleSourceCatalog.InfrastructureFiles()
            .Where(path => !allowed.Contains(path))
            .SelectMany(path => SourceScanner.ReadCodeLines(path)
                .Select((line, index) => new { path, index, line })
                .Where(entry => forbiddenPatterns.Any(pattern => entry.line.Contains(pattern, StringComparison.Ordinal)))
                .Select(entry => string.Create(
                    CultureInfo.InvariantCulture,
                    $"{Path.GetRelativePath(ArchitectureTestPaths.RepositoryRoot, entry.path)}:{entry.index + 1}")))
            .Order(StringComparer.Ordinal)];

        Assert.Empty(violations);
        Assert.Equal(
            ["RecordFailureAsync.ExecuteUpdateAsync", "TryConsumeAsync.ExecuteUpdateAsync", "TryIssueAsync.ExecuteDeleteAsync"],
            ReadBulkMutationMethods(emailLoginCodes));
        Assert.Equal(["PrepareForInvitationAsync.ExecuteUpdateAsync"], ReadBulkMutationMethods(invitationRepository));
        Assert.Equal(["FinishOtherAsync.ExecuteUpdateAsync"], ReadBulkMutationMethods(mealPlanRepository));
        Assert.Equal(["DeleteExpiredDraftBatchAsync.ExecuteDeleteAsync"], ReadBulkMutationMethods(adminMcpOperationStore));
        // The persistence capability manifest also pins the reviewed source fingerprint.
        Assert.Equal(
            ["CancelAsync.ExecuteUpdateAsync", "ReleaseImagesAsync.ExecuteUpdateAsync", "SupersedeAsync.ExecuteUpdateAsync"],
            ReadBulkMutationMethods(recipePublicationStore));
    }

    private static string[] ReadBulkMutationMethods(string path) =>
        [.. CSharpSyntaxTree.ParseText(File.ReadAllText(path)).GetRoot()
            .DescendantNodes().OfType<InvocationExpressionSyntax>()
            .Select(invocation => (Invocation: invocation, Name: invocation.Expression switch {
                MemberAccessExpressionSyntax member => member.Name.Identifier.ValueText,
                SimpleNameSyntax name => name.Identifier.ValueText,
                _ => null,
            }))
            .Where(entry => entry.Name is "ExecuteUpdateAsync" or "ExecuteDeleteAsync")
            .Select(entry => $"{entry.Invocation.FirstAncestorOrSelf<MethodDeclarationSyntax>()?.Identifier.ValueText}.{entry.Name}")
            .Order(StringComparer.Ordinal)];
}
