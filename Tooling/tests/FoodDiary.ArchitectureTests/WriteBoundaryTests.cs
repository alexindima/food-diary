using FoodDiary.Modules.Statistics.Application.Queries.GetDiaryStatistics;
using FoodDiary.Modules.Statistics.Application.Queries.GetStatisticsSummary;
using System.Reflection;
using System.Xml.Linq;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Commands.CreateWeightEntry;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Commands.UpdateWeightEntry;
using FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Commands.CreateWaistEntry;
using FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Commands.UpdateWaistEntry;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.SaveCatalogMealPlan;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Queries.GetShoppingListOverview;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipeById;
using FoodDiary.Modules.Meals.Application.Queries.GetMealById;
using FoodDiary.Modules.Meals.Application.Queries.GetMeals;
using FoodDiary.Modules.Meals.Application.Queries.GetMealsOverview;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyCheckIn;
using FoodDiary.Modules.Users.Contracts.Commands.InitializePendingBodyGoals;
using FoodDiary.Modules.Users.Contracts.Common;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class WriteBoundaryTests {
    private static readonly Lazy<Type[]> Handlers = new(() => [.. ModuleSourceCatalog.ApplicationRoots.Values
        .Select(root => Directory.GetFiles(root, "*.csproj").Single())
        .Select(project => Assembly.Load(XDocument.Load(project).Descendants("AssemblyName").SingleOrDefault()?.Value
            ?? Path.GetFileNameWithoutExtension(project)))
        .SelectMany(assembly => assembly.GetTypes())
        .Where(type => !type.IsAbstract && !type.ContainsGenericParameters && Requests(type).Any())]);

    [Fact]
    public void EditableChildCollections_RequireAnEditorRevision() {
        Type[] replacements = [.. Handlers.Value.SelectMany(Requests).Distinct()
            .Where(request => request.Name.EndsWith("Command", StringComparison.Ordinal) &&
                new[] { "Update", "Save", "Edit", "Replace" }.Any(prefix => request.Name.StartsWith(prefix, StringComparison.Ordinal)))
            .Where(request => request.GetProperties(BindingFlags.Instance | BindingFlags.Public).Any(property =>
                property.PropertyType.GetInterfaces().Append(property.PropertyType).Any(sequence =>
                    sequence.IsGenericType && sequence.GetGenericTypeDefinition() == typeof(IEnumerable<>) &&
                    sequence.GetGenericArguments()[0] != typeof(string) && sequence.GetGenericArguments()[0] != typeof(char) &&
                    sequence.GetGenericArguments()[0] != typeof(byte))))];
        Assert.Contains(replacements, type => type.Name is "UpdateProductCommand");
        Assert.Contains(typeof(SaveCatalogMealPlanCommand), replacements);
        Assert.All(replacements, request => Assert.True(request.GetProperty("ExpectedRevision") is { GetMethod.IsPublic: true } revision &&
            revision.PropertyType == typeof(string),
            $"{request.Name} replaces owned children and must carry the editor's original ExpectedRevision."));
    }

    [Fact]
    public void EveryCommand_DeclaresOneCommitOwner() {
        Type[] commands = [.. Handlers.Value.SelectMany(Requests).Distinct()
            .Where(request => request.Name.EndsWith("Command", StringComparison.Ordinal))];
        Assert.NotEmpty(commands);
        Assert.All(commands, request => Assert.True(OwnerCount(request) == 1,
            $"{request.FullName} must declare exactly one commit policy."));
    }

    [Fact]
    public void ImmediateWritePorts_RequireTransactionAndRegressionEvidence() {
        Assert.True(RequiresTransaction(typeof(IMealAchievementEvaluationRequest)));
        Assert.True(RequiresTransaction(typeof(IUserCalendarAchievementEvaluationRequest)));
        Assert.True(RequiresTransaction(typeof(IDietologistRoleGrant)));
        Assert.True(RequiresTransaction(typeof(IUserRoleMembershipService)));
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
            .Where(typeof(IReplayableCommand).IsAssignableFrom)];
        Assert.NotEmpty(receipts);
        Assert.All(Handlers.Value.SelectMany(Requests).Distinct(), request =>
            Assert.True(HasConsistentReplayPolicy(request), $"{request.FullName} cannot ignore an operation or lack its owner."));
        HashSet<string> evidence = IntegrationEvidence();
        Assert.All(immediate.Concat(receipts).Distinct(), request => Assert.Contains(request.FullName!, evidence));
        Assert.All(evidence, name => Assert.Single(Handlers.Value.SelectMany(Requests).Distinct(), request =>
            string.Equals(name, request.FullName, StringComparison.Ordinal)));
    }

    [Fact]
    public void DirectDispatch_OfTransactionDependentRequests_HasAnAtomicCaller() {
        var nested = Handlers.Value.SelectMany(Requests).Distinct()
            .Where(typeof(IRequiresTransaction).IsAssignableFrom)
            .ToDictionary(type => type.FullName!, StringComparer.Ordinal);
        Assert.Contains(typeof(InitializePendingBodyGoalsCommand), nested.Values);
        Dictionary<string, Type> handlers = Handlers.Value.ToDictionary(type => type.FullName!, StringComparer.Ordinal);
        SyntaxTree[] trees = [.. ModuleSourceCatalog.ApplicationFiles()
            .Select(path => (Path: path, Source: File.ReadAllText(path)))
            .Where(file => file.Source.Contains(nameof(ISender.Send), StringComparison.Ordinal) &&
                nested.Values.Any(type => file.Source.Contains(type.Name, StringComparison.Ordinal)))
            .Select(file => CSharpSyntaxTree.ParseText(file.Source, path: file.Path))];
        CSharpCompilation compilation = ArchitectureSourceCompilation.Create(trees);
        var measurementWriters = new HashSet<Type>();
        foreach (SyntaxTree tree in trees) {
            SemanticModel model = compilation.GetSemanticModel(tree);
            foreach (InvocationExpressionSyntax call in tree.GetRoot().DescendantNodes().OfType<InvocationExpressionSyntax>()) {
                if (model.GetSymbolInfo(call).Symbol is not IMethodSymbol { Name: nameof(ISender.Send) } method ||
                    !string.Equals(method.ContainingType.ToDisplayString(), typeof(ISender).FullName, StringComparison.Ordinal) ||
                    model.GetEnclosingSymbol(call.SpanStart)?.ContainingType is not { } caller ||
                    !handlers.TryGetValue(caller.ToDisplayString(), out Type? handler)) {
                    continue;
                }
                foreach (ArgumentSyntax argument in call.ArgumentList.Arguments) {
                    if (model.GetTypeInfo(argument.Expression).Type is not { } target ||
                        !nested.TryGetValue(target.ToDisplayString(), out Type? command)) {
                        continue;
                    }
                    foreach (Type request in Requests(handler)) {
                        Assert.True(HasTransaction(request) || IsAwaitedBillingReservation(model, call),
                            $"{request.FullName} dispatches {command.Name} without a live transaction.");
                        if (command == typeof(InitializePendingBodyGoalsCommand)) {
                            measurementWriters.Add(request);
                        }
                    }
                }
            }
        }
        Assert.Contains(typeof(CreateWeightEntryCommand), measurementWriters);
        Assert.Contains(typeof(UpdateWeightEntryCommand), measurementWriters);
        Assert.Contains(typeof(CreateWaistEntryCommand), measurementWriters);
        Assert.Contains(typeof(UpdateWaistEntryCommand), measurementWriters);
    }

    // A renewal owns several short transactions separated by HTTP. Only the awaited
    // operation callback holds the lock. An outer runner elsewhere in the handler is insufficient.
    private static bool IsAwaitedBillingReservation(SemanticModel model, InvocationExpressionSyntax dispatch) {
        if (model.GetOperation(dispatch) is not IInvocationOperation { Parent: IAwaitOperation awaited }) {
            return false;
        }
        for (IOperation? current = awaited.Parent; current is not null; current = current.Parent) {
            if (current is ILocalFunctionOperation) {
                return false;
            }
            if (current is IAnonymousFunctionOperation callback) {
                return callback.Parent is IDelegateCreationOperation {
                    Parent: IArgumentOperation {
                        Parameter.Name: "operation",
                        Parent: IInvocationOperation {
                            TargetMethod.Name: nameof(IBillingTransactionRunner.ExecuteSerializedAsync),
                            Parent: IAwaitOperation,
                        } runner,
                    },
                } && SymbolEqualityComparer.Default.Equals(runner.TargetMethod.ContainingType,
                    model.Compilation.GetTypeByMetadataName(typeof(IBillingTransactionRunner).FullName!));
            }
        }
        return false;
    }

    [Theory]
    [InlineData("await runner.ExecuteSerializedAsync(key, async ct => await Send());", true)]
    [InlineData("await runner.ExecuteAsync(async ct => await Send());", false)]
    [InlineData("await runner.ExecuteSerializedAsync(key, async ct => await Task.Run(async () => await Send()));", false)]
    [InlineData("await runner.ExecuteSerializedAsync(key, ct => Task.CompletedTask); await Send();", false)]
    [InlineData("await runner.ExecuteSerializedAsync(key, ct => { _ = Send(); return Task.CompletedTask; });", false)]
    [InlineData("_ = runner.ExecuteSerializedAsync(key, async ct => await Send());", false)]
    public void ExplicitBillingTransaction_RequiresAnAwaitedDispatchInsideTheSerializedOperation(string statement, bool expected) {
        SyntaxTree tree = CSharpSyntaxTree.ParseText($$"""
            using FoodDiary.Modules.Billing.Application.Abstractions.Common;
            class Owner {
                Task Send() => Task.CompletedTask;
                async Task Run(IBillingTransactionRunner runner, string key) { {{statement}} }
            }
            """);
        SemanticModel model = ArchitectureSourceCompilation.Create([tree]).GetSemanticModel(tree);
        InvocationExpressionSyntax send = Assert.Single(tree.GetRoot().DescendantNodes().OfType<InvocationExpressionSyntax>(),
            call => call.Expression is IdentifierNameSyntax { Identifier.ValueText: "Send" });
        Assert.Equal(expected, IsAwaitedBillingReservation(model, send));
    }

    [Fact]
    public void SubscriptionWriters_RequireAnOwnerLockAndAnAtomicCommand() {
        Assert.True(RequiresTransaction(typeof(IWebPushSubscriptionLock)));
        Type[] writers = [.. Handlers.Value.Where(DependsOn<IWebPushSubscriptionWriteRepository>)];
        Assert.NotEmpty(writers);
        Assert.All(writers, handler => {
            Assert.True(DependsOn<IWebPushSubscriptionLock>(handler), $"{handler.Name} must serialize changes per owner.");
            Assert.All(Requests(handler), request => Assert.True(typeof(IAtomicCommand).IsAssignableFrom(request),
                $"{request.Name} must hold the subscription lock through commit."));
        });
    }

    [Fact]
    public void ShoppingLists_RejectIncompleteSnapshotsBeforeEnumeratingIngredients() {
        SyntaxTree[] trees = [.. ModuleSourceCatalog.ApplicationFiles(ModuleSourceCatalog.ApplicationRoot("MealPlanning"))
            .Select(path => (Path: path, Source: File.ReadAllText(path)))
            .Where(file => file.Source.Contains(nameof(MealPlanRecipeSnapshot.Ingredients), StringComparison.Ordinal))
            .Select(file => CSharpSyntaxTree.ParseText(file.Source, path: file.Path))];
        CSharpCompilation compilation = ArchitectureSourceCompilation.Create(trees);
        var consumers = new HashSet<string>(StringComparer.Ordinal);
        foreach (SyntaxTree tree in trees) {
            SemanticModel model = compilation.GetSemanticModel(tree);
            foreach (MemberAccessExpressionSyntax access in tree.GetRoot().DescendantNodes().OfType<MemberAccessExpressionSyntax>()) {
                if (model.GetSymbolInfo(access).Symbol is not IPropertySymbol { Name: nameof(MealPlanRecipeSnapshot.Ingredients) } property ||
                    !string.Equals(property.ContainingType.ToDisplayString(), typeof(MealPlanRecipeSnapshot).FullName, StringComparison.Ordinal)) {
                    continue;
                }
                consumers.Add(Path.GetFileName(tree.FilePath));
                ISymbol? recipe = model.GetSymbolInfo(access.Expression).Symbol;
                Assert.NotNull(recipe);
                Assert.Contains(access.Ancestors().OfType<BlockSyntax>().SelectMany(block => block.Statements.OfType<IfStatementSyntax>()),
                    guard => guard.Span.End < access.SpanStart && guard.Statement.DescendantNodesAndSelf().OfType<ReturnStatementSyntax>().Any() &&
                        guard.Condition.DescendantNodesAndSelf().OfType<MemberAccessExpressionSyntax>().Any(check =>
                            check.Name.Identifier.ValueText is nameof(MealPlanRecipeSnapshot.IngredientStatus) &&
                            SymbolEqualityComparer.Default.Equals(model.GetSymbolInfo(check.Expression).Symbol, recipe)));
            }
        }
        Assert.Contains("GenerateShoppingListCommandHandler.cs", consumers);
        Assert.Contains("SaveCatalogMealPlanCommandHandler.cs", consumers);
    }

    [Fact]
    public void SnapshotConsumers_KeepConsistentReadsAcrossExecutionModes() {
        Assert.True(DependsOn<IReadSnapshotExecutor>(typeof(GetRecipeByIdQueryHandler)));
        Assert.True(DependsOn<IMealProjectionReadRepository>(typeof(FavoriteMealSourceReadService)));
        Assert.True(DependsOn<IReadSnapshotExecutor>(typeof(GetMealByIdQueryHandler)));
        Assert.True(DependsOn<IReadSnapshotExecutor>(typeof(GetMealsQueryHandler)));
        Assert.True(DependsOn<IReadSnapshotExecutor>(typeof(GetMealsOverviewQueryHandler)));
        Assert.True(DependsOn<IReadSnapshotExecutor>(typeof(GetShoppingListOverviewQueryHandler)));
        Assert.True(DependsOn<IReadSnapshotExecutor>(typeof(GetWeeklyCheckInQueryHandler)));
        Assert.True(DependsOn<IReadSnapshotExecutor>(typeof(GetDiaryStatisticsQueryHandler)));
        Assert.True(DependsOn<IReadSnapshotExecutor>(typeof(GetStatisticsSummaryQueryHandler)));
        Type[] usageReports = [.. Handlers.Value.Where(handler =>
            DependsOn<IAiUsageQuery>(handler) || DependsOn<IAiQuotaBalanceQuery>(handler))];
        Assert.NotEmpty(usageReports);
        Assert.All(usageReports, handler => Assert.True(DependsOn<IReadSnapshotExecutor>(handler),
            $"{handler.Name} must read usage totals and their breakdown or quota in a single snapshot."));
        Type[] exporters = [.. Handlers.Value.Where(DependsOn<IPersonalDataArchiveReader>)];
        Assert.NotEmpty(exporters);
        Assert.All(exporters, handler => Assert.True(DependsOn<IReadSnapshotExecutor>(handler),
            $"{handler.Name} must read all personal archive sections within one bounded snapshot."));
        Type[] catalog = [.. Handlers.Value.Where(DependsOn<IMealPlanCatalogTransactionRunner>)];
        Assert.NotEmpty(catalog);
        Assert.All(catalog.SelectMany(Requests).Where(typeof(IReplayableCommand).IsAssignableFrom), command =>
            Assert.True(typeof(ISerializableReplayableCommand).IsAssignableFrom(command),
                $"{command.Name} must preserve serializable catalog reads when a key bypasses the local transaction runner."));
    }

    private static bool DependsOn<T>(Type handler) => handler.GetConstructors()
        .Any(ctor => ctor.GetParameters().Any(parameter => typeof(T).IsAssignableFrom(parameter.ParameterType)));

    [Fact]
    public void RetriableHandlers_DoNotAcquireExternalTransports() {
        Type[] retriable = [.. Handlers.Value.Where(handler => Requests(handler).Any(request => HasTransaction(request) || typeof(IReplayableCommand).IsAssignableFrom(request)))];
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
        || typeof(IStripeSubscriptionReader).IsAssignableFrom(dependency)
        || typeof(IOpenAiFoodClient).IsAssignableFrom(dependency)
        || dependency.FullName is "FoodDiary.Modules.Notifications.Application.Abstractions.Common.IWebPushNotificationSender"
        || dependency.GetGenericArguments().Any(IsExternalTransport)
        || (dependency.IsArray && IsExternalTransport(dependency.GetElementType()!));

    [Fact]
    public void Guards_DistinguishStagingFromImmediateWritesAndRejectConflictingModes() {
        Assert.True(IsExternalTransport(typeof(IEnumerable<IBillingRecurringProviderGateway>)));
        Assert.True(IsExternalTransport(typeof(IStripeSubscriptionReader)));
        Assert.True(IsExternalTransport(typeof(HttpClient)));
        Assert.True(IsExternalTransport(typeof(IEmailTransport)));
        Assert.False(IsExternalTransport(typeof(IMealAchievementEvaluationRequest)));
        Assert.False(HasTransaction(typeof(Staged)));
        Assert.False(HasTransaction(typeof(Ordinary)));
        Assert.True(HasTransaction(typeof(Joined)));
        Assert.Equal(2, OwnerCount(typeof(Conflicting)));
        Assert.Equal(0, OwnerCount(typeof(Unspecified)));
        Assert.False(HasConsistentReplayPolicy(typeof(IgnoredOperation)));
        Assert.False(HasConsistentReplayPolicy(typeof(MissingOwner)));
        Assert.True(HasConsistentReplayPolicy(typeof(Ordinary)));
    }

    private static IEnumerable<Type> Requests(Type handler) => handler.GetInterfaces()
        .Where(contract => contract.IsGenericType && contract.GetGenericTypeDefinition() == typeof(IRequestHandler<,>))
        .Select(contract => contract.GetGenericArguments()[0]);

    private static bool RequiresTransaction(Type port) => port.IsInterface && port.GetInterfaces().Append(port)
        .SelectMany(contract => contract.GetMethods())
        .Any(method => method.IsDefined(typeof(RequiresTransactionAttribute), inherit: false));

    private static bool HasConsistentReplayPolicy(Type request) {
        bool carriesOperation = request.GetProperties().Any(property => property.PropertyType == typeof(AtomicOperation));
        bool replayable = typeof(IReplayableCommand).IsAssignableFrom(request);
        return carriesOperation == replayable && (!replayable || typeof(IUserRequest).IsAssignableFrom(request));
    }

    private static bool HasTransaction(Type request) =>
        typeof(IAtomicCommand).IsAssignableFrom(request) || typeof(IRequiresTransaction).IsAssignableFrom(request);

    private static int OwnerCount(Type request) =>
        new[] { typeof(ITransactionalCommand), typeof(IStagedCommand), typeof(IRequiresTransaction), typeof(IIndependentlyCommittedRequest), typeof(IExternalEffectRequest) }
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
    private sealed record IgnoredOperation(Guid? UserId, AtomicOperation? Operation) : ICommand<Unit>, IUserRequest;
    [ExcludeFromCodeCoverage]
    private sealed record MissingOwner(AtomicOperation? Operation) : ICommand<Unit>, IReplayableCommand;
    [ExcludeFromCodeCoverage]
    private sealed record Staged : IRequest<Unit>, IStagedCommand;
    [ExcludeFromCodeCoverage]
    private sealed record Joined : IRequest<Unit>, IRequiresTransaction;
    [ExcludeFromCodeCoverage]
    private sealed record Unspecified : IRequest<Unit>;
    [ExcludeFromCodeCoverage]
    private sealed record Conflicting : ICommand<Unit>, IIndependentlyCommittedRequest;
}
