using MsOptions = Microsoft.Extensions.Options.Options;
using FoodDiary.Modules.Notifications.Domain.ValueObjects.Ids;
using FoodDiary.Email.Infrastructure.Persistence;
using FoodDiary.Outbox.Infrastructure.Options;
using FoodDiary.Outbox.Infrastructure.Persistence;
using FoodDiary.Outbox.Management.Contracts.Common.Abstractions.Outbox;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Email.PersistenceModel;
using FoodDiary.Modules.Images.PersistenceModel.Images;
using FoodDiary.Modules.Notifications.PersistenceModel;
using FoodDiary.Modules.Gamification.PersistenceModel.Achievements;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Logging.Abstractions;
using System.Reflection;

namespace FoodDiary.Infrastructure.Tests.Persistence;

[ExcludeFromCodeCoverage]
public sealed class EmailOutboxTests {
    [Fact]
    public async Task Processing_WhenClaimDisappearsDuringRevisionRelease_ReturnsLostClaim() {
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N"), new InMemoryDatabaseRoot()).Options;
        await using var context = new FoodDiaryDbContext(options);
        var message = AchievementEvaluationOutboxMessage.Create(UserId.New(), Now);
        context.Add(message);
        await context.SaveChangesAsync();
        bool releaseAttempted = false;

        int processed = await OutboxProcessingEngine.ProcessDueAsync(context, context.AchievementEvaluationOutbox,
            "AchievementEvaluationOutbox", "revision_race", 1, new OutboxProcessingOptions(), TimeProvider.System,
            async (_, token) => {
                await using var writer = new FoodDiaryDbContext(options);
                AchievementEvaluationOutboxMessage current = await writer.AchievementEvaluationOutbox.SingleAsync(token);
                current.RequestEvaluation(Now.AddMinutes(1));
                await writer.SaveChangesAsync(token);
            }, current => current.Id, NullLogger.Instance, tryReleaseUpdatedRevisionAsync: async (_, token) => {
                releaseAttempted = true;
                context.ChangeTracker.Clear();
                AchievementEvaluationOutboxMessage current = await context.AchievementEvaluationOutbox.SingleAsync(token);
                current.ReleaseForUpdatedRevision();
                await using var writer = new FoodDiaryDbContext(options);
                writer.Remove(await writer.AchievementEvaluationOutbox.SingleAsync(token));
                await writer.SaveChangesAsync(token);
                return OutboxCompletionResult.Requeued;
            });

        Assert.True(releaseAttempted);
        Assert.Equal(0, processed);
        Assert.Empty(context.ChangeTracker.Entries());
        Assert.False(await context.AchievementEvaluationOutbox.AnyAsync());
    }
    private static readonly DateTime Now = new(2026, 7, 8, 10, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void MarkReplayed_ClearsFailureAndLeaseWithoutRestoringPurgedContent() {
        var message = EmailOutboxMessage.Create(CreateEmailMessage(), Now);
        message.MarkDeadLettered("delivery failed", Now);
        message.MarkClaimed(Now.AddMinutes(1), "worker");

        message.MarkReplayed(Now.AddMinutes(2));

        Assert.Multiple(
            () => Assert.Equal(Now.AddMinutes(2), message.NextAttemptOnUtc),
            () => Assert.Null(message.DeadLetteredOnUtc),
            () => Assert.Null(message.LockedUntilUtc),
            () => Assert.Null(message.LockedBy),
            () => Assert.Null(message.LastError),
            () => Assert.Equal(1, message.AttemptCount),
            () => Assert.Empty(message.Subject),
            () => Assert.Empty(message.HtmlBody),
            () => Assert.Equal("[]", message.ToAddressesJson));
    }

    [Fact]
    public async Task EnqueueAsync_PersistsDueMessage() {
        await using FoodDiaryDbContext context = CreateContext();
        var outbox = new EmailOutbox(context, new FixedDateTimeProvider(Now));

        await outbox.EnqueueAsync(CreateEmailMessage(), CancellationToken.None);
        await context.SaveChangesAsync();

        EmailOutboxMessage message = Assert.Single(context.EmailOutbox);
        Assert.Equal("sender@example.com", message.FromAddress);
        Assert.Equal(Now, message.CreatedOnUtc);
        Assert.Equal(Now, message.NextAttemptOnUtc);
    }

    [Fact]
    public async Task ProcessDueAsync_WhenBatchSizeIsNotPositive_ReturnsZero() {
        await using FoodDiaryDbContext context = CreateContext();
        var processor = new EmailOutboxProcessor(
            context,
            new RecordingEmailTransport(),
            MsOptions.Create(new OutboxProcessingOptions()),
            new FixedDateTimeProvider(Now),
            NullLogger<EmailOutboxProcessor>.Instance);

        int processed = await processor.ProcessDueAsync(batchSize: 0, CancellationToken.None);

        Assert.Equal(0, processed);
    }

    [Fact]
    public async Task ProcessDueAsync_WithoutInvitationPolicyPreservesBoundMailForRetry() {
        await using FoodDiaryDbContext context = CreateContext();
        EmailMessage invitation = CreateEmailMessage() with {
            Purpose = IInvitationEmailEligibility.Purpose,
            CorrelationId = Guid.NewGuid().ToString("N"),
        };
        context.EmailOutbox.Add(EmailOutboxMessage.Create(invitation, Now.AddMinutes(-1)));
        await context.SaveChangesAsync();
        var transport = new RecordingEmailTransport();
        EmailOutboxProcessor processor = CreateProcessor(context, transport);

        await processor.ProcessDueAsync(batchSize: 1);

        EmailOutboxMessage message = Assert.Single(context.EmailOutbox);
        Assert.Empty(transport.Messages);
        Assert.Equal(1, message.AttemptCount);
        Assert.Null(message.ProcessedOnUtc);
        Assert.Equal(invitation.CorrelationId, message.CorrelationId);
        Assert.True(message.NextAttemptOnUtc > Now);
    }

    [Fact]
    public async Task ProcessDueAsync_RechecksSignInCodeOnRetryAndRetiresSupersededMail() {
        await using FoodDiaryDbContext context = CreateContext();
        var challengeId = Guid.NewGuid();
        EmailMessage mail = CreateEmailMessage() with {
            Purpose = IEmailLoginCodeEligibility.Purpose,
            CorrelationId = challengeId.ToString("N"),
        };
        context.EmailOutbox.Add(EmailOutboxMessage.Create(mail, Now.AddMinutes(-1)));
        await context.SaveChangesAsync();
        IEmailLoginCodeEligibility policy = Substitute.For<IEmailLoginCodeEligibility>();
        string recipient = Assert.Single(mail.ToAddresses);
        policy.CanDeliverAsync(challengeId, recipient, Now, Arg.Any<CancellationToken>()).Returns(returnThis: true);
        IEmailTransport transport = Substitute.For<IEmailTransport>();
        transport.SendAsync(Arg.Any<EmailMessage>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new InvalidOperationException("temporary failure")));

        EmailOutboxProcessor Processor(DateTime instant) => new(
            context, transport, MsOptions.Create(new OutboxProcessingOptions()), new FixedDateTimeProvider(instant),
            NullLogger<EmailOutboxProcessor>.Instance, loginCodeEligibility: policy);

        await Processor(Now).ProcessDueAsync(batchSize: 1);
        EmailOutboxMessage pending = Assert.Single(context.EmailOutbox);
        DateTime retry = pending.NextAttemptOnUtc;
        Assert.True(retry > Now);
        Assert.Equal(mail.CorrelationId, pending.CorrelationId);
        await transport.Received(1).SendAsync(Arg.Is<EmailMessage>(
            sent => sent.CorrelationId == null && sent.Purpose == mail.Purpose), Arg.Any<CancellationToken>());

        policy.CanDeliverAsync(challengeId, recipient, retry, Arg.Any<CancellationToken>()).Returns(returnThis: false);
        await Processor(retry).ProcessDueAsync(batchSize: 1);
        await policy.Received(1).CanDeliverAsync(challengeId, recipient, retry, Arg.Any<CancellationToken>());
        await transport.Received(1).SendAsync(Arg.Any<EmailMessage>(), Arg.Any<CancellationToken>());
        EmailOutboxMessage retired = Assert.Single(context.EmailOutbox);
        Assert.Multiple(
            () => Assert.NotNull(retired.ProcessedOnUtc),
            () => Assert.Null(retired.CorrelationId),
            () => Assert.Empty(retired.HtmlBody),
            () => Assert.Null(retired.TextBody));
    }

