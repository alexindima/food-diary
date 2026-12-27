using System.Text.Json;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalysis;

public sealed class GetWeeklyAnalysisQueryHandler(IWeeklyAnalysisReader reports, ICurrentUserAccessService users,
    AnalysisSnapshotBuilder builder, IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetWeeklyAnalysisQuery, Result<AnalysisReport>> {
    private static readonly ReadSnapshotBudget Budget = new(TimeSpan.FromSeconds(15), MaximumQueries: 16);

    public Task<Result<AnalysisReport>> Handle(GetWeeklyAnalysisQuery query, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(Budget, token => ReadAsync(query, token), cancellationToken);

    private async Task<Result<AnalysisReport>> ReadAsync(GetWeeklyAnalysisQuery query, CancellationToken token) {
        Result<UserId> user = await CurrentUserAccessResolver.ResolveAsync(query.UserId, users, token);
        if (user.IsFailure) {
            return Result.Failure<AnalysisReport>(user.Error);
        }
        AnalysisReadRow? row = await reports.FindReportAsync(user.Value, query.ReportId, token);
        if (row is null || row.Status == AnalysisStatus.LinkedToTrial) {
            return Result.Failure<AnalysisReport>(AnalysisSummary.Missing);
        }

        AnalysisEvidence? evidence = AnalysisPayload.Evidence(row.Facts);
        bool changed = false;
        if (row.DataVersion is not null && row.Status is AnalysisStatus.Completed or AnalysisStatus.InsufficientData) {
            var period = WeeklyAnalysisPeriod.Restore(row.LocalStart, row.TimeZoneId, row.StartUtc, row.EndUtc);
            AnalysisSnapshot? current = period is null ? null : await builder.ReadAsync(user.Value, period, !row.Trial, token);
            string? version = current is null ? null : AnalysisPayload.Prepare(current, row.Language, row.Trial)?.DataVersion;
            changed = !string.Equals(version, row.DataVersion, StringComparison.Ordinal);
        }

        return Result.Success(Project(row, evidence, changed));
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
            root?.GetProperty("weeklyFocus").Deserialize<AnalysisAdvice>(JsonSerializerOptions.Web), comparisons);
    }

    private static AnalysisAdvice[] Section(JsonElement? root, string name) =>
        root?.GetProperty(name).Deserialize<AnalysisAdvice[]>(JsonSerializerOptions.Web) ?? [];
}
