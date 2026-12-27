using System.Diagnostics.Metrics;
using FoodDiary.Modules.Notifications.Contracts.Common;
using MsOptions = Microsoft.Extensions.Options.Options;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Notifications.Domain.ValueObjects.Ids;
using FoodDiary.Outbox.Infrastructure.Options;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Notifications.Infrastructure.Persistence;
using FoodDiary.Modules.Notifications.PersistenceModel;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Infrastructure.Services;
using FoodDiary.Modules.Notifications.Infrastructure.Options;
using WebPush;

namespace FoodDiary.Modules.Notifications.Infrastructure.Tests.Persistence;

[ExcludeFromCodeCoverage]
public sealed class NotificationWebPushOutboxTests {
    [Theory]
    [InlineData("resume", 2)]
    [InlineData("viewed", 1)]
    [InlineData("disabled", 1)]
    [InlineData("quiet", 2)]
    public async Task WeeklyAnalysis_RechecksEveryDeviceAndRetainsReceiptsAcrossRestarts(string change, int expected) {
        await using FoodDiaryDbContext context = CreateContext();
        var outcomes = new List<string>();
        using var listener = new MeterListener();
        listener.InstrumentPublished = (instrument, meter) => {
            if (instrument.Name is "fooddiary.ai.weekly.push") {
                meter.EnableMeasurementEvents(instrument);
            }
        };
        listener.SetMeasurementEventCallback<long>((_, _, tags, _) => {
            Assert.Equal(1, tags.Length);
            Assert.Equal("outcome", tags[0].Key);
            outcomes.Add((string)tags[0].Value!);
        });
        listener.Start();
        var user = User.Create("weekly@example.com", "hash");
        var reportId = Guid.NewGuid();
        var notification = Notification.Create(user.Id, NotificationTypes.WeeklyNutritionAnalysisReady, "{}", reportId.ToString("D"));
        var time = new MutableTimeProvider();
        var message = NotificationWebPushOutboxMessage.Create(notification.Id, time.UtcNow.UtcDateTime);
        context.Users.Add(user);
        context.Notifications.Add(notification);
        context.NotificationWebPushOutbox.Add(message);
        await context.SaveChangesAsync();

        WebPushDeliverySubscription[] devices = [
            new(Guid.NewGuid(), "https://push.example.com/one", PushTestKeys.PublicKey, PushTestKeys.Auth, "en"),
            new(Guid.NewGuid(), "https://push.example.com/two", PushTestKeys.PublicKey, PushTestKeys.Auth, "en"),
        ];
        IWebPushDeliveryAudienceService audience = Substitute.For<IWebPushDeliveryAudienceService>();
        bool enabled = true;
        audience.GetActiveAudienceAsync(user.Id, notification.Type, Arg.Any<DateTime>(), Arg.Any<CancellationToken>())
            .Returns(_ => Task.FromResult<IReadOnlyList<WebPushDeliverySubscription>>(enabled ? devices : []));
        IWeeklyAnalysisPushEligibility eligibility = Substitute.For<IWeeklyAnalysisPushEligibility>();
        int checks = 0;
        DateTime morning = time.UtcNow.AddHours(12).UtcDateTime;
        eligibility.CheckAsync(user.Id, reportId, Arg.Any<CancellationToken>()).Returns(_ => {
            checks++;
            if (checks == 2) {
                if (change is "quiet") {
                    return Task.FromResult(WeeklyAnalysisPushDecision.Defer(morning));
                }
                return Task.FromException<WeeklyAnalysisPushDecision>(new TimeoutException("State unavailable"));
            }
            return Task.FromResult(checks > 2 && change is "viewed" ? WeeklyAnalysisPushDecision.Skip : WeeklyAnalysisPushDecision.Send);
        });
        await using ServiceProvider services = new ServiceCollection().AddSingleton(eligibility).BuildServiceProvider();
        IWebPushClientAdapter client = Substitute.For<IWebPushClientAdapter>();
        INotificationTextRenderer renderer = Substitute.For<INotificationTextRenderer>();
        renderer.RenderFromPayload(notification.Type, notification.PayloadJson, "en").Returns(new NotificationText("Ready", "Open report"));
        NotificationWebPushOutboxProcessor Restart() {
            var sender = new WebPushNotificationSender(audience, renderer,
                MsOptions.Create(new WebPushOptions { Enabled = true, Subject = "https://example.com", PublicKey = "public", PrivateKey = "private" }),
                client, time, NullLogger<WebPushNotificationSender>.Instance, services.GetRequiredService<IServiceScopeFactory>());
            return new NotificationWebPushOutboxProcessor(context, context.NotificationWebPushOutbox, sender,
                MsOptions.Create(new OutboxProcessingOptions()), time, NullLogger<NotificationWebPushOutboxProcessor>.Instance,
                Substitute.For<IFastingPushEligibility>(), Substitute.For<IWeeklyGoalPushEligibility>());
        }

        Assert.Equal(0, await Restart().ProcessDueAsync(1));
        NotificationWebPushOutboxMessage pending = await context.NotificationWebPushOutbox.AsNoTracking().SingleAsync();
        Assert.Null(pending.ProcessedOnUtc);
        Assert.Null(pending.LockedBy);
        Assert.Equal(devices[0].Id, Assert.Single(pending.GetCompletedSubscriptionIds()));
        Assert.Equal(change is "quiet" ? 0 : 1, pending.AttemptCount);
        if (change is "quiet") {
            Assert.Equal(morning, pending.NextAttemptOnUtc);
            Assert.Equal(0, await Restart().ProcessDueAsync(1));
        }
        enabled = change is not "disabled";
        time.UtcNow = new DateTimeOffset(pending.NextAttemptOnUtc.AddSeconds(1));
        Assert.Equal(1, await Restart().ProcessDueAsync(1));
        Assert.Equal(0, await Restart().ProcessDueAsync(1));
        Assert.False((await context.Notifications.AsNoTracking().SingleAsync()).IsRead);
        Assert.Equal(expected, outcomes.Count(value => value is "accepted"));
        Assert.Equal(change is "quiet", outcomes.Contains("deferred", StringComparer.Ordinal));
        await client.ReceivedWithAnyArgs(expected).SendNotificationAsync(default!, default!, default!, default);
        await client.Received(1).SendNotificationAsync(Arg.Is<PushSubscription>(s => string.Equals(s.Endpoint, devices[0].Endpoint, StringComparison.Ordinal)),
            Arg.Is<string>(text => text.Contains("/weekly-check-in?analysisId=" + reportId.ToString("D"), StringComparison.Ordinal)),
            Arg.Any<VapidDetails>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ProcessDueAsync_PausedTransportPreservesRetryUntilDeliveryResumes() {
        await using FoodDiaryDbContext context = CreateContext();
        Notification notification = await SeedNotificationAsync(context, "paused@example.com");
        var time = new MutableTimeProvider();
        var message = NotificationWebPushOutboxMessage.Create(notification.Id, time.UtcNow.AddMinutes(-5).UtcDateTime);
        DateTime retry = time.UtcNow.AddMinutes(-1).UtcDateTime;
        var completed = Guid.NewGuid();
        message.RecordCompletedSubscriptions([completed]);
        message.MarkFailed("retry", retry);
        context.NotificationWebPushOutbox.Add(message);
        await context.SaveChangesAsync();
        var pausedSender = new WebPushNotificationSender(Substitute.For<IWebPushDeliveryAudienceService>(),
            Substitute.For<INotificationTextRenderer>(), MsOptions.Create(new WebPushOptions { Enabled = false }),
            Substitute.For<IWebPushClientAdapter>(), time, NullLogger<WebPushNotificationSender>.Instance);
        NotificationWebPushOutboxProcessor Processor(IWebPushNotificationSender sender) => new(
            context, context.NotificationWebPushOutbox, sender, MsOptions.Create(new OutboxProcessingOptions()), time,
            NullLogger<NotificationWebPushOutboxProcessor>.Instance, Substitute.For<IFastingPushEligibility>(),
            Substitute.For<IWeeklyGoalPushEligibility>());
        NotificationWebPushOutboxProcessor paused = Processor(pausedSender);
        Assert.True(paused.IsDeliveryPaused);
        Assert.Equal(0, await paused.ProcessDueAsync(1));
        NotificationWebPushOutboxMessage pending = await context.NotificationWebPushOutbox.AsNoTracking().SingleAsync();
        Assert.Multiple(() => {
            Assert.Null(pending.ProcessedOnUtc);
            Assert.Null(pending.LockedBy);
            Assert.Null(pending.LastAttemptOnUtc);
            Assert.Equal(retry, pending.NextAttemptOnUtc);
            Assert.Equal(1, pending.AttemptCount);
            Assert.Equal(completed, Assert.Single(pending.GetCompletedSubscriptionIds()));
        });

        var resumedSender = new RecordingWebPushNotificationSender();
        Assert.Equal(1, await Processor(resumedSender).ProcessDueAsync(1));
        Assert.Equal(notification.Id, Assert.Single(resumedSender.NotificationIds));
    }

    [Fact]
    public async Task ProcessDueAsync_BatchLimitAppliesAfterOrderingAllReadyUsersByPersistedServiceTime() {
        await using FoodDiaryDbContext context = CreateContext();
        var time = new MutableTimeProvider();
        var firstRound = new List<NotificationId>();
        for (int index = 0; index < 52; index++) {
            var user = User.Create($"recipient-{Guid.NewGuid():N}@example.com", "hash");
            context.Users.Add(user);
            var first = Notification.Create(user.Id, "info", "{}");
            var second = Notification.Create(user.Id, "info", "{}");
            firstRound.Add(first.Id);
            context.Notifications.AddRange(first, second);
            DateTime created = time.UtcNow.AddMinutes(-120 + (2 * index)).UtcDateTime;
            context.NotificationWebPushOutbox.AddRange(NotificationWebPushOutboxMessage.Create(first.Id, created),
                NotificationWebPushOutboxMessage.Create(second.Id, created.AddSeconds(1)));
        }
        await context.SaveChangesAsync();
        var sender = new RecordingWebPushNotificationSender();
        var processor = new NotificationWebPushOutboxProcessor(context, context.NotificationWebPushOutbox, sender,
            MsOptions.Create(new OutboxProcessingOptions()), time, NullLogger<NotificationWebPushOutboxProcessor>.Instance, Substitute.For<IFastingPushEligibility>(),
            Substitute.For<IWeeklyGoalPushEligibility>());
        Assert.Equal(50, await processor.ProcessDueAsync(50));
        time.UtcNow = time.UtcNow.AddMinutes(1);
        Assert.Equal(2, await processor.ProcessDueAsync(2));
        Assert.Equal(firstRound, sender.NotificationIds);
    }

    [Theory]
    [InlineData(false, 1)]
    [InlineData(true, 1)]
    [InlineData(false, 2)]
    [InlineData(true, 2)]
    public async Task ProcessDueAsync_OldBacklogDoesNotStarveAnotherUser(bool failFirst, int batchSize) {
        await using FoodDiaryDbContext context = CreateContext();
        Notification first = await SeedNotificationAsync(context, "noisy@example.com");
        var second = Notification.Create(first.UserId, "info", "{}");
        var third = Notification.Create(first.UserId, "info", "{}");
        Notification other = await SeedNotificationAsync(context, "other@example.com");
        context.Notifications.AddRange(second, third);
        DateTime now = DateTime.UtcNow;
        context.NotificationWebPushOutbox.AddRange(
            NotificationWebPushOutboxMessage.Create(first.Id, now.AddMinutes(-4)),
            NotificationWebPushOutboxMessage.Create(second.Id, now.AddMinutes(-3)),
            NotificationWebPushOutboxMessage.Create(third.Id, now.AddMinutes(-2)),
            NotificationWebPushOutboxMessage.Create(other.Id, now.AddMinutes(-1)));
        await context.SaveChangesAsync();
        var delivered = new List<NotificationId>();
        IWebPushNotificationSender sender = Substitute.For<IWebPushNotificationSender>();
        sender.SendBatchAsync(Arg.Any<Notification>(), Arg.Any<IReadOnlySet<Guid>>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                Notification notification = call.Arg<Notification>();
                delivered.Add(notification.Id);
                return failFirst && notification.Id == first.Id
                    ? Task.FromException<WebPushDeliveryOutcome>(new HttpRequestException("Slow endpoint"))
                    : Task.FromResult(WebPushDeliveryOutcome.Skipped);
            });
        var processor = new NotificationWebPushOutboxProcessor(context, context.NotificationWebPushOutbox, sender,
            MsOptions.Create(new OutboxProcessingOptions()), TimeProvider.System, NullLogger<NotificationWebPushOutboxProcessor>.Instance, Substitute.For<IFastingPushEligibility>(),
            Substitute.For<IWeeklyGoalPushEligibility>());

        await processor.ProcessDueAsync(batchSize);
        if (batchSize == 1) {
            await processor.ProcessDueAsync(1);
        }

        Assert.Equal(new[] { first.Id, other.Id }, delivered);
        // A single user's remaining work still drains in the same configured batch.
        await processor.ProcessDueAsync(10);
        Assert.Equal(new[] { first.Id, other.Id, second.Id, third.Id }, delivered);
    }

    [Fact]
    public async Task ActualSender_WhenAudienceDisappears_CompletesRetriedMessageWithoutAnotherDelivery() {
        await using FoodDiaryDbContext context = CreateContext();
        Notification notification = await SeedNotificationAsync(context, "revoked-push@example.com");
        var time = new MutableTimeProvider();
        var message = NotificationWebPushOutboxMessage.Create(notification.Id, time.UtcNow.AddMinutes(-10).UtcDateTime);
        message.MarkFailed("previous provider failure", time.UtcNow.AddMinutes(-1).UtcDateTime);
        context.NotificationWebPushOutbox.Add(message);
        await context.SaveChangesAsync();
        IWebPushDeliveryAudienceService audience = Substitute.For<IWebPushDeliveryAudienceService>();
        audience.GetActiveAudienceAsync(notification.UserId, notification.Type, Arg.Any<DateTime>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyList<WebPushDeliverySubscription>>([]));
        IWebPushClientAdapter client = Substitute.For<IWebPushClientAdapter>();
        var sender = new WebPushNotificationSender(audience, Substitute.For<INotificationTextRenderer>(),
            MsOptions.Create(new WebPushOptions { Enabled = true, Subject = "https://example.com", PublicKey = "public", PrivateKey = "private" }),
            client, time, NullLogger<WebPushNotificationSender>.Instance);
        var processor = new NotificationWebPushOutboxProcessor(context, context.NotificationWebPushOutbox, sender,
            MsOptions.Create(new OutboxProcessingOptions()), time, NullLogger<NotificationWebPushOutboxProcessor>.Instance, Substitute.For<IFastingPushEligibility>(),
            Substitute.For<IWeeklyGoalPushEligibility>());

        int processed = await processor.ProcessDueAsync(10);

        NotificationWebPushOutboxMessage stored = await context.NotificationWebPushOutbox.AsNoTracking().SingleAsync();
        Assert.Multiple(
            () => Assert.Equal(1, processed),
            () => Assert.NotNull(stored.ProcessedOnUtc),
            () => Assert.Equal(1, stored.AttemptCount),
            () => Assert.Null(stored.LastError),
            () => Assert.Null(stored.DeadLetteredOnUtc),
            () => Assert.Empty(client.ReceivedCalls()));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ActualSender_InterruptedBatchResumesOnlyUnfinishedDevices(bool stopWorker) {
        await using FoodDiaryDbContext context = CreateContext();
        Notification notification = await SeedNotificationAsync(context, "interrupted-push@example.com");
        TimeProvider time = Substitute.For<TimeProvider>();
        DateTimeOffset now = DateTimeOffset.UtcNow;
        time.GetUtcNow().Returns(_ => now);
        var dispatchTimeout = TimeSpan.FromSeconds(10);
        Action? interrupt = null;
        time.CreateTimer(Arg.Any<TimerCallback>(), Arg.Any<object?>(), Arg.Any<TimeSpan>(), Arg.Any<TimeSpan>())
            .Returns(call => {
                if (call.ArgAt<TimeSpan>(2) == dispatchTimeout) {
                    TimerCallback callback = call.ArgAt<TimerCallback>(0);
                    object? state = call.ArgAt<object?>(1);
                    interrupt = () => callback(state);
                }
                return Substitute.For<ITimer>();
            });
        context.NotificationWebPushOutbox.Add(NotificationWebPushOutboxMessage.Create(notification.Id, now.AddMinutes(-1).UtcDateTime));
        await context.SaveChangesAsync();
        var delivered = Guid.NewGuid();
        IWebPushDeliveryAudienceService audience = Substitute.For<IWebPushDeliveryAudienceService>();
        IReadOnlyList<WebPushDeliverySubscription> devices = [
            new(delivered, "https://push.example.com/delivered", PushTestKeys.PublicKey, PushTestKeys.Auth, "en"),
            new(Guid.NewGuid(), "https://push.example.com/retry", PushTestKeys.PublicKey, PushTestKeys.Auth, "en"),
        ];
        audience.GetActiveAudienceAsync(notification.UserId, notification.Type, Arg.Any<DateTime>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(devices));
        INotificationTextRenderer renderer = Substitute.For<INotificationTextRenderer>();
        renderer.RenderFromPayload(notification.Type, notification.PayloadJson, "en").Returns(new NotificationText("Test", "Body"));
        var client = new InterruptedPushClient();
        var sender = new WebPushNotificationSender(audience, renderer,
            MsOptions.Create(new WebPushOptions { Enabled = true, Subject = "https://example.com", PublicKey = "public", PrivateKey = "private" }),
            client, time, NullLogger<WebPushNotificationSender>.Instance);
        NotificationWebPushOutboxProcessor CreateProcessor() => new(context, context.NotificationWebPushOutbox, sender,
            MsOptions.Create(new OutboxProcessingOptions { DispatchTimeout = dispatchTimeout }), time,
            NullLogger<NotificationWebPushOutboxProcessor>.Instance, Substitute.For<IFastingPushEligibility>(),
            Substitute.For<IWeeklyGoalPushEligibility>());
        using var caller = new CancellationTokenSource();
        Task<int> batch = CreateProcessor().ProcessDueAsync(1, caller.Token);
        await Task.WhenAll(client.Delivered.Task, client.Blocked.Task).WaitAsync(TimeSpan.FromSeconds(10), TimeProvider.System, caller.Token);
        if (stopWorker) {
            await caller.CancelAsync();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => batch);
        } else {
            Assert.NotNull(interrupt);
            interrupt();
            Assert.Equal(0, await batch.WaitAsync(TimeSpan.FromSeconds(10), TimeProvider.System, caller.Token));
        }

        context.ChangeTracker.Clear();
        NotificationWebPushOutboxMessage checkpoint = await context.NotificationWebPushOutbox.AsNoTracking().SingleAsync(CancellationToken.None);
        Assert.Equal(delivered, Assert.Single(checkpoint.GetCompletedSubscriptionIds()));
        Assert.Null(checkpoint.ProcessedOnUtc);
        Assert.Equal(stopWorker ? 0 : 1, checkpoint.AttemptCount);
        now = now.AddMinutes(6);
        Assert.Equal(1, await CreateProcessor().ProcessDueAsync(1, CancellationToken.None));
        Assert.Equal(1, client.DeliveredCalls);
        Assert.Equal(2, client.RetryCalls);
    }

    [Fact]
    public async Task ActualSender_PersistsPartialSuccessAndRetriesOnlyTheFailedSubscription() {
        await using FoodDiaryDbContext context = CreateContext();
        Notification notification = await SeedNotificationAsync(context, "partial-push@example.com");
        var time = new MutableTimeProvider();
        var message = NotificationWebPushOutboxMessage.Create(notification.Id, time.UtcNow.AddMinutes(-1).UtcDateTime);
        context.NotificationWebPushOutbox.Add(message);
        await context.SaveChangesAsync();
        var deliveredId = Guid.NewGuid();
        var failedId = Guid.NewGuid();
        var invalid = new WebPushDeliverySubscription(Guid.NewGuid(), "https://push.example.com/malformed",
            "truncated", PushTestKeys.Auth, "en");
        IWebPushDeliveryAudienceService audience = Substitute.For<IWebPushDeliveryAudienceService>();
        audience.GetActiveAudienceAsync(notification.UserId, notification.Type, Arg.Any<DateTime>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyList<WebPushDeliverySubscription>>([
                new(deliveredId, "https://push.example.com/delivered", PushTestKeys.PublicKey, PushTestKeys.Auth, "en"),
                new(failedId, "https://push.example.com/retry", PushTestKeys.PublicKey, PushTestKeys.Auth, "en"),
                invalid,
            ]));
        INotificationTextRenderer renderer = Substitute.For<INotificationTextRenderer>();
        renderer.RenderFromPayload(notification.Type, notification.PayloadJson, "en").Returns(new NotificationText("Test", "Body"));
        var client = new PartiallyFailingPushClient();
        var sender = new WebPushNotificationSender(audience, renderer,
            MsOptions.Create(new WebPushOptions { Enabled = true, Subject = "https://example.com", PublicKey = "public", PrivateKey = "private" }),
            client, time, NullLogger<WebPushNotificationSender>.Instance);
        var processor = new NotificationWebPushOutboxProcessor(context, context.NotificationWebPushOutbox, sender,
            MsOptions.Create(new OutboxProcessingOptions()), time, NullLogger<NotificationWebPushOutboxProcessor>.Instance, Substitute.For<IFastingPushEligibility>(),
            Substitute.For<IWeeklyGoalPushEligibility>());
        Assert.Equal(0, await processor.ProcessDueAsync(10));
        NotificationWebPushOutboxMessage checkpoint = await context.NotificationWebPushOutbox.AsNoTracking().SingleAsync();
        Assert.Null(checkpoint.ProcessedOnUtc);
        Assert.True(checkpoint.GetCompletedSubscriptionIds().SetEquals([deliveredId, invalid.Id]));
        await audience.Received(1).RemoveInvalidSubscriptionsAsync(notification.UserId,
            Arg.Is<IReadOnlyCollection<WebPushDeliverySubscription>>(items => items.Count == 1 && items.Contains(invalid)),
            Arg.Any<CancellationToken>());
        Assert.Equal(1, checkpoint.AttemptCount);
        time.UtcNow = new DateTimeOffset(checkpoint.NextAttemptOnUtc.AddSeconds(1));
        context.ChangeTracker.Clear();
        Assert.Equal(1, await processor.ProcessDueAsync(10));
        NotificationWebPushOutboxMessage persisted = await context.NotificationWebPushOutbox.SingleAsync();
        Assert.NotNull(persisted.ProcessedOnUtc);
        Assert.Equal(1, client.DeliveredCalls);
        Assert.Equal(2, client.RetryCalls);
    }

    [Fact]
    public async Task EnqueueAsync_PersistsDueMessage() {
        await using FoodDiaryDbContext context = CreateContext();
        var user = User.Create("notification-outbox-enqueue@example.com", "hash");
        var notification = Notification.Create(user.Id, "info", "{}");
        context.Users.Add(user);
        context.Notifications.Add(notification);
        await context.SaveChangesAsync();
        var outbox = new NotificationWebPushOutbox(context.NotificationWebPushOutbox, TimeProvider.System);

        await outbox.EnqueueAsync(notification.Id, CancellationToken.None);
        await context.SaveChangesAsync();

        NotificationWebPushOutboxMessage message = Assert.Single(context.NotificationWebPushOutbox);
        Assert.Equal(notification.Id, message.NotificationId);
        Assert.Null(message.ProcessedOnUtc);
        Assert.Equal(0, message.AttemptCount);
    }

    [Theory]
    [InlineData(NotificationTypes.MealReminder)]
    [InlineData(NotificationTypes.WeightReminder)]
    public async Task ProcessDueAsync_CompletedPersonalReminderSkipsProviderAndPreservesBellAsync(string type) {
        await using FoodDiaryDbContext context = CreateContext();
        var user = User.Create("personal-reminder@example.com", "hash");
        var notification = Notification.Create(user.Id, type, "{}", "2026-08-10");
        var clock = new MutableTimeProvider();
        context.AddRange(user, notification, NotificationWebPushOutboxMessage.Create(notification.Id, clock.UtcNow.UtcDateTime));
        await context.SaveChangesAsync();
        var sender = new RecordingWebPushNotificationSender();
        IPersonalReminderPushEligibility eligibility = Substitute.For<IPersonalReminderPushEligibility>();
        var processor = new NotificationWebPushOutboxProcessor(context, context.NotificationWebPushOutbox, sender,
            MsOptions.Create(new OutboxProcessingOptions()), clock, NullLogger<NotificationWebPushOutboxProcessor>.Instance,
            Substitute.For<IFastingPushEligibility>(), Substitute.For<IWeeklyGoalPushEligibility>(), personalEligibility: eligibility);

        Assert.Equal(1, await processor.ProcessDueAsync(1));
        await eligibility.Received(1).CanDeliverAsync(user.Id, type, notification.ReferenceId, notification.CreatedOnUtc,
            clock.UtcNow.UtcDateTime, Arg.Any<CancellationToken>());
        NotificationWebPushOutboxMessage stored = Assert.Single(context.NotificationWebPushOutbox);
        Assert.Multiple(
            () => Assert.Single(context.Notifications),
            () => Assert.NotNull(stored.ProcessedOnUtc),
            () => Assert.Null(stored.LastAttemptOnUtc),
            () => Assert.Empty(sender.NotificationIds));
    }

    [Theory]
    [InlineData(NotificationTypes.EatingWindowStarted)]
    [InlineData(NotificationTypes.FastingWindowStarted)]
    [InlineData(NotificationTypes.FastingCompleted)]
    [InlineData(NotificationTypes.FastingCheckInReminder)]
    public async Task ProcessDueAsync_ObsoleteFastingNotificationCompletesWithoutSendingAsync(string type) {
        await using FoodDiaryDbContext context = CreateContext();
        var user = User.Create("obsolete-notification@example.com", "hash");
        var notification = Notification.Create(user.Id, type, "{}", $"test-notification:{type}:invalid");
        var clock = new MutableTimeProvider();
        context.AddRange(user, notification, NotificationWebPushOutboxMessage.Create(notification.Id, clock.UtcNow.UtcDateTime));
        await context.SaveChangesAsync();
        var sender = new RecordingWebPushNotificationSender();
        IFastingPushEligibility eligibility = Substitute.For<IFastingPushEligibility>();
        var processor = new NotificationWebPushOutboxProcessor(context, context.NotificationWebPushOutbox, sender,
            MsOptions.Create(new OutboxProcessingOptions()), clock, NullLogger<NotificationWebPushOutboxProcessor>.Instance, eligibility,
            Substitute.For<IWeeklyGoalPushEligibility>());

        Assert.Equal(1, await processor.ProcessDueAsync(1));
        await eligibility.Received(1).IsCurrentAsync(user.Id, type, notification.ReferenceId, clock.UtcNow.UtcDateTime, Arg.Any<CancellationToken>());
        NotificationWebPushOutboxMessage stored = Assert.Single(context.NotificationWebPushOutbox);
        Assert.Multiple(
            () => Assert.NotNull(stored.ProcessedOnUtc),
            () => Assert.Null(stored.LastAttemptOnUtc),
            () => Assert.Equal(0, stored.AttemptCount),
            () => Assert.Empty(sender.NotificationIds));
    }

    [Fact]
    public async Task ClientTaskDueSoon_WithoutReferenceCompletesWithoutDelivery() {
        await using FoodDiaryDbContext context = CreateContext();
        var user = User.Create("legacy-task@example.test", "hash");
        var notification = Notification.Create(user.Id, NotificationTypes.ClientTaskDueSoon, "{}");
        var clock = new MutableTimeProvider();
        context.AddRange(user, notification, NotificationWebPushOutboxMessage.Create(notification.Id, clock.UtcNow.UtcDateTime));
        await context.SaveChangesAsync();
        var sender = new RecordingWebPushNotificationSender();
        var processor = new NotificationWebPushOutboxProcessor(context, context.NotificationWebPushOutbox, sender,
            MsOptions.Create(new OutboxProcessingOptions()), clock, NullLogger<NotificationWebPushOutboxProcessor>.Instance,
            Substitute.For<IFastingPushEligibility>(), Substitute.For<IWeeklyGoalPushEligibility>());

        Assert.Equal(1, await processor.ProcessDueAsync(1));
        NotificationWebPushOutboxMessage stored = Assert.Single(context.NotificationWebPushOutbox);
        Assert.NotNull(stored.ProcessedOnUtc);
        Assert.Null(stored.LastAttemptOnUtc);
        Assert.Empty(sender.NotificationIds);
    }

    [Theory]
    [InlineData(NotificationTypes.FastingCompleted)]
    [InlineData(NotificationTypes.WeeklyGoalReminder)]
    [InlineData(NotificationTypes.ClientTaskDueSoon)]
    public async Task ProcessDueAsync_ExplicitTestPushRequiresNoScheduledOccurrenceAsync(string type) {
        await using FoodDiaryDbContext context = CreateContext();
        var user = User.Create("test-notification@example.com", "hash");
        var notification = Notification.Create(user.Id, type, "{}", NotificationTestReference.Create(type));
        var clock = new MutableTimeProvider();
        context.AddRange(user, notification, NotificationWebPushOutboxMessage.Create(notification.Id, clock.UtcNow.UtcDateTime));
        await context.SaveChangesAsync();
        var sender = new RecordingWebPushNotificationSender();
        IFastingPushEligibility eligibility = Substitute.For<IFastingPushEligibility>();
        IWeeklyGoalPushEligibility weeklyGoals = Substitute.For<IWeeklyGoalPushEligibility>();
        var processor = new NotificationWebPushOutboxProcessor(context, context.NotificationWebPushOutbox, sender,
            MsOptions.Create(new OutboxProcessingOptions()), clock, NullLogger<NotificationWebPushOutboxProcessor>.Instance, eligibility, weeklyGoals);

        Assert.Equal(1, await processor.ProcessDueAsync(1));
        Assert.Equal([notification.Id], sender.NotificationIds);
        Assert.Empty(eligibility.ReceivedCalls());
        Assert.Empty(weeklyGoals.ReceivedCalls());
    }

    [Fact]
    public async Task ProcessDueAsync_WhenSendSucceeds_MarksMessageProcessed() {
        await using FoodDiaryDbContext context = CreateContext();
        Notification notification = await SeedNotificationAsync(context, "notification-outbox-success@example.com");
        context.NotificationWebPushOutbox.Add(NotificationWebPushOutboxMessage.Create(notification.Id, DateTime.UtcNow.AddMinutes(-1)));
        await context.SaveChangesAsync();
        var sender = new RecordingWebPushNotificationSender();
        var processor = new NotificationWebPushOutboxProcessor(
            context, context.NotificationWebPushOutbox,
            sender,
            MsOptions.Create(new OutboxProcessingOptions()),
            TimeProvider.System,
            NullLogger<NotificationWebPushOutboxProcessor>.Instance, Substitute.For<IFastingPushEligibility>(),
            Substitute.For<IWeeklyGoalPushEligibility>());

        int processed = await processor.ProcessDueAsync(batchSize: 10, CancellationToken.None);

        Assert.Equal(1, processed);
        Assert.Equal([notification.Id], sender.NotificationIds);
        NotificationWebPushOutboxMessage message = Assert.Single(context.NotificationWebPushOutbox);
        Assert.NotNull(message.ProcessedOnUtc);
        Assert.Null(message.LastError);
    }

    [Fact]
    public async Task ProcessDueAsync_WhenSendFails_SchedulesRetry() {
        await using FoodDiaryDbContext context = CreateContext();
        Notification notification = await SeedNotificationAsync(context, "notification-outbox-retry@example.com");
        context.NotificationWebPushOutbox.Add(NotificationWebPushOutboxMessage.Create(notification.Id, DateTime.UtcNow.AddMinutes(-1)));
        await context.SaveChangesAsync();
        var processor = new NotificationWebPushOutboxProcessor(
            context, context.NotificationWebPushOutbox,
            new ThrowingWebPushNotificationSender(),
            MsOptions.Create(new OutboxProcessingOptions()),
            TimeProvider.System,
            NullLogger<NotificationWebPushOutboxProcessor>.Instance, Substitute.For<IFastingPushEligibility>(),
            Substitute.For<IWeeklyGoalPushEligibility>());

        int processed = await processor.ProcessDueAsync(batchSize: 10, CancellationToken.None);

        Assert.Equal(0, processed);
        NotificationWebPushOutboxMessage message = Assert.Single(context.NotificationWebPushOutbox);
        Assert.Null(message.ProcessedOnUtc);
        Assert.Equal(1, message.AttemptCount);
        Assert.True(message.NextAttemptOnUtc > DateTime.UtcNow);
        Assert.Equal("Outbox dispatch failed (InvalidOperationException).", message.LastError);
    }

    [Fact]
    public async Task ProcessDueAsync_WhenMaxAttemptReached_DeadLettersMessage() {
        await using FoodDiaryDbContext context = CreateContext();
        Notification notification = await SeedNotificationAsync(context, "notification-outbox-dead-letter@example.com");
        var message = NotificationWebPushOutboxMessage.Create(notification.Id, DateTime.UtcNow.AddMinutes(-1));
        for (int i = 0; i < 9; i++) {
            message.MarkFailed("previous failure", DateTime.UtcNow.AddMinutes(-1));
        }

        context.NotificationWebPushOutbox.Add(message);
        await context.SaveChangesAsync();
        var processor = new NotificationWebPushOutboxProcessor(
            context, context.NotificationWebPushOutbox,
            new ThrowingWebPushNotificationSender(),
            MsOptions.Create(new OutboxProcessingOptions()),
            TimeProvider.System,
            NullLogger<NotificationWebPushOutboxProcessor>.Instance, Substitute.For<IFastingPushEligibility>(),
            Substitute.For<IWeeklyGoalPushEligibility>());

        int processed = await processor.ProcessDueAsync(batchSize: 10, CancellationToken.None);

        NotificationWebPushOutboxMessage stored = Assert.Single(context.NotificationWebPushOutbox);
        Assert.Multiple(
            () => Assert.Equal(0, processed),
            () => Assert.Equal(10, stored.AttemptCount),
            () => Assert.NotNull(stored.DeadLetteredOnUtc),
            () => Assert.Null(stored.LockedUntilUtc),
            () => Assert.Null(stored.LockedBy),
            () => Assert.Equal("Outbox dispatch failed (InvalidOperationException).", stored.LastError));
    }

    [Fact]
    public async Task ProcessDueAsync_WhenBatchSizeIsNotPositive_ReturnsZero() {
        await using FoodDiaryDbContext context = CreateContext();
        var processor = new NotificationWebPushOutboxProcessor(
            context, context.NotificationWebPushOutbox,
            new RecordingWebPushNotificationSender(),
            MsOptions.Create(new OutboxProcessingOptions()),
            TimeProvider.System,
            NullLogger<NotificationWebPushOutboxProcessor>.Instance, Substitute.For<IFastingPushEligibility>(),
            Substitute.For<IWeeklyGoalPushEligibility>());

        int processed = await processor.ProcessDueAsync(batchSize: 0, CancellationToken.None);

        Assert.Equal(0, processed);
    }

    [Fact]
    public void Create_WithEmptyNotificationId_Throws() {
        ArgumentException ex = Assert.Throws<ArgumentException>(() =>
            NotificationWebPushOutboxMessage.Create(NotificationId.Empty, DateTime.UtcNow));

        Assert.Equal("notificationId", ex.ParamName);
    }

    [Fact]
    public void Create_NormalizesLocalDate() {
        var localDate = new DateTime(2026, 7, 1, 12, 0, 0, DateTimeKind.Local);
        var notificationId = NotificationId.New();

        var message = NotificationWebPushOutboxMessage.Create(notificationId, localDate);

        Assert.Multiple(
            () => Assert.Equal(notificationId, message.NotificationId),
            () => Assert.Equal(DateTimeKind.Utc, message.CreatedOnUtc.Kind),
            () => Assert.Equal(message.CreatedOnUtc, message.NextAttemptOnUtc));
    }

    [Fact]
    public void MarkFailed_WithBlankError_ClearsLastError() {
        var message = NotificationWebPushOutboxMessage.Create(NotificationId.New(), DateTime.UtcNow);

        message.MarkFailed(" ", DateTime.UtcNow.AddMinutes(1));

        Assert.Multiple(
            () => Assert.Equal(1, message.AttemptCount),
            () => Assert.Null(message.LastError));
    }

    [Fact]
    public void MarkDeadLettered_ClearsLockAndStoresTrimmedError() {
        var message = NotificationWebPushOutboxMessage.Create(NotificationId.New(), DateTime.UtcNow);
        message.MarkClaimed(DateTime.UtcNow.AddMinutes(5), "worker");

        message.MarkDeadLettered("  dead-letter reason  ", DateTime.UtcNow);

        Assert.Multiple(
            () => Assert.Equal(1, message.AttemptCount),
            () => Assert.NotNull(message.DeadLetteredOnUtc),
            () => Assert.Null(message.LockedUntilUtc),
            () => Assert.Null(message.LockedBy),
            () => Assert.Equal("dead-letter reason", message.LastError));
    }

    [Fact]
    public void MarkReplayed_ClearsDeadLetterAndLockState() {
        DateTime now = DateTime.UtcNow;
        var message = NotificationWebPushOutboxMessage.Create(NotificationId.New(), now.AddMinutes(-2));
        message.MarkClaimed(now.AddMinutes(5), "worker");
        message.MarkDeadLettered("failure", now.AddMinutes(-1));

        message.MarkReplayed(now);

        Assert.Multiple(
            () => Assert.Equal(now, message.NextAttemptOnUtc),
            () => Assert.Null(message.DeadLetteredOnUtc),
            () => Assert.Null(message.LockedUntilUtc),
            () => Assert.Null(message.LockedBy),
            () => Assert.Null(message.LastError));
    }

    private static async Task<Notification> SeedNotificationAsync(FoodDiaryDbContext context, string email) {
        var user = User.Create(email, "hash");
        var notification = Notification.Create(user.Id, "info", "{}");
        context.Users.Add(user);
        context.Notifications.Add(notification);
        await context.SaveChangesAsync().ConfigureAwait(false);
        return notification;
    }

    private static FoodDiaryDbContext CreateContext() {
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N"))
            .Options;

        return new FoodDiaryDbContext(options);
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingWebPushNotificationSender : IWebPushNotificationSender {
        public List<NotificationId> NotificationIds { get; } = [];

        public Task SendAsync(Notification notification, CancellationToken cancellationToken = default) {
            NotificationIds.Add(notification.Id);
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ThrowingWebPushNotificationSender : IWebPushNotificationSender {
        public Task SendAsync(Notification notification, CancellationToken cancellationToken = default) =>
            Task.FromException(new InvalidOperationException("Simulated web-push failure."));
    }

    [ExcludeFromCodeCoverage]
    private sealed class MutableTimeProvider : TimeProvider {
        public DateTimeOffset UtcNow { get; set; } = DateTimeOffset.UtcNow;
        public override DateTimeOffset GetUtcNow() => UtcNow;
    }

    [ExcludeFromCodeCoverage]
    private sealed class InterruptedPushClient : IWebPushClientAdapter {
        public readonly TaskCompletionSource Delivered = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public readonly TaskCompletionSource Blocked = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public int DeliveredCalls;
        public int RetryCalls;

        public Task SendNotificationAsync(PushSubscription subscription, string payload, VapidDetails vapidDetails, CancellationToken cancellationToken) {
            if (subscription.Endpoint.EndsWith("/retry", StringComparison.Ordinal)) {
                if (Interlocked.Increment(ref RetryCalls) == 1) {
                    Blocked.SetResult();
                    return Task.Delay(Timeout.InfiniteTimeSpan, TimeProvider.System, cancellationToken);
                }
            } else {
                Interlocked.Increment(ref DeliveredCalls);
                Delivered.TrySetResult();
            }
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class PartiallyFailingPushClient : IWebPushClientAdapter {
        public int DeliveredCalls;
        public int RetryCalls;
        public Task SendNotificationAsync(PushSubscription subscription, string payload, VapidDetails vapidDetails, CancellationToken cancellationToken) {
            if (subscription.Endpoint.EndsWith("/retry", StringComparison.Ordinal)) {
                if (Interlocked.Increment(ref RetryCalls) == 1) {
                    throw new HttpRequestException("Temporary provider failure.");
                }
            } else {
                Interlocked.Increment(ref DeliveredCalls);
            }
            return Task.CompletedTask;
        }
    }
}
