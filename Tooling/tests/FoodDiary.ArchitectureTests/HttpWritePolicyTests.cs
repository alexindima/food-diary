using System.Reflection;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Commands.InviteDietologist;
using FoodDiary.Modules.Meals.Application.Commands.UndoRepeatedMealDay;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class HttpWritePolicyTests {
    // Natural keys prevent duplicates. A retry can still report an existing resource.
    private static readonly Dictionary<string, (string Entity, string Columns, string? Filter)> UniqueCreates = new(StringComparer.Ordinal) {
        ["AdminAchievementDefinitionsController.Create"] = ("AchievementDefinition", "Key", null),
        ["AdminUserCreationController.CreateUser"] = ("User", "Email", null),
        ["ContentReportsController.Create"] = ("ContentReport", "UserId,TargetType,TargetId", null),
        ["WaistEntriesController.Create"] = ("WaistEntry", "UserId,Date", null),
        ["WeightEntriesController.Create"] = ("WeightEntry", "UserId,Date", null),
        ["CyclesController.Create"] = ("CycleProfile", "UserId", null),
        ["FavoriteMealsController.Add"] = ("FavoriteMeal", "UserId,MealId", "\"RemovedAtUtc\" IS NULL"),
        ["FavoriteProductsController.Add"] = ("FavoriteProduct", "UserId,ProductId", null),
        ["FavoriteRecipesController.Add"] = ("FavoriteRecipe", "UserId,RecipeId", null),
        ["BulkRecommendationsController.Create"] = ("RecommendationBulkDispatch", "DietologistUserId,IdempotencyKey,ClientUserId", null),
        ["HydrationEntriesController.CreateFromOperation"] = ("HydrationOperationReceipt", "UserId,OperationId", null),
        ["MealRecognitionsController.CreateFromRecognition"] = ("MealRecognitionReceipt", "UserId,RecognitionId", null),
        ["MealRecognitionsController.CreateConfirmedRecognition"] = ("MealRecognitionReceipt", "UserId,RecognitionId", null),
        ["PlannedMealsController.Create"] = ("Meal", "UserId,SourcePlanDate,SourcePlanMealId", "\"SourcePlanMealId\" IS NOT NULL"),
        ["PlannedMealsController.CreateProduct"] = ("Meal", "UserId,SourcePlanDate,SourcePlanMealId", "\"SourcePlanMealId\" IS NOT NULL"),
        ["MarketingAttributionController.Create"] = ("MarketingAttributionEvent", "Id", null),
        ["MarketingAttributionController.CreateSignup"] = ("MarketingAttributionEvent", "Id", null),
    };

    // Review even a new 200/204 POST with an unfamiliar name. These existing workflows have
    // endpoint-specific semantics (login, transitions, imports, provider requests, etc.).
    // A create belongs in the receipt or owner-policy checks below, never here.
    private static readonly Dictionary<string, string[]> OtherPostWorkflows = new(StringComparer.Ordinal) {
        ["AdminAiPromptsController"] = ["Preview", "Test"],
        ["AdminCatalogProductsController"] = ["Import", "Preview"],
        ["AdminCatalogRecipesController"] = ["Import", "Preview"],
        ["AdminDailyAdvicesController"] = ["Import", "ImportPairs"],
        ["AdminEmailTemplatesController"] = ["SendTest"],
        ["AdminLessonsController"] = ["Import"],
        ["AdminMailInboxController"] = ["MarkRead", "SendReply"],
        ["AdminModerationController"] = ["Dismiss", "Review"],
        ["AdminNotificationsController"] = ["ScheduleTestNotification"],
        ["AdminRecipeModerationController"] = ["ResolveRecipe", "RestoreRules", "RetryRecipe"],
        ["AdminSsoController"] = ["AdminGoogleLogin", "AdminPasswordLogin", "AdminSsoExchange", "AdminSsoStart"],
        ["AdminUserDiaryFeedbackController"] = ["QueueDiaryFeedback"],
        ["AdminUsersController"] = ["StartImpersonation"],
        ["AiFoodController"] = ["AnalyzeFood", "CalculateNutrition", "ImportRecipe", "ParseFoodText"],
        ["AuthEmailCodeController"] = ["LoginWithEmailCode", "RequestEmailLoginCode"],
        ["AuthFacebookController"] = ["Link", "Login", "Start"],
        ["AuthImpersonationController"] = ["ExchangeImpersonation"],
        ["AuthPasswordController"] = ["ConfirmPasswordReset", "RequestPasswordReset"],
        ["AuthPasskeysController"] = ["BeginPasskeyLogin", "BeginPasskeyRegistration", "LoginWithPasskey", "RegisterPasskey"],
        ["AuthSessionController"] = ["GoogleLogin", "LinkGoogle", "Login", "Refresh", "Register", "ResendVerifyEmail", "RestoreAccount", "VerifyEmail"],
        ["AuthSessionLifecycleController"] = ["Logout"],
        ["AuthTelegramBackupEmailController"] = ["CompleteBackupEmail", "StartBackupEmail", "TransferDiary", "VerifyBackupEmail"],
        ["AuthTelegramController"] = ["ConfirmTelegramDisconnect", "DisconnectTelegram", "LinkTelegram", "RequestBackupEmail", "TelegramBotAuth", "TelegramLoginWidget", "TelegramVerify", "UnlinkTelegram"],
        ["AuthTelegramOnboardingController"] = ["Begin", "BeginLink", "Complete", "CompleteLink", "ExchangeOidc", "StartOidc", "StartOidcLink"],
        ["AuthTelegramUnlinkController"] = ["CompleteUnlink", "StartUnlink"],
        ["BillingController"] = ["StartPremiumTrial", "SubmitCancellationFeedback"],
        ["BillingWebhookController"] = ["HandleWebhook"],
        ["BrowserSessionController"] = ["Restore"],
        ["DashboardController"] = ["SendTestEmail"],
        ["DietologistInvitationsController"] = ["Accept", "AcceptForCurrentUser", "Decline", "DeclineForCurrentUser"],
        ["ExportController"] = ["ExportSensitiveCycle", "RequestCycleExportCode"],
        ["FavoriteMealsController"] = ["Restore"],
        ["FoodRecognitionController"] = ["Start"],
        ["ImagesController"] = ["Confirm", "GetUploadUrl"],
        ["LessonsController"] = ["MarkRead"],
        ["MealRecognitionsController"] = ["UndoRecognition"],
        ["MealPlanScheduleController"] = ["Finish", "Start"],
        ["MealPlansController"] = ["Preview"],
        ["MealDayRepeatController"] = ["UndoRepeatedDay"],
        ["NotificationsController"] = ["GetReadStatus", "ScheduleTestNotification"],
        ["PublicRecipesController"] = ["Search"], // Read-only POST keeps daily nutrition targets out of URLs.
        // Settings and management require the original conversation revision. Messages reserve an owner-scoped operation.
        ["NutritionAssistantController"] = ["Manage", "Messages", "Settings"],
        ["RecipeLikesController"] = ["Toggle"],
        ["RecipeVideoImportController"] = ["ImportRecipeVideo"],
        ["TelegramOperationsController"] = ["Acquire", "Checkpoint", "Register", "Resume"],
        ["TelegramStarsController"] = ["ProcessUpdate"],
        ["UserActivityController"] = ["RecordActivity"],
        ["UserAiConsentController"] = ["AcceptAiConsent"],
        ["WearablesController"] = ["Connect", "Sync"],
    };

    // A verb alone says nothing about retry safety. Review new PUT/PATCH actions explicitly,
    // including those returning 200. These are assignments to an identified resource.
    // These edits replace a complete owned collection or the target of an existing link.
    private static readonly string[] RevisionBoundReplacements = [
        "MealsController.Update", "RecipesController.Update", "UsdaController.LinkProduct",
        "GoalsController.UpdateGoals", "UsersController.UpdateDesiredWeight", "UsersController.UpdateDesiredWaist",
    ];

    private static readonly string[] ResourceEdits = [
        "AdminFeaturesController.SetFeatureMode", "AdminFeaturesController.SetTester",
        "AdminAchievementDefinitionsController.Update", "AdminAiPromptsController.Upsert", "AdminDailyAdvicesController.UpdateGroup",
        "AdminEmailTemplatesController.Upsert", "AdminLessonsController.Update", "AdminUsersController.UpdateUser",
        "CycleLogsController.UpsertDay",
        "CycleLogsController.UpsertFactor", "CyclesController.UpdateSettings", "CyclesController.UpdateConsent",
        "MenstrualEpisodesController.UpdateMenstrualEpisode", "DietologistAttentionController.SetAttentionSignalState",
        "RecommendationTemplatesController.Update", "ExercisesController.Update",
        "FavoriteProductsController.Update",
        // Set an absolute serving quantity or clear it with explicit null on this owner's favorite.
        // ExpectedServingRevision in the body guards the recipe basis. The last preference edit wins.
        "FavoriteRecipesController.Update",
        "HydrationEntriesController.Update", "AdminMealPlansController.Update",
        "ShoppingListsController.Update", "NotificationPushController.UpsertWebPushSubscription",
        "NotificationsController.UpdateNotificationPreferences", "ProductsController.Update", "RecipeCommentsController.Update",
        "UserPrivacyController.UpdatePrivacy",
        "UsersController.UpdateCurrentUser", "UsersController.UpdateAppearance", "WeeklyGoalsController.Upsert",
    ];

    // Existing workflow-specific transitions. Do not infer identical responses or automatic retry
    // from this list. A new relative adjustment or phase change needs a precondition and a replay test.
    private static readonly string[] ExistingTransitions = [
        "AdminRecipeModerationController.PublishRules", "AdminUserPasswordController.SetPassword",
        "AdminUserPremiumGrantController.SetUserPremiumGrant", "MenstrualEpisodesController.ConfirmPeriodStart",
        "ClientTasksController.ChangeStatus", "DietologistClientTasksController.CancelTask",
        "RecommendationsController.MarkAsRead", "WeeklyCheckInController.MarkViewed",
        "NotificationsController.MarkAsRead", "NotificationsController.MarkAllAsRead",
        "UsersPasswordController.ChangePassword", "UsersPasswordController.SetPassword",
    ];

    private static readonly Dictionary<string, string[]> ConditionalPosts = new(StringComparer.Ordinal) {
        ["BillingController.CancelSubscription"] = ["expectedAgreementVersion"],
    };

    private static readonly Dictionary<string, string[]> ConditionalTransitions = new(StringComparer.Ordinal) {
        ["DietologistController.UpdatePermissions"] = ["expectedInvitationId"],
        ["FastingController.End"] = ["expectedSessionId", "expectedDurationRevision"],
        ["WaistEntriesController.Update"] = ["expectedRevision"],
        ["PlannedMealsController.Update"] = ["expectedRevision"],
        ["PlannedMealsController.UpdateProduct"] = ["expectedRevision"],
        ["WeightEntriesController.Update"] = ["expectedRevision"],
        ["FastingController.UpdateCheckIn"] = ["expectedSessionId", "expectedCheckInCount"],
        ["FastingController.ExtendDuration"] = ["expectedSessionId", "expectedDurationRevision"],
        ["FastingController.ReduceDuration"] = ["expectedSessionId", "expectedDurationRevision"],
        ["FastingController.SkipCyclicDay"] = ["expectedSessionId"],
        ["FastingController.PostponeCyclicDay"] = ["expectedSessionId"],
    };

    [Fact]
    public void Deletes_RequireReviewedTargetSemanticsEvenWhenTheRouteHasAKey() {
        // A route can identify a parent, not the instance a caller observed.
        string[] reviewed = [
            "AdminDailyAdvicesController.DeleteGroup", "AdminLessonsController.Delete",
            "AdminUserPremiumGrantController.RevokeUserPremiumGrant", "FoodRecognitionController.Delete",
            "CycleLogsController.ClearDay", "CyclesController.Delete", "MenstrualEpisodesController.DeleteMenstrualEpisode",
            "RecommendationTemplatesController.Archive", "ExercisesController.Delete",
            "FavoriteMealsController.Remove", "FavoriteProductsController.Remove", "FavoriteRecipesController.Remove",
            "HydrationEntriesController.Delete", "AuthPasskeysController.RevokePasskey", "AuthSessionLifecycleController.RevokeSession",
            "AuthSessionLifecycleController.RevokeOtherSessions", "ImagesController.Delete",
            "MealPlansController.Delete", "ShoppingListsController.Delete", "MealsController.Delete",
            "ProductsController.Delete", "RecipeCommentsController.Delete", "RecipesController.Delete",
            "UserAiConsentController.RevokeAiConsent", "UsersController.DeleteCurrentUser",
            // The owner and report ID select the exact analysis. Erasure keeps its period reserved, even on retry.
            "WeeklyCheckInController.DeleteAnalysis",
        ];
        var conditional = new Dictionary<string, string[]>(StringComparer.Ordinal) {
            ["DietologistController.RevokeOrDisconnect"] = ["expectedInvitationId"],
            ["DietologistClientsController.DisconnectClient"] = ["expectedInvitationId"],
            ["WaistEntriesController.Delete"] = ["expectedRevision"],
            ["PlannedMealsController.Delete"] = ["expectedRevision"],
            ["WeightEntriesController.Delete"] = ["expectedRevision"],
            ["NotificationPushController.RemoveWebPushSubscription"] = ["expectedRevision"],
            ["UsdaController.UnlinkProduct"] = ["expectedRevision"],
            ["WearablesController.Disconnect"] = ["expectedRevision"],
        };
        var actions = ReadPublicActions().Where(action => HasAttribute(action.AttributeLists, "HttpDelete"))
            .ToDictionary(ActionName, StringComparer.Ordinal);
        Assert.Equal(reviewed.Concat(conditional.Keys).Order(StringComparer.Ordinal), actions.Keys.Order(StringComparer.Ordinal));
        foreach ((string name, string[] parameters) in conditional) {
            Assert.True(ForwardsRequiredQuery(actions[name], parameters), $"{name} must forward the observed instance or revision.");
        }
    }

    [Fact]
    public void PutAndPatch_RequireReviewedSemanticsAndForwardPreconditions() {
        var actions = ReadPublicActions()
            .Where(action => HasAttribute(action.AttributeLists, "HttpPut") || HasAttribute(action.AttributeLists, "HttpPatch"))
            .ToDictionary(ActionName, StringComparer.Ordinal);
        Assert.NotEmpty(actions);
        Assert.Equal(ResourceEdits.Concat(RevisionBoundReplacements).Concat(ExistingTransitions).Concat(ConditionalTransitions.Keys).Order(StringComparer.Ordinal),
            actions.Keys.Order(StringComparer.Ordinal));
        foreach (string name in RevisionBoundReplacements) {
            Assert.True(ForwardsRequiredQuery(actions[name], ["expectedRevision"]), $"{name} must protect replacement with the editor revision.");
        }
        foreach ((string name, string[] parameters) in ConditionalTransitions) {
            Assert.True(ForwardsRequiredQuery(actions[name], parameters), $"{name} must forward every required write precondition.");
        }
    }

    [Theory]
    [InlineData("[FromQuery, BindRequired] Guid expected", "expected", true)]
    [InlineData("[FromQuery] Guid expected", "expected", false)]
    [InlineData("[FromQuery, BindRequired] Guid? expected", "expected", false)]
    [InlineData("[FromQuery, BindRequired] Guid expected", "Guid.Empty", false)]
    public void WritePreconditions_MustReachTheDispatchedCommand(string parameter, string argument, bool valid) {
        MethodDeclarationSyntax action = Assert.Single(PublicActions($$"""
            class ExampleController {
                [HttpPut] public object Advance({{parameter}}) => HandleOk(request.ToCommand({{argument}}));
            }
            """));
        Assert.Equal(valid, ForwardsRequiredQuery(action, ["expected"]));
    }

    private static bool ForwardsRequiredQuery(MethodDeclarationSyntax action, string[] names) {
        InvocationExpressionSyntax[] writes = [.. Calls(action).Where(call => NameOf(call.Expression) is "HandleOk" or "HandleNoContent")];
        return writes.Length > 0 && names.All(name =>
            action.ParameterList.Parameters.Any(parameter => parameter.Identifier.ValueText.Equals(name, StringComparison.Ordinal) &&
                parameter.Type is not NullableTypeSyntax && parameter.Default is null &&
                HasAttribute(parameter.AttributeLists, "FromQuery") && HasAttribute(parameter.AttributeLists, "BindRequired")) &&
            writes.All(write => write.ArgumentList.Arguments.FirstOrDefault()?.Expression is InvocationExpressionSyntax mapping &&
                mapping.ArgumentList.Arguments.Any(arg => arg.Expression is IdentifierNameSyntax id && id.Identifier.ValueText.Equals(name, StringComparison.Ordinal))));
    }

    [Fact]
    public void PutReplacingOneNullableValue_MustDistinguishOmissionFromExplicitNull() {
        var bodies = ReadPublicActions()
            .Where(action => HasAttribute(action.AttributeLists, "HttpPut"))
            .SelectMany(action => action.ParameterList.Parameters)
            .Where(parameter => HasAttribute(parameter.AttributeLists, "FromBody"))
            .Select(parameter => parameter.Type?.GetLastToken().ValueText ?? string.Empty)
            .ToHashSet(StringComparer.Ordinal);
        Assert.Contains("UpdateDesiredWeightHttpRequest", bodies);
        Assert.Contains("UpdateDesiredWaistHttpRequest", bodies);

        string[] files = [.. Directory.GetDirectories(ArchitectureTestPaths.FromRoot("Modules"))
            .Select(module => Path.Combine(module, "Presentation")).Where(Directory.Exists)
            .SelectMany(SourceScanner.SourceFiles)
            .Where(file => bodies.Contains(Path.GetFileNameWithoutExtension(file)))];
        RecordDeclarationSyntax[] targets = [.. files
            .SelectMany(file => CSharpSyntaxTree.ParseText(File.ReadAllText(file)).GetRoot().DescendantNodes().OfType<RecordDeclarationSyntax>())
            .Where(record => bodies.Contains(record.Identifier.ValueText) &&
                record.ParameterList?.Parameters is [{ Type: NullableTypeSyntax }])];
        Assert.Contains(targets, record => record.Identifier.ValueText is "UpdateDesiredWeightHttpRequest");
        Assert.Contains(targets, record => record.Identifier.ValueText is "UpdateDesiredWaistHttpRequest");
        Assert.All(targets, record => {
            ParameterSyntax value = Assert.Single(record.ParameterList!.Parameters);
            Assert.True(value.AttributeLists.Any(list => list.Target?.Identifier.ValueText is "property" &&
                list.Attributes.Any(attribute => attribute.Name.GetLastToken().ValueText is "JsonRequired" or "JsonRequiredAttribute")),
                $"{record.Identifier.ValueText}.{value.Identifier.ValueText} must require presence so an empty PUT cannot clear it.");
        });
    }

    private static MethodDeclarationSyntax[] ReadPublicActions() {
        string[] roots = [
            ArchitectureTestPaths.FromRoot("FoodDiary.Presentation.Api"),
            .. Directory.GetDirectories(ArchitectureTestPaths.FromRoot("Modules"))
                .Select(module => Path.Combine(module, "Presentation")).Where(Directory.Exists),
        ];
        return [.. SourceScanner.SourceFiles(roots).SelectMany(path => PublicActions(File.ReadAllText(path)))];
    }

    [Fact]
    public void DocumentedReplayPolicies_MatchControllerOptInsAndExcludeSessionRotation() {
        MethodDeclarationSyntax[] actions = ReadPublicActions();
        MethodDeclarationSyntax refresh = Assert.Single(actions, action => ActionName(action) is "AuthSessionController.Refresh");
        Assert.False(HasAttribute(refresh.AttributeLists, "EnableIdempotency"));

        string[] expected = [.. actions.Where(action => HasAttribute(action.AttributeLists, "EnableIdempotency"))
            .Select(ReplayPolicyRow).Order(StringComparer.Ordinal)];
        string[] document = File.ReadAllLines(ArchitectureTestPaths.FromRoot("docs/backend/BACKEND_API_CONTRACT_GOVERNANCE.md"));
        int start = Array.IndexOf(document, "<!-- BEGIN HTTP REPLAY -->");
        int end = Array.IndexOf(document, "<!-- END HTTP REPLAY -->");
        Assert.True(start >= 0 && end > start + 3);
        Assert.NotEmpty(expected);
        Assert.Equal(expected, document[(start + 3)..end]);
    }

    private static string ReplayPolicyRow(MethodDeclarationSyntax action) {
        var controller = (ClassDeclarationSyntax)action.Parent!;
        AttributeSyntax route = Assert.Single(controller.AttributeLists.SelectMany(list => list.Attributes),
            attribute => NameOf(attribute.Name) is "Route" or "RouteAttribute");
        AttributeSyntax post = Assert.Single(action.AttributeLists.SelectMany(list => list.Attributes),
            attribute => NameOf(attribute.Name) is "HttpPost" or "HttpPostAttribute");
        string path = (Template(route) + "/" + Template(post)).TrimEnd('/')
            .Replace("v{version:apiVersion}", "v1", StringComparison.Ordinal);
        string key = RequiresKey(action) ? "required" : "optional";
        string replay = ReplaysCommitted(action) ? "receipt" : "cache";
        return $"| POST | `/{path}` | {key} | {replay} |";

        static string Template(AttributeSyntax attribute) =>
            attribute.ArgumentList is null || attribute.ArgumentList.Arguments.Count == 0
                ? string.Empty
                : Assert.IsType<LiteralExpressionSyntax>(attribute.ArgumentList.Arguments[0].Expression).Token.ValueText;
    }

    [Fact]
    public void CreatedActions_ForwardAuthenticatedOperationOrHaveAnExplicitOwnerPolicy() {
        MethodDeclarationSyntax[] actions = ReadPublicActions();
        var reviewed = actions.Where(IsCreation).ToDictionary(ActionName, StringComparer.Ordinal);
        string[] remaining = [.. actions.Where(method => HasAttribute(method.AttributeLists, "HttpPost") && !IsCreation(method))
            .Select(ActionName).Order(StringComparer.Ordinal)];
        Assert.Equal(OtherPostWorkflows.SelectMany(pair => pair.Value.Select(name => $"{pair.Key}.{name}"))
            .Concat(ConditionalPosts.Keys).Order(StringComparer.Ordinal).ToArray(), remaining);
        foreach ((string name, string[] parameters) in ConditionalPosts) {
            MethodDeclarationSyntax action = Assert.Single(actions, entry => ActionName(entry).Equals(name, StringComparison.Ordinal));
            Assert.True(ForwardsRequiredQuery(action, parameters), $"{name} must forward every required write precondition.");
        }

        // Undo rechecks the owner's protected batch in one transaction. A second undo must see the missing copies.
        MethodDeclarationSyntax undo = Assert.Single(actions, action => ActionName(action) is "MealDayRepeatController.UndoRepeatedDay");
        Assert.False(HasAttribute(undo.AttributeLists, "EnableIdempotency"));
        Assert.True(typeof(IAtomicCommand).IsAssignableFrom(typeof(UndoRepeatedMealDayCommand)));
        string? owner = Actor(undo);
        Assert.NotNull(owner);
        ParameterSyntax body = Assert.Single(undo.ParameterList.Parameters, parameter => HasAttribute(parameter.AttributeLists, "FromBody"));
        InvocationExpressionSyntax dispatch = Assert.Single(Calls(undo), call => NameOf(call.Expression) is "HandleOk");
        Assert.True(SyntaxFactory.AreEquivalent(SyntaxFactory.ParseExpression($"{body.Identifier.ValueText}.ToCommand({owner})"),
            dispatch.ArgumentList.Arguments.FirstOrDefault()?.Expression));

        using var db = new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>().UseNpgsql().Options);
        IModel model = db.GetService<IDesignTimeModel>().Model;
        foreach ((string action, (string Entity, string Columns, string? Filter) policy) in UniqueCreates) {
            MethodDeclarationSyntax entry = TakePost(reviewed, action);
            IEntityType entity = Assert.Single(model.GetEntityTypes(), type => type.ClrType.Name.Equals(policy.Entity, StringComparison.Ordinal));
            Assert.True(entity.GetKeys().Any(key => policy.Filter is null && Columns(key.Properties).Equals(policy.Columns, StringComparison.Ordinal))
                || entity.GetIndexes().Any(index => index.IsUnique && string.Equals(index.GetFilter(), policy.Filter, StringComparison.Ordinal) && Columns(index.Properties).Equals(policy.Columns, StringComparison.Ordinal)),
                $"{action} requires a unique {policy.Entity}({policy.Columns}) constraint.");
            if (policy.Entity is "MarketingAttributionEvent") {
                Assert.True(RequiresKey(entry));
                ParameterSyntax eventKey = Assert.Single(entry.ParameterList.Parameters, parameter => parameter.AttributeLists.SelectMany(list => list.Attributes)
                    .Any(attribute => NameOf(attribute.Name) is "FromHeader" && attribute.ArgumentList?.Arguments
                        .Any(arg => arg.Expression is LiteralExpressionSyntax { Token.Value: "Idempotency-Key" }) == true));
                Assert.Contains(Calls(entry), call => NameOf(call.Expression) is "ToCommand" && HasArgument(call, eventKey.Identifier.ValueText));
            }
            if (policy.Entity is "WaistEntry") {
                Assert.True(RequiresKey(entry));
            }
            if (policy.Entity is "User") {
                // Created administrator responses include a temporary password.
                Assert.False(HasAttribute(entry.AttributeLists, "EnableIdempotency"));
            }
        }

        // Invitation creation serializes against the current client's pending and active invitations.
        // WriteBoundaryTests also requires regression evidence for the transaction-bound repository.
        MethodDeclarationSyntax invite = TakePost(reviewed, "DietologistController.Invite");
        Assert.True(HasAttribute(invite.AttributeLists, "EnableIdempotency"));
        Assert.True(typeof(IAtomicCommand).IsAssignableFrom(typeof(InviteDietologistCommand)));
        Type port = typeof(IDietologistInvitationCreationRepository);
        MethodInfo clientLock = Assert.Single(port.GetInterfaces().Append(port).SelectMany(contract => contract.GetMethods()),
            method => method.Name.Equals(nameof(IDietologistInvitationCreationRepository.LockClientAsync), StringComparison.Ordinal));
        Assert.True(clientLock.IsDefined(typeof(RequiresTransactionAttribute), inherit: false));
        string? sender = Actor(invite);
        Assert.NotNull(sender);
        Assert.Contains(Calls(invite), call => NameOf(call.Expression) is "ToCommand" && HasArgument(call, sender));

        // Provider sessions and anonymous telemetry do not create a replayable local resource.
        MethodDeclarationSyntax checkout = TakePost(reviewed, "BillingController.CreateCheckoutSession");
        Assert.True(RequiresKey(checkout));
        Assert.Contains(Calls(checkout), call => NameOf(call.Expression) is "GetRequestId");
        Assert.True(HasAttribute(TakePost(reviewed, "BillingController.CreatePortalSession").AttributeLists, "EnableIdempotency"));
        Assert.Contains(Calls(TakePost(reviewed, "LogsController.Create")), call => NameOf(call.Expression) is "ProcessAsync");

        Assert.True(RequiresKey(reviewed["HydrationEntriesController.Create"]));
        Assert.True(RequiresKey(reviewed["FastingController.Start"]));
        Assert.Equal(reviewed.Keys.Order(StringComparer.Ordinal), actions.Where(ReplaysCommitted).Select(ActionName).Order(StringComparer.Ordinal));
        Assert.Empty(reviewed.Values.Select(MissingReplay).OfType<string>().Order(StringComparer.Ordinal));
    }

    private static string Columns(IEnumerable<IPropertyBase> properties) => string.Join(',', properties.Select(property => property.Name));

    private static MethodDeclarationSyntax TakePost(Dictionary<string, MethodDeclarationSyntax> actions, string name) {
        Assert.True(actions.Remove(name, out MethodDeclarationSyntax? action), $"Remove stale HTTP policy for {name}.");
        Assert.True(HasAttribute(action.AttributeLists, "HttpPost"), $"{name} must remain a POST.");
        return action;
    }

    private static bool RequiresKey(MethodDeclarationSyntax action) =>
        action.AttributeLists.SelectMany(list => list.Attributes).Any(attribute =>
            NameOf(attribute.Name) is "EnableIdempotency" or "EnableIdempotencyAttribute"
            && attribute.ArgumentList?.Arguments.Any(arg => arg.NameEquals is null
                && arg.Expression.IsKind(SyntaxKind.TrueLiteralExpression)) == true);

    private static bool ReplaysCommitted(MethodDeclarationSyntax action) =>
        action.AttributeLists.SelectMany(list => list.Attributes).Any(attribute =>
            NameOf(attribute.Name) is "EnableIdempotency" or "EnableIdempotencyAttribute"
            && attribute.ArgumentList?.Arguments.Any(arg => arg.NameEquals?.Name.Identifier.ValueText is "ReplayCommitted"
                && arg.Expression.IsKind(SyntaxKind.TrueLiteralExpression)) == true);

    [Fact]
    public void ReplayOptIn_DoesNotMakeOptionalKeysMandatory() {
        MethodDeclarationSyntax action = Assert.Single(CreatedActions("""
            class ProbeController {
                [HttpPost] [EnableIdempotency(ReplayCommitted = true)]
                public object Create() => HandleCreated(request);
            }
            """));
        Assert.True(ReplaysCommitted(action));
        Assert.False(RequiresKey(action));
    }

    [Theory]
    [InlineData("", "request.ToCommand(actor) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, actor) }", "ProbeController.Create (no key filter)")]
    [InlineData("[EnableIdempotency]", "request.ToCommand(actor)", "ProbeController.Create")]
    [InlineData("[EnableIdempotency]", "request.ToCommand(actor) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, other) }", "ProbeController.Create")]
    [InlineData("[EnableIdempotency]", "request.ToCommand(other) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, actor) }", "ProbeController.Create")]
    [InlineData("[EnableIdempotency]", "request.ToCommand(actor) with { UserId = other, Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, actor) }", "ProbeController.Create")]
    [InlineData("[EnableIdempotency]", "request.ToCommand(other, actor) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, actor) }", "ProbeController.Create")]
    [InlineData("[EnableIdempotency]", "actor.ToCommand(other) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, actor) }", null)]
    [InlineData("[EnableIdempotency]", "request.ToCommand() with { UserId = actor, Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, actor) }", null)]
    [InlineData("[EnableIdempotency]", "request.ToCommand(actor) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, actor) }", null)]
    public void HandleCreated_ChecksFilterAndOperationOnTheDispatchedRequest(string filter, string request, string? expected) {
        MethodDeclarationSyntax action = Assert.Single(CreatedActions($$"""
            class ProbeController {
                [HttpPost] {{filter}}
                public object Create([FromCurrentUser] Guid actor, Guid other) => HandleCreated({{request}}, Map);
            }
            """));
        Assert.Equal(expected, MissingReplay(action));
    }

    [Fact]
    public void NonPostAction_CannotRelyOnThePostOnlyIdempotencyFilter() {
        MethodDeclarationSyntax action = Assert.Single(CreatedActions("""
            class ProbeController {
                [HttpPut] [EnableIdempotency]
                public object Create([FromCurrentUser] Guid actor) => HandleCreated(
                    request.ToCommand(actor) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, actor) }, Map);
            }
            """));
        Assert.Equal("ProbeController.Create (outside POST filter)", MissingReplay(action));
    }

    [Theory]
    [InlineData("[ProducesResponseType<Model>(StatusCodes.Status201Created)]")]
    [InlineData("[ProducesResponseType(typeof(Model), 201)]")]
    public void CreatedStatus_IsDiscoveredWithoutHandleCreated(string response) {
        MethodDeclarationSyntax action = Assert.Single(CreatedActions($$"""
            class ProbeController {
                [HttpPost] {{response}} [EnableIdempotency]
                public object Save() => Dispatch();
                [HttpPost] public object Update() => Ok();
            }
            """));
        Assert.Equal("ProbeController.Save", MissingReplay(action));
    }

    [Theory]
    [InlineData("Duplicate", "HandleOk", "copy-result")]
    [InlineData("Invite", "HandleNoContent", "send")]
    [InlineData("CreateNote", "HandleNoContent", "notes")]
    [InlineData("Fork", "HandleOk", "{id:guid}/duplicate")]
    public void Non201Creation_RequiresMoreThanTheCache(string action, string dispatch, string route) {
        MethodDeclarationSyntax method = Assert.Single(CreatedActions($$"""
            class ProbeController {
                [HttpPost("{{route}}")] [EnableIdempotency]
                public object {{action}}([FromCurrentUser] Guid actor) => {{dispatch}}(request.ToCommand(actor));
            }
            """));
        Assert.Equal($"ProbeController.{action}", MissingReplay(method));
    }

    private static IEnumerable<MethodDeclarationSyntax> CreatedActions(string source) => PublicActions(source).Where(IsCreation);

    private static IEnumerable<MethodDeclarationSyntax> PublicActions(string source) =>
        CSharpSyntaxTree.ParseText(source).GetRoot().DescendantNodes().OfType<ClassDeclarationSyntax>()
            .Where(type => type.Identifier.ValueText.EndsWith("Controller", StringComparison.Ordinal)
                || HasAttribute(type.AttributeLists, "ApiController"))
            .SelectMany(type => type.Members.OfType<MethodDeclarationSyntax>())
            .Where(method => method.Modifiers.Any(SyntaxKind.PublicKeyword) && !method.Modifiers.Any(SyntaxKind.StaticKeyword)
                && !HasAttribute(method.AttributeLists, "NonAction"));

    private static bool IsCreation(MethodDeclarationSyntax method) =>
        ReplaysCommitted(method) || method.AttributeLists.SelectMany(list => list.Attributes).Any(attribute =>
                NameOf(attribute.Name) is "ProducesResponseType" or "ProducesResponseTypeAttribute"
                && attribute.ArgumentList?.Arguments.Any(arg => arg.Expression is LiteralExpressionSyntax { Token.Value: 201 }
                    || NameOf(arg.Expression) is "Status201Created") == true)
                || Calls(method).Any(call => NameOf(call.Expression) is "HandleCreated" or "Created" or "CreatedAtAction" or "CreatedAtRoute")
                || IsCreationPost(method);

    private static bool IsCreationPost(MethodDeclarationSyntax method) {
        string[] verbs = ["Create", "Add", "Adopt", "Generate", "Duplicate", "Copy", "Clone", "Invite", "Repeat"];
        return method.AttributeLists.SelectMany(list => list.Attributes).Any(attribute =>
            NameOf(attribute.Name) is "HttpPost" or "HttpPostAttribute" &&
            (verbs.Any(verb => method.Identifier.ValueText.StartsWith(verb, StringComparison.Ordinal))
                || attribute.ArgumentList?.Arguments.Any(arg => arg.Expression is LiteralExpressionSyntax literal
                    && literal.Token.ValueText.Split('/').Intersect(verbs, StringComparer.OrdinalIgnoreCase).Any()) == true));
    }

    private static IEnumerable<InvocationExpressionSyntax> Calls(MethodDeclarationSyntax method) =>
        method.DescendantNodes().OfType<InvocationExpressionSyntax>();

    private static string ActionName(MethodDeclarationSyntax action) =>
        $"{((ClassDeclarationSyntax)action.Parent!).Identifier.ValueText}.{action.Identifier.ValueText}";

    private static string? Actor(MethodDeclarationSyntax action) => action.ParameterList.Parameters
        .FirstOrDefault(parameter => HasAttribute(parameter.AttributeLists, "FromCurrentUser"))?.Identifier.ValueText;

    private static bool HasArgument(InvocationExpressionSyntax call, string name) =>
        call.ArgumentList.Arguments.Any(arg => arg.Expression is IdentifierNameSyntax id && id.Identifier.ValueText.Equals(name, StringComparison.Ordinal));

    private static string? MissingReplay(MethodDeclarationSyntax action) {
        string name = ActionName(action);
        if (!HasAttribute(action.AttributeLists, "HttpPost")) {
            return name + " (outside POST filter)";
        }
        if (!HasAttribute(action.AttributeLists, "EnableIdempotency")) {
            return name + " (no key filter)";
        }
        string? actor = Actor(action);
        InvocationExpressionSyntax[] calls = [.. Calls(action).Where(call => NameOf(call.Expression) is
            "HandleCreated" or "HandleOk" or "HandleNoContent" or "Created" or "CreatedAtAction" or "CreatedAtRoute")];
        if (actor is null || calls.Length == 0) {
            return name;
        }
        ExpressionSyntax operation = SyntaxFactory.ParseExpression(
            $"IdempotencyRequestContext.GetAtomicOperation(HttpContext, {actor})");
        return calls.All(call => NameOf(call.Expression) is "HandleCreated" or "HandleOk" or "HandleNoContent"
            && call.ArgumentList.Arguments.FirstOrDefault()?.Expression is WithExpressionSyntax { Expression: InvocationExpressionSyntax mapping } command
            && ForwardsActor(mapping, command, actor)
            && command.Initializer.Expressions.OfType<AssignmentExpressionSyntax>().Any(assignment =>
                NameOf(assignment.Left) is "Operation" && SyntaxFactory.AreEquivalent(operation, assignment.Right))) ? null : name;
    }

    private static bool ForwardsActor(InvocationExpressionSyntax mapping, WithExpressionSyntax command, string actor) {
        AssignmentExpressionSyntax? owner = command.Initializer.Expressions.OfType<AssignmentExpressionSyntax>()
            .FirstOrDefault(assignment => NameOf(assignment.Left) is "UserId");
        if (owner is not null) {
            return owner.Right is IdentifierNameSyntax id && id.Identifier.ValueText.Equals(actor, StringComparison.Ordinal);
        }
        return (mapping.Expression is MemberAccessExpressionSyntax { Expression: IdentifierNameSyntax receiver } && receiver.Identifier.ValueText.Equals(actor, StringComparison.Ordinal))
            || (mapping.ArgumentList.Arguments.FirstOrDefault()?.Expression is IdentifierNameSyntax first && first.Identifier.ValueText.Equals(actor, StringComparison.Ordinal));
    }

    private static bool HasAttribute(SyntaxList<AttributeListSyntax> lists, string name) =>
        lists.SelectMany(list => list.Attributes).Any(attribute => NameOf(attribute.Name).Equals(name, StringComparison.Ordinal)
            || NameOf(attribute.Name).Equals(name + "Attribute", StringComparison.Ordinal));

    private static string NameOf(ExpressionSyntax expression) => expression switch {
        SimpleNameSyntax name => name.Identifier.ValueText,
        MemberAccessExpressionSyntax access => access.Name.Identifier.ValueText,
        QualifiedNameSyntax qualified => qualified.Right.Identifier.ValueText,
        _ => string.Empty,
    };
}
