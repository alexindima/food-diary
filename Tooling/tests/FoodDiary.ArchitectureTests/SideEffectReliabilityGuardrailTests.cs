using System.Globalization;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class SideEffectReliabilityGuardrailTests {
    [Fact]
    public void AuditInfrastructure_QueuesWritesInTheCommandScope() {
        string project = ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Audit.Infrastructure");
        static IEnumerable<InvocationExpressionSyntax> Calls(string path) => CSharpSyntaxTree
            .ParseText(File.ReadAllText(path)).GetCompilationUnitRoot().DescendantNodes().OfType<InvocationExpressionSyntax>();

        InvocationExpressionSyntax registration = Assert.Single(
            Calls(Path.Combine(project, "AuditInfrastructureRegistration.cs")),
            static call => call.Expression is MemberAccessExpressionSyntax { Name: GenericNameSyntax name }
                && name.TypeArgumentList.Arguments.FirstOrDefault()?.ToString() is "IAuditLogger");
        Assert.Equal("services.AddScoped<IAuditLogger, PostCommitAuditLogger>", registration.Expression.ToString());

        InvocationExpressionSyntax write = Assert.Single(
            Calls(Path.Combine(project, "Persistence", "PostCommitAuditLogger.cs")),
            static call => call.Expression.ToString() is "writer.Log");
        LambdaExpressionSyntax callback = Assert.Single(write.Ancestors().OfType<LambdaExpressionSyntax>());
        Assert.Equal("actions.Enqueue", callback.Ancestors().OfType<InvocationExpressionSyntax>().First().Expression.ToString());
    }

    [Fact]
    public void MediatorNotificationDispatch_IsSequentialForSharedTransactionalScopes() {
        string mediatorPath = ArchitectureTestPaths.FromRoot(
            "Shared",
            "FoodDiary.Mediator",
            "DefaultMediator.cs");
        CompilationUnitSyntax root = CSharpSyntaxTree
            .ParseText(File.ReadAllText(mediatorPath))
            .GetCompilationUnitRoot();
        MethodDeclarationSyntax[] dispatchMethods = [.. root
            .DescendantNodes()
            .OfType<MethodDeclarationSyntax>()
            .Where(static method => method.Identifier.ValueText is "PublishToHandlers" or "PublishObjectToHandlers")];

        Assert.Equal(2, dispatchMethods.Length);
        Assert.All(dispatchMethods, static method => {
            Assert.DoesNotContain(
                method.DescendantNodes().OfType<InvocationExpressionSyntax>(),
                static invocation => invocation.Expression.ToString().EndsWith("Task.WhenAll", StringComparison.Ordinal));
            Assert.Single(method.DescendantNodes().OfType<ForEachStatementSyntax>());
            Assert.NotEmpty(method.DescendantNodes().OfType<AwaitExpressionSyntax>());
        });
    }

    [Fact]
    public void ApplicationRuntimeTelemetry_IsExportedByRequestAndJobHosts() {
        string apiTelemetryPath = ArchitectureTestPaths.FromRoot(
            "FoodDiary.Web.Api",
            "Extensions",
            "ApiTelemetryServiceCollectionExtensions.cs");
        string jobTelemetryPath = ArchitectureTestPaths.FromRoot(
            "FoodDiary.JobManager",
            "Services",
            "JobManagerTelemetryServiceCollectionExtensions.cs");

        Assert.Contains(
            ".AddMeter(\"FoodDiary.Application.Runtime\")",
            File.ReadAllText(apiTelemetryPath),
            StringComparison.Ordinal);
        Assert.Contains(
            ".AddMeter(\"FoodDiary.Application.Runtime\")",
            File.ReadAllText(jobTelemetryPath),
            StringComparison.Ordinal);
    }

    [Fact]
    public void PostCommitQueueContract_DocumentsBestEffortSemantics() {
        string contractPath = ArchitectureTestPaths.FromRoot(
            "Shared",
            "FoodDiary.Application.Contracts",
            "Common",
            "Abstractions",
            "Persistence",
            "IPostCommitActionQueue.cs");
        string source = File.ReadAllText(contractPath);

        Assert.Contains("best-effort", source, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("not a durable delivery mechanism", source, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("transactional outbox", source, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void ApplicationPostCommitActions_AreNamedForOperationalLogs() {
        string root = ArchitectureTestPaths.RepositoryRoot;

        string[] violations = [.. ModuleSourceCatalog.ApplicationFiles()
            .SelectMany(path => File.ReadLines(path)
                .Select((line, index) => new { path, index, line = line.Trim() }))
            .Where(static entry => entry.line.Contains("postCommitActionQueue.Enqueue(", StringComparison.Ordinal))
            .Where(static entry => !entry.line.Contains("postCommitActionQueue.Enqueue(\"", StringComparison.Ordinal))
            .Select(entry => string.Create(
                CultureInfo.InvariantCulture,
                $"{Path.GetRelativePath(root, entry.path)}:{entry.index + 1}"))
            .Order(StringComparer.Ordinal)];

        Assert.Empty(violations);
    }

    [Fact]
    public void PostCommitActionCallSites_DoNotDependOnCriticalDurableSideEffectServices() {
        string root = ArchitectureTestPaths.RepositoryRoot;
        string[] forbiddenPatterns = [
            "IEmailOutbox",
            "IEmailSender",
            "IDietologistEmailSender",
            "IEmailTransport",
            "IImageObjectDeletionOutbox",
            "IImageObjectDeletionOutboxProcessor",
            "INotificationWebPushOutbox",
            "INotificationWebPushOutboxProcessor",
        ];

        string[] violations = [.. ModuleSourceCatalog.ApplicationFiles()
            .Where(path => File.ReadAllText(path).Contains("postCommitActionQueue.Enqueue(", StringComparison.Ordinal))
            .SelectMany(path => File.ReadLines(path)
                .Select((line, index) => new { path, index, line }))
            .Where(entry => forbiddenPatterns.Any(pattern => entry.line.Contains(pattern, StringComparison.Ordinal)))
            .Select(entry => string.Create(
                CultureInfo.InvariantCulture,
                $"{Path.GetRelativePath(root, entry.path)}:{entry.index + 1}"))
            .Order(StringComparer.Ordinal)];

        Assert.Empty(violations);
    }

    [Fact]
    public void OutboxProcessors_UseSharedProcessingPolicyForRetriesAndErrorTruncation() {
        string root = ArchitectureTestPaths.RepositoryRoot;
        string persistenceRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Infrastructure", "Persistence");
        string policyPath = ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Outbox.Infrastructure", "Persistence", "OutboxProcessingPolicy.cs");
        string[] forbiddenPatterns = [
            "private static TimeSpan CalculateRetryDelay",
            "private static string TruncateError",
            "Math.Pow(2, Math.Min(attemptCount",
            "error[..MaxErrorLength]",
        ];

        string[] violations = [.. ModuleSourceCatalog.InfrastructureFiles()
            .Where(path => !string.Equals(path, policyPath, StringComparison.OrdinalIgnoreCase))
            .SelectMany(path => File.ReadLines(path)
                .Select((line, index) => new { path, index, line }))
            .Where(entry => forbiddenPatterns.Any(pattern => entry.line.Contains(pattern, StringComparison.Ordinal)))
            .Select(entry => string.Create(
                CultureInfo.InvariantCulture,
                $"{Path.GetRelativePath(root, entry.path)}:{entry.index + 1}"))
            .Order(StringComparer.Ordinal)];

        Assert.Empty(violations);
    }

    [Fact]
    public void OutboxMessageClaimer_DoesNotUseReflectionForMessageOperations() {
        string claimerPath = ArchitectureTestPaths.FromRoot(
            "Shared",
            "FoodDiary.Outbox.Infrastructure",
            "Persistence",
            "OutboxMessageClaimer.cs");
        string source = File.ReadAllText(claimerPath);

        Assert.DoesNotContain("System.Reflection", source, StringComparison.Ordinal);
        Assert.DoesNotContain("GetMethod(", source, StringComparison.Ordinal);
        Assert.DoesNotContain(".Invoke(", source, StringComparison.Ordinal);
        Assert.Contains("where TMessage : class, IOutboxMessage", source, StringComparison.Ordinal);
    }

    [Fact]
    public void InfrastructureOutboxMessages_ImplementOutboxMessageContract() {
        string root = ArchitectureTestPaths.RepositoryRoot;
        string persistenceRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Infrastructure", "Persistence");
        string[] outboxMessageFiles = [.. SourceScanner.SourceFiles(persistenceRoot)
            .Concat(SourceScanner.SourceFiles(ArchitectureTestPaths.FromRoot("Modules", "Notifications", "PersistenceModel")))
            .Where(static path => Path.GetFileName(path).EndsWith("OutboxMessage.cs", StringComparison.Ordinal) &&
                                  !string.Equals(Path.GetFileName(path), "IOutboxMessage.cs", StringComparison.Ordinal))];

        string[] violations = [.. outboxMessageFiles
            .Where(path => !File.ReadAllText(path).Contains(": IOutboxMessage", StringComparison.Ordinal))
            .Select(path => Path.GetRelativePath(root, path))
            .Order(StringComparer.Ordinal)];

        Assert.Empty(violations);
    }
    [Fact]
    public void OutboxClaiming_ExcludesDeadLetteredMessages() {
        string claimerPath = ArchitectureTestPaths.FromRoot(
            "Shared",
            "FoodDiary.Outbox.Infrastructure",
            "Persistence",
            "OutboxMessageClaimer.cs");
        string source = File.ReadAllText(claimerPath);

        Assert.Contains("AND \"DeadLetteredOnUtc\" IS NULL", source, StringComparison.Ordinal);
        Assert.Contains("EF.Property<DateTime?>(message, \"DeadLetteredOnUtc\") == null", source, StringComparison.Ordinal);
    }

    [Fact]
    public void OutboxProcessors_DeadLetterAfterSharedMaxAttempts() {
        string enginePath = ArchitectureTestPaths.FromRoot(
            "Shared",
            "FoodDiary.Outbox.Infrastructure",
            "Persistence",
            "OutboxProcessingEngine.cs");
        string source = File.ReadAllText(enginePath);

        Assert.Contains("OutboxProcessingPolicy.ShouldDeadLetter", source, StringComparison.Ordinal);
        Assert.Contains("MarkDeadLettered", source, StringComparison.Ordinal);
        Assert.Contains("OutboxProcessingPolicy.MaxAttemptCount", source, StringComparison.Ordinal);
    }

    [Fact]
    public void InfrastructureOutboxMessages_ExposeDeadLetterTimestamp() {
        string root = ArchitectureTestPaths.RepositoryRoot;
        string persistenceRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Infrastructure", "Persistence");
        string[] outboxMessageFiles = [.. SourceScanner.SourceFiles(persistenceRoot)
            .Concat(SourceScanner.SourceFiles(ArchitectureTestPaths.FromRoot("Modules", "Notifications", "PersistenceModel")))
            .Where(static path => Path.GetFileName(path).EndsWith("OutboxMessage.cs", StringComparison.Ordinal) &&
                                  !string.Equals(Path.GetFileName(path), "IOutboxMessage.cs", StringComparison.Ordinal))];

        string[] violations = [.. outboxMessageFiles
            .Where(path => !File.ReadAllText(path).Contains("DeadLetteredOnUtc", StringComparison.Ordinal))
            .Select(path => Path.GetRelativePath(root, path))
            .Order(StringComparer.Ordinal)];

        Assert.Empty(violations);
    }
    [Fact]
    public void OutboxProcessors_RecordOperationalTelemetry() {
        string enginePath = ArchitectureTestPaths.FromRoot(
            "Shared",
            "FoodDiary.Outbox.Infrastructure",
            "Persistence",
            "OutboxProcessingEngine.cs");
        string source = File.ReadAllText(enginePath);

        string[] requiredPatterns = [
            "RecordOutboxMessages(outboxName, \"claimed\"",
            "RecordOutboxMessages(outboxName, \"processed\"",
            "RecordOutboxMessages(outboxName, \"retried\"",
            "RecordOutboxMessages(outboxName, \"dead_lettered\"",
            "RecordOutboxMessages(outboxName, \"reclaimed\"",
            "RecordOutboxMessages(outboxName, \"dispatch_timeout\"",
            "RecordOutboxProcessingDuration(outboxName",
        ];

        Assert.All(requiredPatterns, pattern => Assert.Contains(pattern, source, StringComparison.Ordinal));
    }

    [Fact]
    public void InfrastructureTelemetry_DefinesOutboxOperationalMetrics() {
        string telemetryPath = ArchitectureTestPaths.FromRoot(
            "Shared",
            "FoodDiary.Outbox.Infrastructure",
            "Diagnostics",
            "OutboxTelemetry.cs");
        string source = File.ReadAllText(telemetryPath);

        Assert.Contains("fooddiary.outbox.messages", source, StringComparison.Ordinal);
        Assert.Contains("fooddiary.outbox.processing.duration", source, StringComparison.Ordinal);
        Assert.Contains("fooddiary.outbox.name", source, StringComparison.Ordinal);
        Assert.Contains("fooddiary.outbox.outcome", source, StringComparison.Ordinal);
    }
    [Fact]
    public void EventTaxonomyContracts_DocumentDomainAndIntegrationEventBoundaries() {
        string domainEventPath = ArchitectureTestPaths.FromRoot(
            "Shared",
            "FoodDiary.Domain.Primitives",
            "IDomainEvent.cs");
        string integrationEventPath = ArchitectureTestPaths.FromRoot(
            "Shared",
            "FoodDiary.Application.Contracts",
            "Common",
            "Abstractions",
            "Events",
            "IIntegrationEvent.cs");
        string taxonomyPath = ArchitectureTestPaths.FromRoot(
            "docs",
            "backend",
            "BACKEND_EVENT_TAXONOMY.md");

        string domainEventSource = File.ReadAllText(domainEventPath);
        string integrationEventSource = File.ReadAllText(integrationEventPath);
        string taxonomySource = File.ReadAllText(taxonomyPath);

        Assert.Contains("committing the current transaction", domainEventSource, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("must not call", domainEventSource, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("committed application fact", integrationEventSource, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("durable outbox", integrationEventSource, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("Domain Event", taxonomySource, StringComparison.Ordinal);
        Assert.Contains("Integration Event", taxonomySource, StringComparison.Ordinal);
        Assert.Contains("Outbox Message", taxonomySource, StringComparison.Ordinal);
        Assert.Contains("Post-Commit Action", taxonomySource, StringComparison.Ordinal);
    }

    [Fact]
    public void ApplicationLayer_DoesNotDeclareDomainEvents() {
        string root = ArchitectureTestPaths.RepositoryRoot;

        string[] violations = [.. ModuleSourceCatalog.ApplicationFiles()
            .SelectMany(path => File.ReadLines(path)
                .Select((line, index) => new { path, index, line }))
            .Where(static entry => entry.line.Contains(": IDomainEvent", StringComparison.Ordinal) ||
                                   entry.line.Contains("DomainEvent :", StringComparison.Ordinal))
            .Select(entry => string.Create(
                CultureInfo.InvariantCulture,
                $"{Path.GetRelativePath(root, entry.path)}:{entry.index + 1}"))
            .Order(StringComparer.Ordinal)];

        Assert.Empty(violations);
    }

    [Fact]
    public void CriticalSideEffectServices_WriteDurableOutboxState() {
        string emailSenderPath = ArchitectureTestPaths.FromRoot(
            "Modules",
            "Identity",
            "Application",
            "Authentication",
            "Services",
            "EmailSender.cs");
        string dietologistEmailSenderPath = ArchitectureTestPaths.FromRoot(
            "Modules",
            "Dietologist",
            "Application",
            "Services",
            "DietologistEmailSender.cs");
        string notificationWriterPath = ArchitectureTestPaths.FromRoot(
            "Modules",
            "Notifications",
            "Application",
            "Services",
            "NotificationWriter.cs");
        string imageCleanupPath = ArchitectureTestPaths.FromRoot(
            "Modules",
            "Images",
            "Application",
            "Services",
            "ImageAssetCleanupService.cs");
        string userCleanupPath = ArchitectureTestPaths.FromRoot(
            "Modules",
            "Users",
            "Infrastructure",
            "Persistence",
            "Users",
            "UserCleanupService.cs");

        string emailSenderSource = File.ReadAllText(emailSenderPath);
        string dietologistEmailSenderSource = File.ReadAllText(dietologistEmailSenderPath);
        string notificationWriterSource = File.ReadAllText(notificationWriterPath);
        string imageCleanupSource = File.ReadAllText(imageCleanupPath);
        string userCleanupSource = File.ReadAllText(userCleanupPath);
        string imagePurgeSource = File.ReadAllText(ArchitectureTestPaths.FromRoot(
            "Modules", "Images", "Infrastructure", "Persistence", "ImagesUserDataPurgeParticipant.cs"));
        string imageOutboxExtensionsSource = File.ReadAllText(ArchitectureTestPaths.FromRoot(
            "Modules", "Images", "Application.Abstractions", "Common", "ImageObjectDeletionOutboxExtensions.cs"));

        Assert.Contains("emailOutbox.EnqueueAsync", emailSenderSource, StringComparison.Ordinal);
        Assert.Contains("emailOutbox.EnqueueAsync", dietologistEmailSenderSource, StringComparison.Ordinal);
        Assert.Contains("webPushOutbox.EnqueueAsync", notificationWriterSource, StringComparison.Ordinal);
        Assert.Contains("imageObjectDeletionOutbox.EnqueueAssetObjectsAsync", imageCleanupSource, StringComparison.Ordinal);
        Assert.DoesNotContain("imageStorageService.DeleteAsync", imageCleanupSource, StringComparison.Ordinal);
        Assert.Contains("participant.PurgeAsync", userCleanupSource, StringComparison.Ordinal);
        Assert.Contains("imageObjectDeletionOutbox.EnqueueAssetObjectsAsync", imagePurgeSource, StringComparison.Ordinal);
        Assert.DoesNotContain("imageStorageService.DeleteAsync", imagePurgeSource, StringComparison.Ordinal);
        Assert.Contains("outbox.EnqueueAsync", imageOutboxExtensionsSource, StringComparison.Ordinal);
    }
    [Fact]
    public void ArchitectureRoadmap_DocumentsDurableSideEffectDirection() {
        string roadmapPath = ArchitectureTestPaths.FromRoot(
            "docs",
            "backend",
            "ARCHITECTURE_IMPROVEMENT_ROADMAP.md");
        string source = File.ReadAllText(roadmapPath);

        Assert.Contains("Durable Side Effects", source, StringComparison.Ordinal);
        Assert.Contains("Event Taxonomy", source, StringComparison.Ordinal);
        Assert.Contains("Shared Outbox Policy", source, StringComparison.Ordinal);
        Assert.Contains("Keep JobManager Thin", source, StringComparison.Ordinal);
    }
}
