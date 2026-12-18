using System.Collections.Immutable;
using Microsoft.CodeAnalysis;

namespace FoodDiary.Analyzers.Tests;

public sealed partial class ReadReliabilityAnalyzerTests {
    [Theory]
    [InlineData("_ = new ReserveBillingAccountCommand();", true)]
    [InlineData("runner.ExecuteAsync(() => new ReserveBillingAccountCommand());", true)]
    [InlineData("runner.ExecuteSerializedAsync(() => new ReserveBillingAccountCommand());", false)]
    public async Task RenewalReservationRequiresSerializedOwnerAsync(string body, bool reported) {
        ImmutableArray<Diagnostic> results = await AnalyzeReservationAsync(body);
        Assert.Equal(reported ? 1 : 0, results.Length);
        Assert.All(results, result => Assert.Equal(BillingSettlementAnalyzer.ReservationRuleId, result.Id));
    }

    [Fact]
    public async Task ReservationRejectsOtherOwnersButSkipsDisabledAndGeneratedCodeAsync() {
        const string body = "runner.ExecuteSerializedAsync(() => new ReserveBillingAccountCommand());";
        Assert.Equal(BillingSettlementAnalyzer.ReservationRuleId,
            Assert.Single(await AnalyzeReservationAsync(body, owner: "OtherCommandHandler")).Id);
        const string invalid = "_ = new ReserveBillingAccountCommand();";
        Assert.Empty(await AnalyzeReservationAsync(invalid, enabled: false));
        Assert.Empty(await AnalyzeReservationAsync(invalid, path: "Renewal.g.cs"));
    }

    private static Task<ImmutableArray<Diagnostic>> AnalyzeReservationAsync(
        string body, string owner = "RenewDueSubscriptionsCommandHandler", bool enabled = true, string path = "Renewal.cs") =>
        AnalyzeAsync(new BillingSettlementAnalyzer(), $$"""
            using System;
            using FoodDiary.Modules.Billing.Application.Abstractions.Common;
            using FoodDiary.Modules.Users.Contracts.Commands.ReserveBillingAccount;
            namespace FoodDiary.Modules.Users.Contracts.Commands.ReserveBillingAccount {
                public record ReserveBillingAccountCommand();
            }
            namespace FoodDiary.Modules.Billing.Application.Abstractions.Common {
                public interface IBillingTransactionRunner {
                    void ExecuteAsync(Action work);
                    void ExecuteSerializedAsync(Action work);
                }
            }
            namespace FoodDiary.Modules.Billing.Application.Commands.RenewDueSubscriptions {
                public class {{owner}}(IBillingTransactionRunner runner) {
                    void Run() { {{body}} }
                }
            }
            """, enabled, path);

    [Theory]
    [InlineData("db.QueryAsync(r => db.ExecuteAsync())", MailRelayReaderAnalyzer.ConnectionRuleId)]
    [InlineData("db.QueryPageAsync(r => FetchRelated())", MailRelayReaderAnalyzer.ConnectionRuleId)]
    [InlineData("db.QueryAsync(FetchFromPool)", MailRelayReaderAnalyzer.ConnectionRuleId)]
    [InlineData("db.QueryInTransactionAsync(r => source.OpenConnectionAsync())", MailRelayReaderAnalyzer.ConnectionRuleId)]
    [InlineData("db.QueryAsync(r => r.NextResultAsync())", MailRelayReaderAnalyzer.SnapshotRuleId)]
    [InlineData("db.QueryAsync(Advance)", MailRelayReaderAnalyzer.SnapshotRuleId)]
    [InlineData("db.QueryPageAsync(Advance)", null)]
    [InlineData("db.QueryAsync(r => r.Read()) + FetchRelated()", null)]
    [InlineData("db.QueryAsync(r => Other.NextResultAsync())", null)]
    public async Task RelayReadersUseOneConnectionAndConsistentResultsAsync(string expression, string? expected) {
        ImmutableArray<Diagnostic> results = await AnalyzeRelayReaderAsync(expression);
        if (expected is null) {
            Assert.Empty(results);
        } else {
            Diagnostic result = Assert.Single(results);
            Assert.Equal(expected, result.Id);
            Assert.Equal(DiagnosticSeverity.Error, result.Severity);
        }
    }

    [Fact]
    public async Task RelayReadersSkipDisabledAndGeneratedFilesAsync() {
        const string invalid = "db.QueryAsync(r => FetchRelated() + r.NextResultAsync())";
        Assert.Empty(await AnalyzeRelayReaderAsync(invalid, enabled: false));
        Assert.Empty(await AnalyzeRelayReaderAsync(invalid, path: "Reader.g.cs"));
    }

    private static Task<ImmutableArray<Diagnostic>> AnalyzeRelayReaderAsync(
        string expression, bool enabled = true, string path = "Reader.cs") =>
        AnalyzeAsync(new MailRelayReaderAnalyzer(), $$"""
            using System;
            using Npgsql;
            namespace Npgsql {
                public class NpgsqlDataReader { public int NextResultAsync() => 1; public int Read() => 1; }
                public class NpgsqlDataSource { public int OpenConnectionAsync() => 1; }
            }
            namespace FoodDiary.MailRelay.Infrastructure.Services {
                class MailRelayPostgresExecutor {
                    public int QueryAsync(Func<NpgsqlDataReader,int> readAsync) => 0;
                    public int QueryPageAsync(Func<NpgsqlDataReader,int> readAsync) => 0;
                    public int QueryInTransactionAsync(Func<NpgsqlDataReader,int> readAsync) => 0;
                    public int ExecuteAsync() => 1;
                }
                static class Other { public static int NextResultAsync() => 0; }
                partial class Store {
                    readonly MailRelayPostgresExecutor db = new();
                    readonly NpgsqlDataSource source = new();
                    int Read() => {{expression}};
                }
                partial class Store {
                    int FetchRelated() => db.QueryAsync(r => r.Read());
                    int FetchFromPool(NpgsqlDataReader r) => source.OpenConnectionAsync();
                    int Advance(NpgsqlDataReader r) => r.NextResultAsync();
                }
            }
            """, enabled, path);
}
