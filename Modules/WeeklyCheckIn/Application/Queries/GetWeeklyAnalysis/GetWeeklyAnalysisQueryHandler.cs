using System.Text.Json;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalysis;

public sealed class GetWeeklyAnalysisQueryHandler(IWeeklyAnalysisReader reports, ICurrentUserAccessService users,
    AnalysisSnapshotBuilder builder, IReadSnapshotExecutor snapshots, IUserBodyMetricGoalReader bodyGoals, ISender sender)
    : IQueryHandler<GetWeeklyAnalysisQuery, Result<AnalysisReport>> {
    private static readonly ReadSnapshotBudget Budget = new(TimeSpan.FromSeconds(15), MaximumQueries: 21);

    public Task<Result<AnalysisReport>> Handle(GetWeeklyAnalysisQuery query, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(Budget, token => ReadAsync(query, token), cancellationToken);

    private async Task<Result<AnalysisReport>> ReadAsync(GetWeeklyAnalysisQuery query, CancellationToken token) {
        Result<UserId> user = await CurrentUserAccessResolver.ResolveAsync(query.UserId, users, token);
        if (user.IsFailure) {
            return Result.Failure<AnalysisReport>(user.Error);
        }
        AnalysisReadRow? row = await reports.FindReportAsync(user.Value, query.ReportId, token);
        if (row is not { IsLinkedToTrial: false }) {
            return Result.Failure<AnalysisReport>(AnalysisSummary.Missing);
        }

        AnalysisEvidence? evidence = AnalysisPayload.Evidence(row.Facts);
        bool changed = row.InputChanged;
        var period = WeeklyAnalysisPeriod.Restore(row.LocalStart, row.TimeZoneId, row.StartUtc, row.EndUtc);
        if (row.CanCheckForChanges) {
            AnalysisSnapshot? current = period is null ? null : await builder.ReadAsync(user.Value, period, !row.Trial,
                row.DataVersion!.StartsWith(AnalysisPayload.QualityPrefix, StringComparison.Ordinal), token);
            string? version = current is null ? null : AnalysisPayload.Prepare(current, row.Language, row.Trial)?.DataVersion;
            changed = !string.Equals(version, row.DataVersion, StringComparison.Ordinal);
        }

        AnalysisReport report = Project(row, evidence, changed);
        if (row.HasCompletedReport && period is not null) {
            // Only the owner's detail response is enriched. Analysis input, version and storage stay nutrition-only.
            report = report with {
                BodyTrend = await BodyTrendProjection.ReadAsync(user.Value, report.Period, bodyGoals, sender, token),
            };
        }
        return Result.Success(report);
    }

    private static AnalysisReport Project(AnalysisReadRow row, AnalysisEvidence? evidence, bool changed) {
        // Only the validated presentation fields leave this boundary. Never forward provider JSON.
        using JsonDocument? document = row.Result is null ? null : JsonDocument.Parse(row.Result);
        JsonElement? root = document?.RootElement;
        AnalysisComparison[] comparisons = [.. (evidence?.Facts ?? [])
            .Where(fact => fact.Kind is "daily_goal" && fact.Reference.HasValue)
            .Select(fact => new AnalysisComparison(fact.Metric, fact.Value, fact.Reference!.Value, fact.Days.Length))];
        return new AnalysisReport(AnalysisSummary.From(row), evidence?.LoggedDays ?? 0, evidence?.ComparableDays ?? 0,
            evidence?.Level == AnalysisCoverageLevel.Limited, changed, root?.GetProperty("summary").GetString(),
            Section(root, "strengths"), Section(root, "observations"), Section(root, "recommendations"),
            root?.GetProperty("weeklyFocus").Deserialize<AnalysisAdvice>(JsonSerializerOptions.Web), comparisons) {
            Quality = root is { } result && result.TryGetProperty("quality", out JsonElement ideas) && ideas.ValueKind == JsonValueKind.Array
                ? new AnalysisQuality(Section(root, "quality"), Nutrients(evidence))
                : null,
        };
    }

    // The model never supplies amounts. Use the evidence frozen with this report.
    private static AnalysisNutrient[] Nutrients(AnalysisEvidence? evidence) =>
        [.. (evidence?.Facts ?? [])
            .Where(fact => fact is { Kind: "micronutrient", Reference: > 0 })
            .Select(fact => new AnalysisNutrient(fact.Metric, fact.Value, fact.Reference!.Value, fact.Days.Length))];

    private static AnalysisAdvice[] Section(JsonElement? root, string name) =>
        root?.GetProperty(name).Deserialize<AnalysisAdvice[]>(JsonSerializerOptions.Web) ?? [];
}