    [Fact]
    public async Task ProcessDueAsync_WithoutSignInCodePolicyPreservesOnlyBoundMailForRetry() {
        await using FoodDiaryDbContext context = CreateContext();
        EmailMessage mail = CreateEmailMessage() with {
            Purpose = IEmailLoginCodeEligibility.Purpose,
            CorrelationId = Guid.NewGuid().ToString("N"),
        };
        context.EmailOutbox.Add(EmailOutboxMessage.Create(mail, Now));
        context.EmailOutbox.Add(EmailOutboxMessage.Create(mail with { CorrelationId = null }, Now));
        context.EmailOutbox.Add(EmailOutboxMessage.Create(mail with { ToAddresses = ["a@example.test", "b@example.test"] }, Now));
        await context.SaveChangesAsync();
        var transport = new RecordingEmailTransport();

        await CreateProcessor(context, transport).ProcessDueAsync(batchSize: 3);

        Assert.Empty(transport.Messages);
        EmailOutboxMessage pending = Assert.Single(context.EmailOutbox, row => row.ProcessedOnUtc is null);
        Assert.Equal(mail.CorrelationId, pending.CorrelationId);
        Assert.True(pending.NextAttemptOnUtc > Now);
        Assert.Equal(2, context.EmailOutbox.Count(row => row.ProcessedOnUtc != null && row.HtmlBody == string.Empty));
    }

