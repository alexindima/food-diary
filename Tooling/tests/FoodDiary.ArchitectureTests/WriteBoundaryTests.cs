using System.Reflection;
using System.Xml.Linq;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class WriteBoundaryTests {
    // These requests predate explicit ownership. Remove entries when their actual commit policy is classified.
    private static readonly string[] Unclassified = [
        "BootstrapInitialAdminCommand",
        "CancelSubscriptionCommand",
        "CleanupAdminMcpDraftsCommand",
        "CleanupExpiredNotificationsCommand",
        "CleanupFastingTelemetryCommand",
        "CleanupLoginEventsCommand",
        "CleanupMarketingAttributionCommand",
        "CleanupOrphanImagesCommand",
        "CleanupSessionsCommand",
        "CreateAchievementDefinitionCommand",
        "CreateCheckoutSessionCommand",
        "CreateLessonCommand",
        "CreateUserByAdministratorCommand",
        "DeleteDailyAdviceGroupCommand",
        "DeleteFoodRecognitionCommand",
        "DeleteLessonCommand",
        "DismissContentReportCommand",
        "EnsureUserPremiumRoleCommand",
        "ImportCatalogProductCommand",
        "ImportCatalogRecipeCommand",
        "ImportDailyAdvicePairsCommand",
        "ImportDailyAdvicesCommand",
        "ImportLessonsCommand",
        "ProcessBillingWebhookInboxCommand",
        "ProcessNextFoodRecognitionCommand",
        "ProcessOwnedImageDeletionsCommand",
        "ProcessQueuedBillingWebhookCommand",
        "ProcessTelegramStarsUpdateCommand",
        "PurgeOwnedFixtureUsersCommand",
        "QueueSubscriptionCancellationEmailCommand",
        "ReconcileAchievementsCommand",
        "RecordPremiumConversionCommand",
        "RecoverStarsRefundCancellationCommand",
        "RemoveUserPremiumRoleCommand",
        "RenewDueSubscriptionsCommand",
        "ReplayFailedPaddleNotificationsCommand",
        "ReviewContentReportCommand",
        "SendAdminMailReplyCommand",
        "SendBugAcknowledgementsCommand",
        "SendCancellationConfirmationsCommand",
        "SendFastingNotificationsCommand",
        "SendTelegramCancellationConfirmationsCommand",
        "SendWeeklyGoalRemindersCommand",
        "SetUserManualPremiumGrantCommand",
        "SetUserPasswordByAdministratorCommand",
        "SubmitCancellationFeedbackCommand",
        "TestAdminAiPromptCommand",
        "TestAiPromptCommand",
        "UpdateAchievementDefinitionCommand",
        "UpdateDailyAdviceGroupCommand",
        "UpdateLessonCommand",
        "UpdateUserByAdministratorCommand",
        "UpsertAiPromptCommand",
        "UpsertEmailTemplateCommand",
    ];

    private static readonly Lazy<Type[]> Handlers = new(() => [.. ModuleSourceCatalog.ApplicationRoots.Values
        .Select(root => Directory.GetFiles(root, "*.csproj").Single())
        .Select(project => Assembly.Load(XDocument.Load(project).Descendants("AssemblyName").SingleOrDefault()?.Value
            ?? Path.GetFileNameWithoutExtension(project)))
        .SelectMany(assembly => assembly.GetTypes())
        .Where(type => !type.IsAbstract && !type.ContainsGenericParameters && Requests(type).Any())]);

    [Fact]
    public void EveryNewCommand_DeclaresOneCommitOwner() {
        Type[] commands = [.. Handlers.Value.SelectMany(Requests).Distinct()
            .Where(request => request.Name.EndsWith("Command", StringComparison.Ordinal))];
        Assert.NotEmpty(commands);
        Assert.All(commands, request => Assert.True(OwnerCount(request) <= 1,
            $"{request.FullName} declares conflicting transaction owners."));
        string[] missing = [.. commands.Where(request => OwnerCount(request) == 0)
            .Select(request => request.Name).Order(StringComparer.Ordinal)];
        Assert.Equal(Unclassified, missing);
    }

    [Fact]
    public void ImmediateWritePorts_RequireTransactionAndRegressionEvidence() {
        Assert.True(RequiresTransaction(typeof(IMealAchievementEvaluationRequest)));
        Assert.True(RequiresTransaction(typeof(IDietologistRoleGrant)));
        Assert.DoesNotContain(Handlers.Value, handler =>
            handler.Namespace?.StartsWith("FoodDiary.Modules.Dietologist.", StringComparison.Ordinal) == true
            && handler.GetConstructors().Any(constructor => constructor.GetParameters()
                .Any(parameter => parameter.ParameterType == typeof(IUserRoleMembershipService))));
        Type[] handlers = [.. Handlers.Value.Where(handler => handler.GetConstructors()
            .Any(constructor => constructor.GetParameters().Any(parameter => RequiresTransaction(parameter.ParameterType))))];
        Assert.NotEmpty(handlers);
        Type[] immediate = [.. handlers.SelectMany(Requests).Distinct()];
        Assert.All(immediate, request => Assert.True(HasTransaction(request),
            $"{request.FullName} requires IAtomicCommand or an explicit live caller transaction."));
        Type[] receipts = [.. Handlers.Value.SelectMany(Requests).Distinct()
            .Where(typeof(IIdempotentAtomicCommand).IsAssignableFrom)];
        Assert.NotEmpty(receipts);
        HashSet<string> evidence = IntegrationEvidence();
        Assert.All(immediate.Concat(receipts).Distinct(), request => Assert.Contains(request.Name, evidence));
        Assert.All(evidence, name => Assert.Single(Handlers.Value.SelectMany(Requests).Distinct(), request =>
            string.Equals(name, request.Name, StringComparison.Ordinal)));
    }

    [Fact]
    public void RetriableHandlers_DoNotAcquireExternalTransports() {
        Type[] retriable = [.. Handlers.Value.Where(handler => Requests(handler).Any(HasTransaction))];
        Assert.NotEmpty(retriable);
        foreach (Type handler in retriable) {
            foreach (ParameterInfo parameter in handler.GetConstructors().SelectMany(ctor => ctor.GetParameters())) {
                Assert.False(IsExternalTransport(parameter.ParameterType),
                    $"{handler.FullName} acquires {parameter.ParameterType}. Provider retry can repeat delivery. Queue it in the transaction.");
            }
        }
    }

    // Compare the push port by its full name so the test does not need to import the notification delivery stack.
    private static bool IsExternalTransport(Type dependency) =>
        typeof(HttpMessageInvoker).IsAssignableFrom(dependency)
        || typeof(IEmailTransport).IsAssignableFrom(dependency)
        || typeof(IBillingTelegramMessageSender).IsAssignableFrom(dependency)
        || typeof(IBillingProviderGateway).IsAssignableFrom(dependency)
        || typeof(IBillingRecurringProviderGateway).IsAssignableFrom(dependency)
        || typeof(IOpenAiFoodClient).IsAssignableFrom(dependency)
        || dependency.FullName is "FoodDiary.Modules.Notifications.Application.Abstractions.Common.IWebPushNotificationSender"
        || dependency.GetGenericArguments().Any(IsExternalTransport)
        || (dependency.IsArray && IsExternalTransport(dependency.GetElementType()!));

    [Fact]
    public void Guards_DistinguishStagingFromImmediateWritesAndRejectConflictingModes() {
        Assert.True(IsExternalTransport(typeof(IEnumerable<IBillingRecurringProviderGateway>)));
        Assert.True(IsExternalTransport(typeof(HttpClient)));
        Assert.True(IsExternalTransport(typeof(IEmailTransport)));
        Assert.False(IsExternalTransport(typeof(IMealAchievementEvaluationRequest)));
        Assert.False(HasTransaction(typeof(Staged)));
        Assert.False(HasTransaction(typeof(Ordinary)));
        Assert.True(HasTransaction(typeof(Joined)));
        Assert.Equal(2, OwnerCount(typeof(Conflicting)));
        Assert.Equal(0, OwnerCount(typeof(Unspecified)));
    }

    private static IEnumerable<Type> Requests(Type handler) => handler.GetInterfaces()
        .Where(contract => contract.IsGenericType && contract.GetGenericTypeDefinition() == typeof(IRequestHandler<,>))
        .Select(contract => contract.GetGenericArguments()[0]);

    private static bool RequiresTransaction(Type port) => port.IsInterface && port.GetMethods()
        .Any(method => method.IsDefined(typeof(RequiresTransactionAttribute), inherit: false));

    private static bool HasTransaction(Type request) =>
        typeof(IAtomicCommand).IsAssignableFrom(request) || typeof(IRequiresTransaction).IsAssignableFrom(request);

    private static int OwnerCount(Type request) =>
        new[] { typeof(ITransactionalCommand), typeof(IStagedCommand), typeof(IRequiresTransaction), typeof(IIndependentlyCommittedRequest) }
            .Count(marker => marker.IsAssignableFrom(request));

    private static HashSet<string> IntegrationEvidence() {
        string root = ArchitectureTestPaths.FromRoot("Hosts", "tests", "FoodDiary.Web.Api.IntegrationTests");
        var commands = new HashSet<string>(StringComparer.Ordinal);
        foreach (string file in ModuleSourceCatalog.RequiredFiles(root)) {
            string source = File.ReadAllText(file);
            if (!source.Contains("WriteGuarantee", StringComparison.Ordinal)) {
                continue;
            }
            foreach (MethodDeclarationSyntax method in CSharpSyntaxTree.ParseText(source).GetRoot().DescendantNodes().OfType<MethodDeclarationSyntax>()) {
                AttributeSyntax[] attributes = [.. method.AttributeLists.SelectMany(list => list.Attributes)];
                foreach (AttributeSyntax link in attributes.Where(attribute => attribute.Name.ToString() is "WriteGuarantee" or "WriteGuaranteeAttribute")) {
                    Assert.Contains(attributes, attribute => attribute.Name.ToString() is "RequiresDockerFact" or "RequiresDockerTheory");
                    LiteralExpressionSyntax command = Assert.IsType<LiteralExpressionSyntax>(link.ArgumentList!.Arguments.Single().Expression);
                    commands.Add(command.Token.ValueText);
                }
            }
        }
        return commands;
    }

    [ExcludeFromCodeCoverage]
    private sealed record Ordinary : ICommand<Unit>;
    [ExcludeFromCodeCoverage]
    private sealed record Staged : IRequest<Unit>, IStagedCommand;
    [ExcludeFromCodeCoverage]
    private sealed record Joined : IRequest<Unit>, IRequiresTransaction;
    [ExcludeFromCodeCoverage]
    private sealed record Unspecified : IRequest<Unit>;
    [ExcludeFromCodeCoverage]
    private sealed record Conflicting : ICommand<Unit>, IIndependentlyCommittedRequest;
}
