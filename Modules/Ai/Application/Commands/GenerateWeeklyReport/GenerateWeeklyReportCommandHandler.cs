using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Application.Services;
using FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;
using FoodDiary.Modules.Ai.Contracts.Commands.GenerateWeeklyReport;
using FoodDiary.Modules.Ai.Contracts.Commands.PrepareWeeklyReport;
using FoodDiary.Modules.Ai.Contracts.Commands.RenewWeeklyReportLease;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Abstractions.Prompts;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;
using FoodDiary.Modules.Ai.Domain.ValueObjects;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Commands.GenerateWeeklyReport;

public sealed class GenerateWeeklyReportCommandHandler(ISender sender, WeeklyPromptResolver prompts,
    IWeeklyAnalysisClient client, IUserAiProfileReadService profiles, IAiQuotaRepository quota, TimeProvider clock)
    : IRequestHandler<GenerateWeeklyReportCommand, WeeklyReportOutcome> {
    private const string Operation = WeeklyReportFormat.Operation;
    private const int Input = WeeklyReportFormat.MaxInputTokens;
    private const int Output = WeeklyReportFormat.MaxOutputTokens;
    private const int Attempts = WeeklyReportFormat.MaxAttempts;
    private static readonly TimeSpan PersistenceTimeout = TimeSpan.FromSeconds(5);

    public async Task<WeeklyReportOutcome> Handle(GenerateWeeklyReportCommand request, CancellationToken cancellationToken) {
        (Guid owner, Guid reportId, int attempt) = request;
        if (owner == Guid.Empty || reportId == Guid.Empty) {
            return new WeeklyReportOutcome("unavailable");
        }
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromSeconds(90));
        CancellationToken token = deadline.Token;
        WeeklyReportJob? job = await sender.Send(new PrepareWeeklyReportCommand(owner, reportId, attempt), token);
        if (job is null || job.Owner != owner || job.ReportId != reportId || job.Attempt != attempt || job.Attempt is < 1 or > Attempts ||
            job.EndUtc > clock.GetUtcNow().UtcDateTime || job.EndUtc <= job.StartUtc || job.Version.Model.Length is 0 or > 64) {
            return new WeeklyReportOutcome("unavailable");
        }
        string? content = WeeklyDiaryContent.Build(job.Diary, job.Trial);
        string? prompt = await prompts.ResolveAsync(job.Version, token);
        if (content is null || string.IsNullOrWhiteSpace(prompt)) {
            return new WeeklyReportOutcome(content is null ? "invalid_input" : "version_unavailable");
        }

        Result<UserAiProfileModel> profile = await profiles.GetAiProfileAsync((UserId)owner, token);
        if (profile.IsFailure || profile.Value.UserId.Value != owner || !profile.Value.HasAcceptedAiConsent ||
            (job.Trial && (profile.Value.PremiumTrialStartedAtUtc != job.StartUtc || profile.Value.PremiumTrialEndsAtUtc != job.EndUtc))) {
            return new WeeklyReportOutcome("unavailable");
        }

        using var context = new AiOperationContext(reportId, attempt) { Trial = job.Trial };
        AiQuotaReservationRequest reservation = Reservation(job, profile.Value, clock.GetUtcNow().UtcDateTime);
        AiQuotaReservationStatus status = await quota.ReserveAsync(reservation, token);
        ApplicationAiTelemetry.RecordQuotaReservation(Operation, status);
        if (status != AiQuotaReservationStatus.Acquired) {
            ApplicationAiTelemetry.RecordQuotaRejection(Operation);
            return new WeeklyReportOutcome(status == AiQuotaReservationStatus.QuotaExceeded ? "quota" : "duplicate");
        }
        return await DispatchAsync(job, reservation.RequestId, prompt, content, token);
    }

    private async Task<WeeklyReportOutcome> DispatchAsync(WeeklyReportJob job, string id,
        string prompt, string content, CancellationToken token) {
        bool release = true;
        try {
            if (!await RenewAsync(job, beginTransfer: false, token)) {
                return new WeeklyReportOutcome("unavailable");
            }
            WeeklyProviderResponse count = await client.CountWeeklyAsync(prompt, content, job.Version.Schema, token);
            WeeklyDiary provided = job.Diary;
            // Optional nutrient facts and ranking hints must never displace meals or turn a previously valid
            // diary into an oversized one. Recheck the lease before a second token count.
            if (count is { Failure: null, InputTokens: > Input } &&
                WeeklyDiaryContent.Build(WeeklyDiaryContent.WithoutMicronutrients(job.Diary), job.Trial, includePatterns: false) is { } compact &&
                !string.Equals(compact, content, StringComparison.Ordinal)) {
                if (!await RenewAsync(job, beginTransfer: false, token)) {
                    return new WeeklyReportOutcome("unavailable");
                }
                provided = WeeklyDiaryContent.WithoutMicronutrients(job.Diary);
                content = compact;
                count = await client.CountWeeklyAsync(prompt, content, job.Version.Schema, token);
            }
            if (count.Failure is not null || count.InputTokens is null or <= 0 or > Input) {
                return new WeeklyReportOutcome(count.Failure ?? "input_limit", RetryAfter: count.RetryAfter);
            }
            if (!await RenewAsync(job, beginTransfer: true, token)) {
                return new WeeklyReportOutcome("unavailable");
            }

            // An interrupted generation may still have been billed. Leave uncertain attempts pending.
            release = false;
            WeeklyProviderResponse response = await client.SendWeeklyAsync(prompt, content, job.Version.Schema, token);
            if (response.Usage is null && response.Failure is not null) {
                release = response.Failure is "provider_balance" or "circuit_open" or "rate_limited" or "rejected" or "configuration";
                return new WeeklyReportOutcome(response.Failure, ReservationId: id, RetryAfter: response.RetryAfter);
            }
            if (response.Usage is { InputTokens: > Input } or { OutputTokens: > Output }) {
                return new WeeklyReportOutcome("usage_mismatch", ReservationId: id);
            }
            await SettleAsync(id, job.Version.Model, response.Usage);
            string? verified = response.Failure is null ? WeeklyReportValidation.Render(response.Output, provided, job.Version.Schema) : null;
            if (verified is null) {
                return new WeeklyReportOutcome("invalid_response", ReservationId: id);
            }
            return await RenewAsync(job, beginTransfer: false, token)
                ? new WeeklyReportOutcome(Failure: null, verified, id)
                : new WeeklyReportOutcome("unavailable", ReservationId: id);
        } finally {
            if (release) {
                using var persistence = new CancellationTokenSource(PersistenceTimeout);
                await quota.ReleaseAsync(id, persistence.Token);
            }
        }
    }

    private Task<bool> RenewAsync(WeeklyReportJob job, bool beginTransfer, CancellationToken cancellationToken) =>
        sender.Send(new RenewWeeklyReportLeaseCommand(job.Owner, job.ReportId, job.Attempt, job.StartUtc, job.EndUtc,
            job.Trial, job.DataVersion, job.Version, beginTransfer), cancellationToken);

    private async Task SettleAsync(string id, string model, AiTokenUsage? reported) {
        var usage = new AiQuotaUsage(Operation, model, reported ?? AiTokenUsage.FromCounts(Input, Output, Input + Output),
            isEstimated: reported is null);
        using var persistence = new CancellationTokenSource(PersistenceTimeout);
        try {
            await quota.ReconcileAsync(id, usage, persistence.Token);
        } catch (Exception error) when (error is TimeoutException or IOException) {
            // Replaying the same ledger operation is safe even after a lost COMMIT response.
            await quota.ReconcileAsync(id, usage, persistence.Token);
        }
        ApplicationAiTelemetry.RecordQuotaReconciliation(Operation, reported is null ? "estimated" : "actual");
    }

    private static AiQuotaReservationRequest Reservation(WeeklyReportJob job, UserAiProfileModel profile, DateTime now) {
        string id = WeeklyReportIdentity.RequestId(job.Owner, job.ReportId, job.Attempt);
        // A paid entitlement at close is independent of any later subscription or active trial.
        var month = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        return new AiQuotaReservationRequest(id, profile.UserId, job.Trial ? AiQuotaReservationRequest.TrialReportKeyUtc : month,
            Operation, Input, Output, job.Trial ? Input * Attempts : profile.InputTokenLimit,
            job.Trial ? Output * Attempts : profile.OutputTokenLimit, now.AddMinutes(15), job.Trial ? job.StartUtc : null, now);
    }
}