    [Fact]
    public async Task ProcessDueAsync_WhenSendSucceeds_MarksMessageProcessed() {
        await using FoodDiaryDbContext context = CreateContext();
        var queuedMessage = EmailOutboxMessage.Create(
            CreateEmailMessage(
                toAddresses: ["account-owner@example.com"],
                subject: "Reset your account",
                htmlBody: "<p>Temporary password: temporary-secret; token: reset-token</p>",
                textBody: "Temporary password: temporary-secret; token: reset-token"),
            Now.AddMinutes(-1));
        context.EmailOutbox.Add(queuedMessage);
        await context.SaveChangesAsync();
        var transport = new RecordingEmailTransport();
        var processor = new EmailOutboxProcessor(
            context,
            transport,
            MsOptions.Create(new OutboxProcessingOptions()),
            new FixedDateTimeProvider(Now),
            NullLogger<EmailOutboxProcessor>.Instance);

        int processed = await processor.ProcessDueAsync(batchSize: 10, CancellationToken.None);

        EmailOutboxMessage message = Assert.Single(context.EmailOutbox);
        Assert.Multiple(
            () => Assert.Equal(1, processed),
            () => Assert.Equal("Reset your account", Assert.Single(transport.Messages).Subject),
            () => Assert.Equal(["account-owner@example.com"], transport.Messages[0].ToAddresses),
            () => Assert.Contains("temporary-secret", transport.Messages[0].HtmlBody, StringComparison.Ordinal),
            () => Assert.Equal($"fooddiary-email-outbox:{queuedMessage.Id:N}", transport.Messages[0].IdempotencyKey),
            () => Assert.NotNull(message.ProcessedOnUtc),
            () => Assert.Equal("[]", message.ToAddressesJson),
            () => Assert.Empty(message.Subject),
            () => Assert.Empty(message.HtmlBody),
            () => Assert.Null(message.TextBody),
            () => Assert.Null(message.LockedUntilUtc),
            () => Assert.Null(message.LockedBy),
            () => Assert.Null(message.LastError));
    }

    [Fact]
    public async Task ProcessDueAsync_WhenCallerCancelsDuringDispatch_RethrowsWithoutRecordingFailure() {
        await using FoodDiaryDbContext context = CreateContext();
        context.EmailOutbox.Add(EmailOutboxMessage.Create(CreateEmailMessage(), Now.AddMinutes(-1)));
        await context.SaveChangesAsync();
        using var cancellation = new CancellationTokenSource();
        EmailOutboxProcessor processor = CreateProcessor(context, new CancelingEmailTransport(cancellation));

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            processor.ProcessDueAsync(batchSize: 1, cancellation.Token));

