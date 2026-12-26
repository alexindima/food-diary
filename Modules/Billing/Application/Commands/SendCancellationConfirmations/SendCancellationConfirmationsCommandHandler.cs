using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Billing.Contracts.Commands.SendCancellationConfirmations;
using FoodDiary.Modules.Billing.Contracts.Models;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;
using FoodDiary.Modules.EmailTemplates.Contracts.Queries.ResolveEmailTemplate;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfileIncludingDeleted;
using Microsoft.Extensions.Logging;

namespace FoodDiary.Modules.Billing.Application.Commands.SendCancellationConfirmations;

public sealed class SendCancellationConfirmationsCommandHandler(
    IBillingCancellationRepository cancellations,
    IBillingTransactionRunner transactions,
    ISender sender,
    EmailOptions emailOptions,
    IEmailOutbox outbox,
    TimeProvider timeProvider,
    ILogger<SendCancellationConfirmationsCommandHandler> logger)
    : IRequestHandler<SendCancellationConfirmationsCommand, BillingCancellationEmailRunResult> {
    public async Task<BillingCancellationEmailRunResult> Handle(SendCancellationConfirmationsCommand request, CancellationToken cancellationToken) {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(request.BatchSize, nameof(request));
        IReadOnlyList<BillingCancellationEmailCandidateModel> pending = await cancellations.GetPendingConfirmationsAsync(request.BatchSize, cancellationToken);
        int queued = 0;
        int skipped = 0;
        int failed = 0;
        foreach (BillingCancellationEmailCandidateModel candidate in pending) {
            cancellationToken.ThrowIfCancellationRequested();
            try {
                bool sent = await QueueConfirmationAsync(candidate, cancellationToken);
                if (sent) {
                    queued++;
                } else {
                    skipped++;
                }
            } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
                throw;
            } catch (Exception exception) {
                failed++;
                logger.LogWarning(exception, "Could not queue cancellation confirmation {CancellationId}.", candidate.Id);
                await cancellations.DeferEmailAsync(candidate, timeProvider.GetUtcNow().UtcDateTime, cancellationToken);
            }
        }
        return new BillingCancellationEmailRunResult(queued, skipped, failed);
    }

    private async Task<bool> QueueConfirmationAsync(BillingCancellationEmailCandidateModel candidate, CancellationToken cancellationToken) {
        bool queued = false;
        await transactions.ExecuteSerializedAsync(BillingOperationLockKeys.ForUser(candidate.UserId.Value), async token => {
            queued = false;
            BillingCancellation? cancellation = await cancellations.GetOwnedAsync(candidate.Id, candidate.UserId, token);
            if (cancellation is null || cancellation.ConfirmationEmailHandledAtUtc is not null ||
                cancellation.ConfirmationEmailAttemptCount != candidate.AttemptCount) {
                return;
            }
            UserBillingProfileModel? user = await sender.Send(new GetUserBillingProfileIncludingDeletedQuery(candidate.UserId), token);
            DateTime now = timeProvider.GetUtcNow().UtcDateTime;
            if (cancellation.Outcome is "scheduled" or "canceled" &&
                user is { IsActive: true, IsDeleted: false, IsEmailConfirmed: true } && !string.IsNullOrWhiteSpace(user.Email)) {
                DateTime? accessUntil = cancellation.EffectiveAtUtc > now ? cancellation.EffectiveAtUtc : null;
                await EnqueueEmailAsync(user.Email, user.Language, user.TimeZoneId, accessUntil, cancellation.Id, token);
                queued = true;
            }
            cancellation.MarkConfirmationEmailHandled(now);
            await cancellations.UpdateAsync(cancellation, token);
        }, cancellationToken);
        return queued;
    }

    private async Task EnqueueEmailAsync(string recipient, string? language, string? timeZoneId, DateTime? accessUntilUtc,
        Guid cancellationId, CancellationToken cancellationToken) {
        const string templateKey = "subscription_cancellation";
        string locale = string.Equals(language, "ru", StringComparison.OrdinalIgnoreCase) ? "ru" : "en";
        EmailTemplateContent? template = await sender.Send(new ResolveEmailTemplateQuery(templateKey, locale), cancellationToken);
        EmailTemplateContent content = SubscriptionCancellationEmailContent.Render(emailOptions, locale, timeZoneId, accessUntilUtc, template);
        await outbox.EnqueueAsync(new EmailMessage(emailOptions.FromAddress, emailOptions.FromName, [recipient],
            content.Subject, content.HtmlBody, content.TextBody, Purpose: templateKey,
            ReplyTo: SubscriptionCancellationEmailContent.FeedbackAddress, AutoSubmitted: true,
            CorrelationId: $"billing-cancellation:{cancellationId:N}"), cancellationToken);
        ApplicationEmailTelemetry.RecordEmailDispatch(templateKey, locale, "queued");
    }
}
