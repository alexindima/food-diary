using System.Collections.Immutable;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Diagnostics;

namespace FoodDiary.Analyzers.Tests;

[ExcludeFromCodeCoverage]
public sealed partial class ReadReliabilityAnalyzerTests {
    private static readonly MetadataReference[] References = [.. ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!)
        .Split(Path.PathSeparator).Select(path => MetadataReference.CreateFromFile(path))];

    [Theory]
    [InlineData("rows.Skip(1)")]
    [InlineData("Queryable.Skip(rows.OrderBy(r => r.Date), 1)")]
    [InlineData("rows.OrderBy(r => r.Date).ThenBy(r => r.Date).Skip(1)")]
    [InlineData("rows.OrderBy(r => r.Id).OrderByDescending(r => r.Date).Skip(1)")]
    [InlineData("rows.OrderBy(r => other.Id).Skip(1)")]
    [InlineData("partialOrder.Skip(1)")]
    [InlineData("changedOrder.Skip(1)")]
    [InlineData("Unstable(rows).Skip(1)")]
    [InlineData("rows.Select(r => new { Id = r.Date, Row = r }).OrderBy(r => r.Id).Skip(1)")]
    [InlineData("rows.Select(r => new { Parent = new { Id = r.Date }, Row = r }).OrderBy(r => r.Parent.Id).Skip(1)")]
    public async Task MissingRowIdentityIsReportedAsync(string expression) {
        Diagnostic result = Assert.Single(await AnalyzePageAsync(expression));
        Assert.Equal(StablePagingAnalyzer.DiagnosticId, result.Id);
        Assert.Equal("Skip", (await result.Location.SourceTree!.GetTextAsync()).ToString(result.Location.SourceSpan));
    }

    [Theory]
    [InlineData("rows.OrderByDescending(r => r.Date).ThenBy(r => r.Id).Skip(1)")]
    [InlineData("Queryable.Skip(rows.OrderBy(r => r.Id), 1)")]
    [InlineData("rows.Select(r => r.Date).Distinct().OrderBy(date => date).Skip(1)")]
    [InlineData("partialOrder.ThenByDescending(r => r.Id).Skip(1)")]
    [InlineData("Stable(rows).Skip(1)")]
    [InlineData("rows.Select(r => new { r.Id, Row = r }).OrderBy(r => r.Id).Skip(1)")]
    [InlineData("rows.AsEnumerable().Skip(1)")]
    public async Task DeterministicOrdersAndEnumerableStayCleanAsync(string expression) {
        Assert.Empty(await AnalyzePageAsync(expression));
    }

    [Theory]
    [InlineData("WritePort")]
    [InlineData("IWriteCapability")]
    [InlineData("Func<WritePort[]>")]
    public async Task QueryConstructorCannotAcquireWriteAccessAsync(string dependency) {
        Diagnostic result = Assert.Single(await AnalyzePortAsync(dependency));
        Assert.Equal(QueryWriteCapabilityAnalyzer.DiagnosticId, result.Id);
        Assert.Equal(DiagnosticSeverity.Error, result.Severity);
    }

    [Fact]
    public async Task ReadOnlyQueriesCommandsAndUnconfiguredSourcesStayCleanAsync() {
        Assert.Empty(await AnalyzePortAsync("ReadPort"));
        Assert.Empty(await AnalyzePortAsync("WritePort", enabled: false));
        Assert.Empty(await AnalyzePortAsync("WritePort", path: "Query.g.cs"));
        Assert.Empty(await AnalyzePageAsync("rows.Skip(1)", enabled: false));
        Assert.Empty(await AnalyzePageAsync("rows.Skip(1)", path: "Read.g.cs"));
    }

    [Theory]
    [InlineData("SavePlanCommand", "IReadOnlyList<Day>", "", true)]
    [InlineData("ReplaceItemsCommand", "Day[]", "public int ExpectedRevision { get; init; }", true)]
    [InlineData("UpdateOrderCommand", "List<Day>", "private string ExpectedRevision => null;", true)]
    [InlineData("EditMenuCommand", "ICollection<Day>", "public string ExpectedRevision { get; init; }", false)]
    [InlineData("SavePlanCommand", "IEnumerable<Day>", "public string ExpectedRevision { get; init; }", false)]
    [InlineData("CreatePlanCommand", "Day[]", "", false)]
    [InlineData("UpdateFlagsCommand", "IReadOnlyList<string>", "", false)]
    public async Task ReplacementCommandsCarryEditorRevisionAsync(string command, string collection, string member, bool reported) {
        string source = $$"""
            using System.Collections.Generic;
            public record Day(int Id);
            public record {{command}}({{collection}} Items) { {{member}} }
            """;
        ImmutableArray<Diagnostic> diagnostics = await AnalyzeAsync(new CollectionRevisionAnalyzer(), source, enabled: true, "Plan.cs");
        Assert.Equal(reported ? 1 : 0, diagnostics.Length);
        Assert.All(diagnostics, item => Assert.Equal(CollectionRevisionAnalyzer.DiagnosticId, item.Id));
    }

    [Theory]
    [InlineData("messages.GroupBy(m => m.User)", true)]
    [InlineData("messages.AsQueryable().OrderBy(m => m.User).GroupBy(m => m.User)", true)]
    [InlineData("messages.Where(m => m.Ready).GroupBy(m => m.User)", false)]
    [InlineData("messages.Take(10).GroupBy(m => m.User)", false)]
    [InlineData("messages.AsEnumerable().GroupBy(m => m.User)", false)]
    [InlineData("other.GroupBy(m => m)", false)]
    public async Task OutboxGroupingNeedsCandidatesAsync(string expression, bool reported) {
        string source = $$"""
            using System.Linq;
            namespace FoodDiary.Outbox.Abstractions { public interface IOutboxMessage {} }
            public record Message(int User, bool Ready) : FoodDiary.Outbox.Abstractions.IOutboxMessage;
            public class TestOutboxProcessor {
                public object Next(IQueryable<Message> messages, IQueryable<int> other) => {{expression}};
            }
            """;
        ImmutableArray<Diagnostic> diagnostics = await AnalyzeAsync(new OutboxHistoryAnalyzer(), source, enabled: true, "Dispatch.cs");
        Assert.Equal(reported ? 1 : 0, diagnostics.Length);
        Assert.All(diagnostics, item => Assert.Equal(OutboxHistoryAnalyzer.DiagnosticId, item.Id));
    }

    [Theory]
    [InlineData("Another", "sub.UpdateCheckoutContext();", "FD0034")]
    [InlineData("Another", "Action replace = sub.UpdateCheckoutContext;", "FD0034")]
    [InlineData("CreateCheckoutSessionCommandHandler", "sub.UpdateCheckoutContext();", null)]
    [InlineData("Another", "other.UpdateCheckoutContext();", null)]
    [InlineData("Another", "tx.ExecuteAsync(() => stripe.RefreshAsync());", "FD0035")]
    [InlineData("Another", "tx.ExecuteAsync(stripe.RefreshAsync);", "FD0035")]
    [InlineData("Another", "tx.ExecuteAsync(() => gateway.CreateCheckoutSessionAsync());", "FD0035")]
    [InlineData("Another", "tx.ExecuteAsync(() => recurring.GetRecurringPaymentAsync());", "FD0035")]
    [InlineData("Another", "stripe.RefreshAsync(); tx.ExecuteAsync(() => other.RefreshAsync());", null)]
    [InlineData("Another", "other.ExecuteAsync(() => stripe.RefreshAsync());", null)]
    public async Task BillingSettlement_ResolvesOwnerAndTransactionPortsAsync(string handler, string body, string? expected) {
        string source = $$"""
            using System;
            using FoodDiary.Modules.Billing.Domain.Entities;
            using FoodDiary.Modules.Billing.Application.Abstractions.Common;
            namespace FoodDiary.Modules.Billing.Domain.Entities {
                public class BillingSubscription { public void UpdateCheckoutContext() {} }
            }
            namespace FoodDiary.Modules.Billing.Application.Abstractions.Common {
                public interface IBillingTransactionRunner { void ExecuteAsync(Action callback); }
                public interface IStripeSubscriptionReader { void RefreshAsync(); }
                public interface IBillingProviderGateway { void CreateCheckoutSessionAsync(); }
                public interface IBillingRecurringProviderGateway { void GetRecurringPaymentAsync(); }
            }
            namespace FoodDiary.Modules.Billing.Application.Commands.CreateCheckoutSession {
                public interface IOther { void RefreshAsync(); void UpdateCheckoutContext(); void ExecuteAsync(Action callback); }
                public class {{handler}} {
                    public void Run(IBillingTransactionRunner tx, BillingSubscription sub, IStripeSubscriptionReader stripe,
                        IBillingProviderGateway gateway, IBillingRecurringProviderGateway recurring, IOther other) { {{body}} }
                }
            }
            """;
        ImmutableArray<Diagnostic> diagnostics = await AnalyzeAsync(new BillingSettlementAnalyzer(), source, enabled: true, "Billing.cs");
        if (expected is null) {
            Assert.Empty(diagnostics);
        } else {
            Assert.Equal(expected, Assert.Single(diagnostics).Id);
        }
    }

    [Theory]
    [InlineData("Another", "sub.BeginRenewalAttempt();", true)]
    [InlineData("Another", "Action send = recurring.CreateRecurringPaymentAsync;", true)]
    [InlineData("Another", "recurring.CreateRecurringPaymentAsync();", true)]
    [InlineData("Another", "recurring.GetRecurringPaymentAsync();", false)]
    [InlineData("Another", "other.BeginRenewalAttempt();", false)]
    [InlineData("RenewDueSubscriptionsCommandHandler", "sub.BeginRenewalAttempt(); recurring.CreateRecurringPaymentAsync();", false)]
    public async Task Renewal_ConfinesReservationsAndDispatchToOwnerAsync(string handler, string body, bool reject) {
        string source = $$"""
            using System;
            using FoodDiary.Modules.Billing.Domain.Entities;
            using FoodDiary.Modules.Billing.Application.Abstractions.Common;
            namespace FoodDiary.Modules.Billing.Domain.Entities {
                public class BillingSubscription { public void BeginRenewalAttempt() {} }
            }
            namespace FoodDiary.Modules.Billing.Application.Abstractions.Common {
                public interface IBillingRecurringProviderGateway { void CreateRecurringPaymentAsync(); void GetRecurringPaymentAsync(); }
            }
            namespace FoodDiary.Modules.Billing.Application.Commands.RenewDueSubscriptions {
                public interface IOther { void BeginRenewalAttempt(); }
                public class {{handler}} {
                    public void Run(BillingSubscription sub, IBillingRecurringProviderGateway recurring, IOther other) { {{body}} }
                }
            }
            """;
        ImmutableArray<Diagnostic> diagnostics = await AnalyzeAsync(new BillingSettlementAnalyzer(), source, enabled: true, "Renewal.cs");
        if (reject) {
            Assert.Equal("FD0036", Assert.Single(diagnostics).Id);
        } else {
            Assert.Empty(diagnostics);
        }
    }

    [Theory]
    [InlineData("recipes.GetPagedAsync();", "", true)]
    [InlineData("other.ExecuteAsync(recipes.GetExplorePagedAsync);", "", true)]
    [InlineData("plans.GetPageSummaryReadModelsAsync();", "", true)]
    [InlineData("snapshot.ExecuteAsync(() => plans.GetPageSummaryReadModelsAsync());", "", false)]
    [InlineData("snapshot.ExecuteAsync(Read);", "recipes.GetPagedAsync();", false)]
    [InlineData("snapshot.ExecuteAsync(() => Read());", "recipes.GetExplorePagedAsync();", false)]
    [InlineData("snapshot.ExecuteAsync(Read); Read();", "recipes.GetPagedAsync();", true)]
    [InlineData("other.GetPagedAsync();", "", false)]
    public async Task CompositePages_RequireSnapshotAcrossAllHelperCallSitesAsync(string body, string helper, bool reject) {
        string source = $$"""
            using System;
            using FoodDiary.Modules.Recipes.Contracts.Common;
            using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
            using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
            namespace FoodDiary.Modules.Recipes.Contracts.Common {
                public interface IRecipeOverviewReadService { void GetPagedAsync(); void GetExplorePagedAsync(); }
            }
            namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common {
                public interface IMealPlanReadModelRepository { void GetPageSummaryReadModelsAsync(); }
            }
            namespace FoodDiary.Application.Contracts.Common.Abstractions.Persistence {
                public interface IReadSnapshotExecutor { void ExecuteAsync(Action read); }
            }
            public interface IOther { void GetPagedAsync(); void ExecuteAsync(Action read); }
            public class Query(IRecipeOverviewReadService recipes, IMealPlanReadModelRepository plans, IReadSnapshotExecutor snapshot, IOther other) {
                public void Run() { {{body}} }
                private void Read() { {{helper}} }
            }
            """;
        ImmutableArray<Diagnostic> diagnostics = await AnalyzeAsync(new CompositePageSnapshotAnalyzer(), source, enabled: true, "Query.cs");
        if (reject) {
            Assert.Equal("FD0037", Assert.Single(diagnostics).Id);
        } else {
            Assert.Empty(diagnostics);
        }
    }

    private static Task<ImmutableArray<Diagnostic>> AnalyzePageAsync(string expression, bool enabled = true, string path = "Read.cs") =>
        AnalyzeAsync(new StablePagingAnalyzer(), $$"""
            using System.Linq;
            public record Row(int Id, int Date);
            public class Page {
                IQueryable<Row> Stable(IQueryable<Row> source) => source.OrderBy(r => r.Id);
                IQueryable<Row> Unstable(IQueryable<Row> source) => source.OrderBy(r => r.Date);
                public object Read(IQueryable<Row> rows, Row other, bool reverse) {
                    var partialOrder = reverse ? rows.OrderBy(r => r.Id) : rows.OrderByDescending(r => r.Date);
                    var changedOrder = rows.OrderBy(r => r.Id);
                    if (reverse) { changedOrder = rows.OrderByDescending(r => r.Date); }
                    return {{expression}};
                }
            }
            """, enabled, path);

    private static Task<ImmutableArray<Diagnostic>> AnalyzePortAsync(string dependency, bool enabled = true, string path = "Query.cs") =>
        AnalyzeAsync(new QueryWriteCapabilityAnalyzer(), $$"""
            using System;
            using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
            using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
            namespace FoodDiary.Application.Contracts.Common.Abstractions.Persistence { public interface IWriteCapability {} }
            namespace FoodDiary.Application.Contracts.Common.Abstractions.Messaging { public interface IQueryHandler<T, R> {} }
            public interface ReadPort {}
            public interface WritePort : ReadPort, IWriteCapability {}
            public sealed class Query({{dependency}} port) : IQueryHandler<int, int> {}
            public sealed class Command(WritePort port) {}
            """, enabled, path);

    private static async Task<ImmutableArray<Diagnostic>> AnalyzeAsync(DiagnosticAnalyzer analyzer, string source, bool enabled, string path) {
        var options = new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary);
        if (enabled) {
            options = options.WithSpecificDiagnosticOptions(analyzer.SupportedDiagnostics.ToDictionary(
                descriptor => descriptor.Id, _ => ReportDiagnostic.Error, StringComparer.Ordinal));
        }
        var compilation = CSharpCompilation.Create("FoodDiary.Modules.Sample.Application",
            [CSharpSyntaxTree.ParseText(source, path: path)], References, options);
        Assert.Empty(compilation.GetDiagnostics().Where(diagnostic => diagnostic.Severity == DiagnosticSeverity.Error));
        return await compilation.WithAnalyzers([analyzer]).GetAnalyzerDiagnosticsAsync();
    }
}