        context.ChangeTracker.Clear();
        EmailOutboxMessage stored = Assert.Single(context.EmailOutbox);
        Assert.Multiple(
            () => Assert.Equal(0, stored.AttemptCount),
            () => Assert.Null(stored.ProcessedOnUtc),
            () => Assert.Null(stored.LastError));
    }

    [Fact]
    public async Task ProcessDueAsync_WhenCallerCancelsAfterDispatch_FinalizesWithServerOwnedToken() {
        await using FoodDiaryDbContext context = CreateContext();
        context.EmailOutbox.Add(EmailOutboxMessage.Create(CreateEmailMessage(), Now.AddMinutes(-1)));
        await context.SaveChangesAsync();
        using var cancellation = new CancellationTokenSource();
        EmailOutboxProcessor processor = CreateProcessor(context, new CancelingSuccessfulEmailTransport(cancellation));

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            processor.ProcessDueAsync(batchSize: 1, cancellation.Token));

        context.ChangeTracker.Clear();
        EmailOutboxMessage stored = Assert.Single(context.EmailOutbox);
        Assert.NotNull(stored.ProcessedOnUtc);
    }

    [Fact]
    public async Task ProcessDueAsync_WhenDispatchExceedsBudget_SchedulesSafeTimeoutRetry() {
        await using FoodDiaryDbContext context = CreateContext();
        context.EmailOutbox.Add(EmailOutboxMessage.Create(CreateEmailMessage(), Now.AddMinutes(-1)));
        await context.SaveChangesAsync();
        var options = new OutboxProcessingOptions {
            LeaseDuration = TimeSpan.FromSeconds(17),
            DispatchTimeout = TimeSpan.FromMilliseconds(20),
            FinalizationTimeout = TimeSpan.FromSeconds(1),
        };
        EmailOutboxProcessor processor = CreateProcessor(context, new WaitingEmailTransport(), options);

        int processed = await processor.ProcessDueAsync(batchSize: 1, CancellationToken.None);

        EmailOutboxMessage stored = Assert.Single(context.EmailOutbox);
        Assert.Multiple(
            () => Assert.Equal(0, processed),
            () => Assert.Equal(1, stored.AttemptCount),
            () => Assert.Equal("Outbox dispatch failed (TimeoutException).", stored.LastError));
    }

    [Fact]
    public async Task ProcessDueAsync_WithInvalidProcessingOptions_ThrowsArgumentException() {
        await using FoodDiaryDbContext context = CreateContext();
        var options = new OutboxProcessingOptions {
            LeaseDuration = TimeSpan.Zero,
            DispatchTimeout = TimeSpan.FromMinutes(4),
            FinalizationTimeout = TimeSpan.FromSeconds(15),
        };
        EmailOutboxProcessor processor = CreateProcessor(context, new RecordingEmailTransport(), options);

        ArgumentException exception = await Assert.ThrowsAsync<ArgumentException>(() =>
            processor.ProcessDueAsync(batchSize: 1, CancellationToken.None));

        Assert.Equal("options", exception.ParamName);
    }

    [Fact]
    public void RecordOutcome_WithUnsupportedOutcome_ThrowsArgumentOutOfRangeException() {
        MethodInfo recordOutcome = typeof(OutboxProcessingEngine).GetMethod(
            "RecordOutcome",
            BindingFlags.Static | BindingFlags.NonPublic)!;

        TargetInvocationException invocationException = Assert.Throws<TargetInvocationException>(() =>
            recordOutcome.Invoke(obj: null, ["email", "unsupported-outcome"]));

        ArgumentOutOfRangeException innerException = Assert.IsType<ArgumentOutOfRangeException>(invocationException.InnerException);
        Assert.Equal("outcome", innerException.ParamName);
    }

    [Fact]
    public async Task ProcessDueAsync_WhenSecondFinalizationFails_PreservesFirstMessageProgress() {
        var databaseRoot = new InMemoryDatabaseRoot();
        string databaseName = Guid.NewGuid().ToString("N");
        await using (FoodDiaryDbContext setupContext = CreateContext(databaseName, databaseRoot)) {
            setupContext.EmailOutbox.AddRange(
                EmailOutboxMessage.Create(CreateEmailMessage(subject: "First"), Now.AddMinutes(-2)),
                EmailOutboxMessage.Create(CreateEmailMessage(subject: "Second"), Now.AddMinutes(-1)));
            await setupContext.SaveChangesAsync();
        }

        var transport = new RecordingEmailTransport();
        await using (FoodDiaryDbContext processingContext = CreateContext(
                         databaseName,
                         databaseRoot,
                         new FailOnFinalizationNumberInterceptor(failureNumber: 2))) {
            EmailOutboxProcessor processor = CreateProcessor(processingContext, transport);

            await Assert.ThrowsAsync<InvalidOperationException>(() =>
                processor.ProcessDueAsync(batchSize: 2, CancellationToken.None));
        }

        await using FoodDiaryDbContext verificationContext = CreateContext(databaseName, databaseRoot);
        List<EmailOutboxMessage> stored = await verificationContext.EmailOutbox
            .AsNoTracking()
            .OrderBy(static message => message.CreatedOnUtc)
            .ToListAsync();
        Assert.Multiple(
            () => Assert.Equal(["First", "Second"], transport.Messages.Select(static message => message.Subject), StringComparer.Ordinal),
            () => Assert.NotNull(stored[0].ProcessedOnUtc),
            () => Assert.Null(stored[1].ProcessedOnUtc));
    }

    [Fact]
    public async Task ProcessDueAsync_WhenSendFails_SchedulesRetry() {
        await using FoodDiaryDbContext context = CreateContext();
        context.EmailOutbox.Add(EmailOutboxMessage.Create(CreateEmailMessage(), Now.AddMinutes(-1)));
        await context.SaveChangesAsync();
        var processor = new EmailOutboxProcessor(
            context,
            new ThrowingEmailTransport(),
            MsOptions.Create(new OutboxProcessingOptions()),
            new FixedDateTimeProvider(Now),
            NullLogger<EmailOutboxProcessor>.Instance);

        int processed = await processor.ProcessDueAsync(batchSize: 10, CancellationToken.None);

        EmailOutboxMessage message = Assert.Single(context.EmailOutbox);
        Assert.Multiple(
            () => Assert.Equal(0, processed),
            () => Assert.Null(message.ProcessedOnUtc),
            () => Assert.Null(message.DeadLetteredOnUtc),
            () => Assert.Equal(1, message.AttemptCount),
            () => Assert.True(message.NextAttemptOnUtc > Now),
            () => Assert.Equal("Outbox dispatch failed (InvalidOperationException).", message.LastError));
    }

    [Fact]
    public async Task ProcessDueAsync_WhenMaxAttemptReached_DeadLettersMessage() {
        await using FoodDiaryDbContext context = CreateContext();
        var message = EmailOutboxMessage.Create(CreateEmailMessage(), Now.AddMinutes(-1));
        for (int i = 0; i < OutboxProcessingPolicy.MaxAttemptCount - 1; i++) {
            message.MarkFailed("previous failure", Now.AddMinutes(-1));
        }

        context.EmailOutbox.Add(message);
        await context.SaveChangesAsync();
        var processor = new EmailOutboxProcessor(
            context,
            new ThrowingEmailTransport(),
            MsOptions.Create(new OutboxProcessingOptions()),
            new FixedDateTimeProvider(Now),
            NullLogger<EmailOutboxProcessor>.Instance);

        int processed = await processor.ProcessDueAsync(batchSize: 10, CancellationToken.None);

        EmailOutboxMessage stored = Assert.Single(context.EmailOutbox);
        Assert.Multiple(
            () => Assert.Equal(0, processed),
            () => Assert.Equal(OutboxProcessingPolicy.MaxAttemptCount, stored.AttemptCount),
            () => Assert.NotNull(stored.DeadLetteredOnUtc),
            () => Assert.Null(stored.LockedUntilUtc),
            () => Assert.Null(stored.LockedBy),
            () => Assert.Equal("Outbox dispatch failed (InvalidOperationException).", stored.LastError),
            () => Assert.Equal("[]", stored.ToAddressesJson),
            () => Assert.Empty(stored.Subject),
            () => Assert.Empty(stored.HtmlBody),
            () => Assert.Null(stored.TextBody));
    }

    [Fact]
    public async Task ReplayAsync_WhenEmailIsDeadLettered_RejectsReplayBecausePayloadWasRemoved() {
        await using FoodDiaryDbContext context = CreateContext();
        var message = EmailOutboxMessage.Create(CreateEmailMessage(), Now.AddMinutes(-1));
        message.MarkDeadLettered("provider rejected request", Now.AddSeconds(-1));
        context.EmailOutbox.Add(message);
        await context.SaveChangesAsync();
        using var replayScope = new OutboxReplayTestScope(context, new FixedDateTimeProvider(Now));
        IOutboxDeadLetterReplayService replayService = replayScope.Service;

        InvalidOperationException exception = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            replayService.ReplayAsync(
                "email",
                message.Id,
                "ops@example.com",
                "Provider incident resolved",
                expectedAttemptCount: 1,
                CancellationToken.None));

        Assert.Multiple(
            () => Assert.Contains("cannot be replayed", exception.Message, StringComparison.Ordinal),
            () => Assert.NotNull(message.DeadLetteredOnUtc),
            () => Assert.Equal("[]", message.ToAddressesJson),
            () => Assert.Empty(message.Subject),
            () => Assert.Empty(message.HtmlBody),
            () => Assert.Null(message.TextBody),
            () => Assert.Empty(context.OutboxReplayAudits));
    }

    [Fact]
    public async Task ReplayTooling_ListsPreviewsAndFiltersAuditHistory() {
        await using FoodDiaryDbContext context = CreateContext();
        var message = EmailOutboxMessage.Create(CreateEmailMessage(subject: "Dead letter preview"), Now.AddMinutes(-2));
        message.MarkDeadLettered("provider unavailable", Now.AddMinutes(-1));
        context.EmailOutbox.Add(message);
        await context.SaveChangesAsync();
        using var replayScope = new OutboxReplayTestScope(context, new FixedDateTimeProvider(Now));
        IOutboxDeadLetterReplayService replayService = replayScope.Service;

        IReadOnlyList<OutboxDeadLetterMessageModel> listed = await replayService.ListDeadLettersAsync(
            "email",
            limit: 10,
            CancellationToken.None);
        OutboxDeadLetterMessageModel? preview = await replayService.GetDeadLetterAsync(
            "email",
            message.Id,
            CancellationToken.None);
        IReadOnlyList<OutboxReplayAuditModel> history = await replayService.ListReplayHistoryAsync(
            "email",
            message.Id,
            limit: 10,
            CancellationToken.None);

        OutboxDeadLetterMessageModel listedMessage = Assert.Single(listed);
        Assert.NotNull(preview);
        Assert.Multiple(
            () => Assert.Empty(listedMessage.Summary),
            () => Assert.Equal("provider unavailable", preview.LastError),
            () => Assert.Empty(history));
    }

    [Fact]
    public async Task ReplayAsync_WhenAttemptCountChangedAfterInspection_RejectsStaleOperatorAction() {
        await using FoodDiaryDbContext context = CreateContext();
        var message = ImageObjectDeletionOutboxMessage.Create("users/test/stale.webp", Now.AddMinutes(-1));
        message.MarkDeadLettered("provider unavailable", Now);
        context.ImageObjectDeletionOutbox.Add(message);
        await context.SaveChangesAsync();
        using var replayScope = new OutboxReplayTestScope(context, new FixedDateTimeProvider(Now));
        IOutboxDeadLetterReplayService replayService = replayScope.Service;

        InvalidOperationException exception = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            replayService.ReplayAsync(
                "image_object_deletion",
                message.Id,
                "operator@example.com",
                "Retry",
                expectedAttemptCount: 2,
                CancellationToken.None));

        Assert.Contains("Expected 2 attempts, observed 1", exception.Message, StringComparison.Ordinal);
        Assert.NotNull(message.DeadLetteredOnUtc);
        Assert.Empty(context.OutboxReplayAudits);
    }

    [Fact]
    public async Task ReplayTooling_ListsAndPreviewsImageAndWebPushDeadLetters() {
        await using FoodDiaryDbContext context = CreateContext();
        var image = ImageObjectDeletionOutboxMessage.Create("users/test/dead.webp", Now.AddMinutes(-3));
        image.MarkDeadLettered("image failure", Now.AddMinutes(-2));
        var webPush = NotificationWebPushOutboxMessage.Create(NotificationId.New(), Now.AddMinutes(-2));
        webPush.MarkDeadLettered("push failure", Now.AddMinutes(-1));
        context.ImageObjectDeletionOutbox.Add(image);
        context.NotificationWebPushOutbox.Add(webPush);
        await context.SaveChangesAsync();
        using var replayScope = new OutboxReplayTestScope(context, new FixedDateTimeProvider(Now));
        IOutboxDeadLetterReplayService service = replayScope.Service;

        IReadOnlyList<OutboxDeadLetterMessageModel> all = await service.ListDeadLettersAsync(
            outboxName: null,
            limit: 10,
            CancellationToken.None);
        OutboxDeadLetterMessageModel? imagePreview = await service.GetDeadLetterAsync("image_object_deletion", image.Id, CancellationToken.None);
        OutboxDeadLetterMessageModel? pushPreview = await service.GetDeadLetterAsync("notification_web_push", webPush.Id, CancellationToken.None);

        Assert.NotNull(imagePreview);
        Assert.NotNull(pushPreview);
        Assert.Multiple(
            () => Assert.Equal(2, all.Count),
            () => Assert.Equal(image.ObjectKey, imagePreview.Summary),
            () => Assert.Equal(webPush.NotificationId.Value.ToString(), pushPreview.Summary));
    }

    [Fact]
    public async Task ReplayTooling_InMemoryRejectsNonAtomicAchievementReplay() {
        await using FoodDiaryDbContext context = CreateContext();
        var message = AchievementEvaluationOutboxMessage.Create(UserId.New(), Now.AddMinutes(-2));
        message.MarkDeadLettered("achievement failure", Now.AddMinutes(-1));
        context.AchievementEvaluationOutbox.Add(message);
        await context.SaveChangesAsync();
        using var replayScope = new OutboxReplayTestScope(context, new FixedDateTimeProvider(Now));
        IOutboxDeadLetterReplayService service = replayScope.Service;

        OutboxDeadLetterMessageModel? preview = await service.GetDeadLetterAsync(
            "achievement_evaluation",
            message.Id,
            CancellationToken.None);
        InvalidOperationException error = await Assert.ThrowsAsync<InvalidOperationException>(() => service.ReplayAsync(
            "achievement_evaluation",
            message.Id,
            "operator@example.com",
            "Reconciliation recovered",
            expectedAttemptCount: 1,
            CancellationToken.None));

        AchievementEvaluationOutboxMessage persisted = await context.AchievementEvaluationOutbox.AsNoTracking().SingleAsync();
        Assert.NotNull(preview);
        Assert.Multiple(
            () => Assert.Equal(message.UserId.Value.ToString(), preview.Summary),
            () => Assert.Equal("achievement failure", preview.LastError),
            () => Assert.Contains("Atomic saves across contexts", error.Message, StringComparison.Ordinal),
            () => Assert.NotNull(persisted.DeadLetteredOnUtc),
            () => Assert.Empty(replayScope.Entries));
        Assert.Empty(await context.OutboxReplayAudits.ToListAsync());
    }

    [Fact]
    public async Task ReplayAsync_WithInvalidArgumentsOrMessageState_Throws() {
        await using FoodDiaryDbContext context = CreateContext();
        var active = EmailOutboxMessage.Create(CreateEmailMessage(), Now);
        context.EmailOutbox.Add(active);
        await context.SaveChangesAsync();
        using var replayScope = new OutboxReplayTestScope(context, new FixedDateTimeProvider(Now));
        IOutboxDeadLetterReplayService service = replayScope.Service;

        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => service.ReplayAsync(
            "email", active.Id, "operator", "reason", expectedAttemptCount: 0, CancellationToken.None));
        await Assert.ThrowsAsync<InvalidOperationException>(() => service.ReplayAsync(
            "email", active.Id, "operator", "reason", expectedAttemptCount: 1, CancellationToken.None));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(201)]
    public async Task ListDeadLettersAsync_WithInvalidLimit_Throws(int limit) {
        await using FoodDiaryDbContext context = CreateContext();
        using var replayScope = new OutboxReplayTestScope(context, new FixedDateTimeProvider(Now));
        IOutboxDeadLetterReplayService service = replayScope.Service;

        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() =>
            service.ListDeadLettersAsync(outboxName: null, limit, CancellationToken.None));
    }

    [Fact]
    public async Task GetDeadLetterAsync_WithEmptyMessageId_Throws() {
        await using FoodDiaryDbContext context = CreateContext();
        using var replayScope = new OutboxReplayTestScope(context, new FixedDateTimeProvider(Now));
        IOutboxDeadLetterReplayService service = replayScope.Service;

        await Assert.ThrowsAsync<ArgumentException>(() =>
            service.GetDeadLetterAsync("email", Guid.Empty, CancellationToken.None));
    }

    [Fact]
    public async Task ReplayTooling_RejectsUnsupportedNamesThroughPublicContract() {
        await using FoodDiaryDbContext context = CreateContext();
        using var replayScope = new OutboxReplayTestScope(context, new FixedDateTimeProvider(Now));
        IOutboxDeadLetterReplayService service = replayScope.Service;
        var id = Guid.NewGuid();
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => service.ListDeadLettersAsync("unsupported", 10));
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => service.GetDeadLetterAsync("unsupported", id));
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => service.ListReplayHistoryAsync("unsupported", id, 10));
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => service.ReplayAsync("unsupported", id, "operator", "reason", 1));
    }

    [Fact]
    public void Create_WithInvalidRequiredFields_Throws() {
        Assert.Multiple(
            () => Assert.Equal("message", Assert.Throws<ArgumentException>(() =>
                EmailOutboxMessage.Create(CreateEmailMessage(fromAddress: " "), Now)).ParamName),
            () => Assert.Equal("message", Assert.Throws<ArgumentException>(() =>
                EmailOutboxMessage.Create(CreateEmailMessage(toAddresses: []), Now)).ParamName),
            () => Assert.Equal("message", Assert.Throws<ArgumentException>(() =>
                EmailOutboxMessage.Create(CreateEmailMessage(toAddresses: ["recipient@example.com", " "]), Now)).ParamName),
            () => Assert.Equal("message", Assert.Throws<ArgumentException>(() =>
                EmailOutboxMessage.Create(CreateEmailMessage(subject: " "), Now)).ParamName));
    }

    [Fact]
    public void MessageLifecycle_NormalizesTrimsSerializesAndTruncatesValues() {
        var localDate = new DateTime(2026, 7, 8, 13, 0, 0, DateTimeKind.Local);
        var message = EmailOutboxMessage.Create(
            CreateEmailMessage(
                fromAddress: " sender@example.com ",
                fromName: " Sender ",
                toAddresses: [" first@example.com ", " second@example.com "]),
            localDate);

        var email = message.ToEmailMessage();
        message.MarkClaimed(Now.AddMinutes(5), new string('w', 140));
        message.MarkProcessed(Now.AddMinutes(1));
        message.MarkDeadLettered(" ", Now.AddMinutes(2));
        message.MarkFailed($"  {new string('x', 2100)}  ", Now.AddMinutes(3));

        Assert.Multiple(
            () => Assert.Equal("sender@example.com", email.FromAddress),
            () => Assert.Equal("Sender", email.FromName),
            () => Assert.Equal(["first@example.com", "second@example.com"], email.ToAddresses),
            () => Assert.Equal(DateTimeKind.Utc, message.CreatedOnUtc.Kind),
            () => Assert.Equal(2, message.AttemptCount),
            () => Assert.Equal(2048, message.LastError?.Length),
            () => Assert.Null(message.LockedUntilUtc),
            () => Assert.Null(message.LockedBy));
    }

    [Fact]
    public async Task OutboxMessageClaimer_WithInMemoryProvider_ClaimsOnlyDueUnlockedMessagesInOrder() {
        await using FoodDiaryDbContext context = CreateContext();
        var locked = EmailOutboxMessage.Create(CreateEmailMessage(subject: "Locked"), Now.AddMinutes(-4));
        locked.MarkClaimed(Now.AddMinutes(1), "worker");
        var expiredLock = EmailOutboxMessage.Create(CreateEmailMessage(subject: "Expired lock"), Now.AddMinutes(-5));
        expiredLock.MarkClaimed(Now.AddMinutes(-1), "old-worker");
        var processed = EmailOutboxMessage.Create(CreateEmailMessage(subject: "Processed"), Now.AddMinutes(-3));
        processed.MarkProcessed(Now);
        var future = EmailOutboxMessage.Create(CreateEmailMessage(subject: "Future"), Now.AddMinutes(1));
        var firstDue = EmailOutboxMessage.Create(CreateEmailMessage(subject: "First due"), Now.AddMinutes(-2));
        var secondDue = EmailOutboxMessage.Create(CreateEmailMessage(subject: "Second due"), Now.AddMinutes(-1));
        context.EmailOutbox.AddRange(locked, expiredLock, processed, future, secondDue, firstDue);
        await context.SaveChangesAsync();

        OutboxClaimBatch<EmailOutboxMessage> claim = await OutboxMessageClaimer.ClaimDueAsync(
            context,
            context.EmailOutbox,
            "\"EmailOutbox\"",
            batchSize: 2,
            Now,
            TimeSpan.FromMinutes(2),
            cancellationToken: CancellationToken.None);

        Assert.Equal(["Expired lock", "First due"], claim.Messages.Select(static message => message.Subject), StringComparer.Ordinal);
        EmailOutboxMessage claimedMessage = claim.Messages[0];
        Assert.Multiple(
            () => Assert.Equal(1, claim.ReclaimedCount),
            () => Assert.NotNull(claimedMessage.LockedUntilUtc),
            () => Assert.Equal(Now.AddMinutes(2), claimedMessage.LockedUntilUtc),
            () => Assert.NotNull(claimedMessage.LockedBy),
            () => Assert.True(claimedMessage.LockedBy?.Length <= 128));
    }

    private static EmailMessage CreateEmailMessage(
        string fromAddress = "sender@example.com",
        string fromName = "Sender",
        IReadOnlyList<string>? toAddresses = null,
        string subject = "Hello",
        string htmlBody = "<p>Hello</p>",
        string? textBody = "Hello") =>
        new(
            fromAddress,
            fromName,
            toAddresses ?? ["recipient@example.com"],
            subject,
            htmlBody,
            textBody);

    private static FoodDiaryDbContext CreateContext() {
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N"), new InMemoryDatabaseRoot())
            .Options;

        return new FoodDiaryDbContext(options);
    }

    private static FoodDiaryDbContext CreateContext(
        string databaseName,
        InMemoryDatabaseRoot databaseRoot,
        SaveChangesInterceptor? interceptor = null) {
        DbContextOptionsBuilder<FoodDiaryDbContext> optionsBuilder = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseInMemoryDatabase(databaseName, databaseRoot);
        if (interceptor is not null) {
            optionsBuilder.AddInterceptors(interceptor);
        }

        return new FoodDiaryDbContext(optionsBuilder.Options);
    }

    private static EmailOutboxProcessor CreateProcessor(
        FoodDiaryDbContext context,
        IEmailTransport transport,
        OutboxProcessingOptions? options = null) =>
        new(
            context,
            transport,
            MsOptions.Create(options ?? new OutboxProcessingOptions()),
            new FixedDateTimeProvider(Now),
            NullLogger<EmailOutboxProcessor>.Instance);

    [ExcludeFromCodeCoverage]
    private sealed class FixedDateTimeProvider(DateTime utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(utcNow);
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingEmailTransport : IEmailTransport {
        public List<EmailMessage> Messages { get; } = [];

        public Task SendAsync(EmailMessage message, CancellationToken cancellationToken) {
            Messages.Add(message);
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ThrowingEmailTransport : IEmailTransport {
        public Task SendAsync(EmailMessage message, CancellationToken cancellationToken) =>
            Task.FromException(new InvalidOperationException("Simulated email transport failure."));
    }

    [ExcludeFromCodeCoverage]
    private sealed class CancelingEmailTransport(CancellationTokenSource cancellation) : IEmailTransport {
        public async Task SendAsync(EmailMessage message, CancellationToken cancellationToken) {
            await cancellation.CancelAsync();
            cancellationToken.ThrowIfCancellationRequested();
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class CancelingSuccessfulEmailTransport(CancellationTokenSource cancellation) : IEmailTransport {
        public async Task SendAsync(EmailMessage message, CancellationToken cancellationToken) {
            await cancellation.CancelAsync();
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class WaitingEmailTransport : IEmailTransport {
        public Task SendAsync(EmailMessage message, CancellationToken cancellationToken) =>
            Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FailOnFinalizationNumberInterceptor(int failureNumber) : SaveChangesInterceptor {
        private int _saveCount;

        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default) {
            if (eventData.Context!.ChangeTracker.Entries<EmailOutboxMessage>().Any(entry =>
                    entry.State == EntityState.Modified && entry.Entity.ProcessedOnUtc is not null) &&
                Interlocked.Increment(ref _saveCount) == failureNumber) {
                throw new InvalidOperationException("Simulated finalization failure.");
            }

            return ValueTask.FromResult(result);
        }
    }
}
