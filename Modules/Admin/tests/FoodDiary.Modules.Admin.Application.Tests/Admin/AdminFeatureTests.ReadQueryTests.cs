using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;
using FoodDiary.Modules.ContentReports.Contracts.Queries.CountContentReports;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserAdministrationSummary;
using FoodDiary.Modules.Users.Application.Mappings;
using FoodDiary.Modules.ContentReports.Application.Abstractions.Common;
using FoodDiary.Modules.ContentReports.Contracts.Models;
using FoodDiary.Modules.ContentReports.Domain.Entities;
using FoodDiary.Modules.ContentReports.Domain.Contracts.Enums;
using FoodDiary.Modules.ContentReports.Application.Queries.GetContentReportsForAdministration;
using FoodDiary.Modules.ContentReports.Application.Queries.CountContentReports;
using FoodDiary.Testing;
using FoodDiary.Modules.Identity.Application.Email.Queries.GetEmailTemplateRevisions;
using FoodDiary.Modules.Identity.Application.Email.Queries.GetEmailTemplates;
using FoodDiary.Modules.Users.Application.Queries.GetFilteredUsersForAdministration;
using FoodDiary.Modules.Users.Application.Queries.GetUserAdministrationSummary;
using FoodDiary.Modules.Users.Application.Queries.GetUserForAdministration;
using FoodDiary.Modules.Users.Application.Queries.GetUsersForAdministration;
using FoodDiary.Modules.Ai.Application.Queries.GetAiPromptRevisions;
using FoodDiary.Modules.Ai.Application.Queries.GetAiPromptTemplates;
using FoodDiary.Modules.Ai.Application.Queries.GetAiUsageForUser;
using FoodDiary.Modules.Ai.Application.Queries.GetAiUsageSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUsers;
using FoodDiary.Modules.Admin.Application.Services;

using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminAiUsageSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminAiPrompts;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminBillingPayments;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminBillingRevenueSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminBillingSubscriptions;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminBillingWebhookEvents;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminContentReports;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminDashboardSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminEmailTemplates;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminImpersonationSessions;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxMessageDetails;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxMessages;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUser;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUserRoleAudit;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Identity.Domain.Entities.Content;
using FoodDiary.Modules.Ai.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Models;
using FluentValidation.Results;
using FoodDiary.Modules.Admin.Application.Models;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

public partial class AdminFeatureTests {

    [Fact]
    public async Task FilteredUsers_ForwardsCriteriaAndMapsModels() {
        using var cancellation = new CancellationTokenSource();
        IUserAdminReadModelRepository repository = Substitute.For<IUserAdminReadModelRepository>();
        User user = CreateUserWithRoles("filtered@example.com", []);
        var filter = new UserAdministrationFilter(Role: "Admin", EmailConfirmed: true);
        repository.GetFilteredPagedReadModelsAsync("filtered", 2, 10, UserAccountStatusFilter.All, filter, cancellation.Token)
            .Returns((new[] { user.ToAdminReadModel() }, 31));
        var handler = new GetAdminUsersQueryHandler(RequestTestSender.Create(new GetFilteredUsersForAdministrationQueryHandler(repository), new GetUserForAdministrationQueryHandler(repository), new GetUsersForAdministrationQueryHandler(repository), new GetUserAdministrationSummaryQueryHandler(repository)),
            Substitute.For<IAdminUserDiaryActivityReader>(), EmptyPremiumReader(), TimeProvider.System);
        Result<PagedResponse<AdminUserModel>> result = await handler.Handle(new GetAdminUsersQuery(2, 10, "filtered", UserAccountStatusFilter.All, filter), cancellation.Token);
        ResultAssert.Success(result);
        AdminUserModel actual = Assert.Single(result.Value.Data);
        Assert.Equal(user.Id.Value, actual.Id);
        Assert.Equal(31, result.Value.TotalItems);
        await repository.Received(1).GetFilteredPagedReadModelsAsync("filtered", 2, 10, UserAccountStatusFilter.All, filter, cancellation.Token);
    }

    [Fact]
    public async Task GetAdminBillingRevenueSummaryHandler_UsesExplicitUtcRange() {
        var repository = new RecordingAdminBillingRepository();
        var from = new DateTime(2026, 7, 1, 0, 0, 0, DateTimeKind.Local);
        var to = new DateTime(2026, 8, 1, 0, 0, 0, DateTimeKind.Local);
        var query = new GetAdminBillingRevenueSummaryQuery(from, to);
        var handler = new GetAdminBillingRevenueSummaryQueryHandler(repository);

        Result<AdminBillingRevenueSummaryReadModel> result = await handler.Handle(query, CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(from.ToUniversalTime(), result.Value.FromUtc),
            () => Assert.Equal(to.ToUniversalTime(), result.Value.ToUtc));
    }

    [Fact]
    public async Task GetAdminBillingRevenueSummaryHandler_WhenRangeIsInvalid_ReturnsValidationFailure() {
        var instant = new DateTime(2026, 8, 1, 0, 0, 0, DateTimeKind.Utc);
        var handler = new GetAdminBillingRevenueSummaryQueryHandler(
            new RecordingAdminBillingRepository());

        Result<AdminBillingRevenueSummaryReadModel> result = await handler.Handle(
            new GetAdminBillingRevenueSummaryQuery(instant, instant),
            cancellationToken: CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task GetAdminBillingRevenueSummaryQueryHandler_WhenRangeIsOmitted_UsesCurrentUtcMonth() {
        var repository = new RecordingAdminBillingRepository();
        var timeProvider = new FixedDateTimeProvider(new DateTime(2026, 8, 8, 12, 0, 0, DateTimeKind.Utc));
        var handler = new GetAdminBillingRevenueSummaryQueryHandler(repository, timeProvider);

        Result<AdminBillingRevenueSummaryReadModel> result = await handler.Handle(new GetAdminBillingRevenueSummaryQuery(FromUtc: null, ToUtc: null), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(new DateTime(2026, 8, 1, 0, 0, 0, DateTimeKind.Utc), result.Value.FromUtc),
            () => Assert.Equal(new DateTime(2026, 9, 1, 0, 0, 0, DateTimeKind.Utc), result.Value.ToUtc));
    }

    [Fact]
    public async Task GetAdminBillingPaymentsHandler_NormalizesFiltersAndReturnsPagedPayments() {
        var repository = new RecordingAdminBillingRepository();
        var payment = new AdminBillingPaymentReadModel(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "buyer@example.com",
            Guid.NewGuid(),
            "Paddle",
            "pay_123",
            "cus_123",
            "sub_123",
            "pm_123",
            "price_monthly",
            "monthly",
            "paid",
            "webhook",
            7.99m,
            "USD",
            DateTime.UtcNow.AddMonths(-1),
            DateTime.UtcNow,
            "evt_123",
            "{\"ok\":true}",
            DateTime.UtcNow,
            ModifiedOnUtc: null);
        repository.PaymentsResponse = ([payment], 41);
        var handler = new GetAdminBillingPaymentsQueryHandler(repository);

        Result<PagedResponse<AdminBillingPaymentReadModel>> result = await handler.Handle(
            new GetAdminBillingPaymentsQuery(
                Page: 0,
                Limit: 999,
                Provider: " paddle ",
                Status: " Paid ",
                Kind: " Webhook ",
                Search: " buyer@example.com ",
                FromUtc: new DateTime(2026, 4, 1),
                ToUtc: new DateTime(2026, 4, 30, 23, 59, 0, DateTimeKind.Utc)),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(payment, Assert.Single(result.Value.Data));
        Assert.Equal(1, result.Value.Page);
        Assert.Equal(20, result.Value.Limit);
        Assert.Equal(3, result.Value.TotalPages);
        Assert.Equal("Paddle", repository.LastPaymentsFilter?.Provider);
        Assert.Equal("paid", repository.LastPaymentsFilter?.Status);
        Assert.Equal("webhook", repository.LastPaymentsFilter?.Kind);
        Assert.Equal("buyer@example.com", repository.LastPaymentsFilter?.Search);
        Assert.Equal(DateTimeKind.Utc, repository.LastPaymentsFilter?.FromUtc?.Kind);
    }

    [Theory]
    [InlineData(" ", null)]
    [InlineData(" stripe ", "Stripe")]
    [InlineData(" custom-provider ", "custom-provider")]
    public async Task GetAdminBillingPaymentsHandler_NormalizesProviderFilter(string? provider, string? expectedProvider) {
        var repository = new RecordingAdminBillingRepository();
        var handler = new GetAdminBillingPaymentsQueryHandler(repository);

        Result<PagedResponse<AdminBillingPaymentReadModel>> result = await handler.Handle(
            new GetAdminBillingPaymentsQuery(1, 20, provider, Status: null, Kind: null, Search: null, FromUtc: null, ToUtc: null),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(expectedProvider, repository.LastPaymentsFilter?.Provider);
    }

    [Fact]
    public async Task GetAdminBillingSubscriptionsHandler_UsesSubscriptionRepositoryPath() {
        var repository = new RecordingAdminBillingRepository();
        var subscription = new AdminBillingSubscriptionReadModel(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "premium@example.com",
            "YooKassa",
            "customer_123",
            "payment_123",
            "pm_123",
            "price_yearly",
            "yearly",
            "active",
            DateTime.UtcNow.AddYears(-1),
            DateTime.UtcNow,
            CancelAtPeriodEnd: false,
            DateTime.UtcNow,
            "evt_123",
            DateTime.UtcNow,
            DateTime.UtcNow,
            ModifiedOnUtc: null);
        repository.SubscriptionsResponse = ([subscription], 1);
        var handler = new GetAdminBillingSubscriptionsQueryHandler(repository);

        Result<PagedResponse<AdminBillingSubscriptionReadModel>> result = await handler.Handle(
            new GetAdminBillingSubscriptionsQuery(1, 20, "yookassa", "Active", Search: null, FromUtc: null, ToUtc: null),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(subscription, Assert.Single(result.Value.Data));
        Assert.Equal("YooKassa", repository.LastSubscriptionsFilter?.Provider);
        Assert.Equal("active", repository.LastSubscriptionsFilter?.Status);
    }

    [Fact]
    public async Task GetAdminBillingWebhookEventsHandler_UsesWebhookRepositoryPath() {
        var repository = new RecordingAdminBillingRepository();
        var webhookEvent = new AdminBillingWebhookEventReadModel(
            Guid.NewGuid(),
            "Paddle",
            "evt_123",
            "transaction.completed",
            "pay_123",
            "processed",
            DateTime.UtcNow,
            "{\"event_id\":\"evt_123\"}",
            ErrorMessage: null,
            DateTime.UtcNow,
            ModifiedOnUtc: null);
        repository.WebhookEventsResponse = ([webhookEvent], 1);
        var handler = new GetAdminBillingWebhookEventsQueryHandler(repository);

        Result<PagedResponse<AdminBillingWebhookEventReadModel>> result = await handler.Handle(
            new GetAdminBillingWebhookEventsQuery(1, 20, "paddle", "Processed", "evt_123", FromUtc: null, ToUtc: null),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(webhookEvent, Assert.Single(result.Value.Data));
        Assert.Equal("Paddle", repository.LastWebhookEventsFilter?.Provider);
        Assert.Equal("processed", repository.LastWebhookEventsFilter?.Status);
        Assert.Equal("evt_123", repository.LastWebhookEventsFilter?.Search);
    }

    [Fact]
    public async Task GetAdminUserRoleAudit_UsesInclusiveUserLookup() {
        User user = CreateUserWithRoles("admin-read-exists@example.com", [RoleNames.Admin]);
        IUserAdminReadModelRepository repository = Substitute.For<IUserAdminReadModelRepository>();
        repository.GetByIdIncludingDeletedReadModelAsync(user.Id, Arg.Any<CancellationToken>())
            .Returns(user.ToAdminReadModel());
        var handler = new GetAdminUserRoleAuditQueryHandler(RequestTestSender.Create(new GetFilteredUsersForAdministrationQueryHandler(repository), new GetUserForAdministrationQueryHandler(repository), new GetUsersForAdministrationQueryHandler(repository), new GetUserAdministrationSummaryQueryHandler(repository)), new RecordingUserRoleAuditRepository());
        Result<IReadOnlyList<AdminUserRoleAuditEventReadModel>> result = await handler.Handle(new GetAdminUserRoleAuditQuery(user.Id.Value, 10), CancellationToken.None);
        ResultAssert.Success(result);
        await repository.Received(1).GetByIdIncludingDeletedReadModelAsync(user.Id, CancellationToken.None);
    }

    [Fact]
    public async Task GetAdminAiPromptsQueryHandler_ReturnsTemplates() {
        var template = AiPromptTemplate.Create("meal_summary", "en", "Prompt text", isActive: true);
        GetAdminAiPromptsQueryHandler handler = new(RequestTestSender.Create(new GetAiPromptRevisionsQueryHandler(new InMemoryAiPromptTemplateRepository(template)), new GetAiUsageForUserQueryHandler(Substitute.For<IAiUsageQuery>()), new GetAiUsageSummaryQueryHandler(Substitute.For<IAiUsageQuery>()), new GetAiPromptTemplatesQueryHandler(new InMemoryAiPromptTemplateRepository(template))));

        Result<IReadOnlyList<AdminAiPromptModel>> result = await handler.Handle(new GetAdminAiPromptsQuery(), CancellationToken.None);

        ResultAssert.Success(result);
        AdminAiPromptModel model = Assert.Single(result.Value);
        Assert.Equal(template.Id.Value, model.Id);
        Assert.Equal("meal_summary", model.Key);
        Assert.Equal("en", model.Locale);
        Assert.Equal("Prompt text", model.PromptText);
        Assert.Equal(1, model.Version);
        Assert.True(model.IsActive);
    }

    [Fact]
    public async Task GetAdminAiUsageSummaryQueryValidator_WithInvalidRange_Fails() {
        var validator = new GetAdminAiUsageSummaryQueryValidator();

        ValidationResult result = await validator.ValidateAsync(
            new GetAdminAiUsageSummaryQuery(
                From: new DateOnly(2026, 2, 10),
                To: new DateOnly(2026, 2, 1)));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.ErrorMessage.Contains("From", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task GetAdminAiUsageSummaryQueryValidator_WithValidRange_Passes() {
        var validator = new GetAdminAiUsageSummaryQueryValidator();

        ValidationResult result = await validator.ValidateAsync(
            new GetAdminAiUsageSummaryQuery(
                From: new DateOnly(2026, 2, 1),
                To: new DateOnly(2026, 2, 10)));

        Assert.True(result.IsValid);
    }

    [Fact]
    public async Task GetAdminAiUsageSummaryQueryHandler_WithInvertedRange_ReturnsValidationFailure() {
        var repository = new RecordingAiUsageRepository();
        var handler = new GetAdminAiUsageSummaryQueryHandler(
            RequestTestSender.Create(new GetAiPromptRevisionsQueryHandler(Substitute.For<IAiPromptTemplateReadModelRepository>()), new GetAiUsageForUserQueryHandler(repository), new GetAiUsageSummaryQueryHandler(repository), new GetAiPromptTemplatesQueryHandler(Substitute.For<IAiPromptTemplateReadModelRepository>())),
            new FixedDateTimeProvider(new DateTime(2026, 3, 26, 10, 0, 0, DateTimeKind.Utc)));

        Result<AdminAiUsageSummaryModel> result = await handler.Handle(
            new GetAdminAiUsageSummaryQuery(new DateOnly(2026, 4, 1), new DateOnly(2026, 3, 1)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Equal(default, repository.LastFromUtc);
        Assert.Equal(default, repository.LastToUtc);
    }

    [Fact]
    public async Task GetAdminAiUsageSummaryQueryHandler_UsesDateTimeProviderForDefaultRange() {
        var dateTimeProvider = new FixedDateTimeProvider(new DateTime(2026, 3, 26, 10, 0, 0, DateTimeKind.Utc));
        var aiUsageRepository = new RecordingAiUsageRepository();
        var handler = new GetAdminAiUsageSummaryQueryHandler(
            RequestTestSender.Create(new GetAiPromptRevisionsQueryHandler(Substitute.For<IAiPromptTemplateReadModelRepository>()), new GetAiUsageForUserQueryHandler(aiUsageRepository), new GetAiUsageSummaryQueryHandler(aiUsageRepository), new GetAiPromptTemplatesQueryHandler(Substitute.For<IAiPromptTemplateReadModelRepository>())),
            dateTimeProvider);

        Result<AdminAiUsageSummaryModel> result = await handler.Handle(new GetAdminAiUsageSummaryQuery(From: null, To: null), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(new DateTime(2026, 2, 25, 0, 0, 0, DateTimeKind.Utc), aiUsageRepository.LastFromUtc);
        Assert.Equal(new DateTime(2026, 3, 27, 0, 0, 0, DateTimeKind.Utc), aiUsageRepository.LastToUtc);
    }

    [Fact]
    public async Task GetAdminAiUsageSummaryQueryHandler_MapsDailyBreakdownAndUserSummaries() {
        var userId = UserId.New();
        var summary = new AiUsageSummary(
            TotalTokens: 100,
            InputTokens: 40,
            OutputTokens: 60,
            ByDay: [new AiUsageDailySummary(new DateOnly(2026, 3, 26), 10, 4, 6)],
            ByOperation: [new AiUsageBreakdown("vision", 20, 8, 12)],
            ByModel: [new AiUsageBreakdown("gpt-test", 30, 12, 18)],
            ByUser: [new AiUsageUserSummary(userId, "user@example.com", 40, 16, 24)]);
        var handler = new GetAdminAiUsageSummaryQueryHandler(
            RequestTestSender.Create(new GetAiPromptRevisionsQueryHandler(Substitute.For<IAiPromptTemplateReadModelRepository>()), new GetAiUsageForUserQueryHandler(new RecordingAiUsageRepository(summary)), new GetAiUsageSummaryQueryHandler(new RecordingAiUsageRepository(summary)), new GetAiPromptTemplatesQueryHandler(Substitute.For<IAiPromptTemplateReadModelRepository>())),
            new FixedDateTimeProvider(new DateTime(2026, 3, 26, 10, 0, 0, DateTimeKind.Utc)));

        Result<AdminAiUsageSummaryModel> result = await handler.Handle(
            new GetAdminAiUsageSummaryQuery(new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31)),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(100, result.Value.TotalTokens);
        AdminAiUsageDailyModel daily = Assert.Single(result.Value.ByDay);
        Assert.Equal(new DateOnly(2026, 3, 26), daily.Date);
        Assert.Equal(10, daily.TotalTokens);
        Assert.Equal("vision", Assert.Single(result.Value.ByOperation).Key);
        Assert.Equal("gpt-test", Assert.Single(result.Value.ByModel).Key);
        AdminAiUsageUserModel user = Assert.Single(result.Value.ByUser);
        Assert.Equal(userId.Value, user.Id);
        Assert.Equal("user@example.com", user.Email);
    }

    [Fact]
    public async Task GetAdminUserQueryHandler_WithEmptyUserId_ReturnsValidationFailure() {
        User user = CreateUserWithRoles("admin@example.com", [RoleNames.Admin]);
        var handler = new GetAdminUserQueryHandler(new InMemoryUserRepository(user, [RoleNames.Admin]),
            Substitute.For<IAdminUserDiaryActivityReader>(), EmptyPremiumReader(), TimeProvider.System);

        Result<AdminUserModel> result = await handler.Handle(new GetAdminUserQuery(Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task GetAdminUserQueryHandler_WhenUserMissing_ReturnsNotFound() {
        User user = CreateUserWithRoles("admin@example.com", [RoleNames.Admin]);
        var handler = new GetAdminUserQueryHandler(new InMemoryUserRepository(user, [RoleNames.Admin]),
            Substitute.For<IAdminUserDiaryActivityReader>(), EmptyPremiumReader(), TimeProvider.System);

        Result<AdminUserModel> result = await handler.Handle(new GetAdminUserQuery(Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("User.NotFound", result.Error.Code);
    }

    [Fact]
    public async Task GetAdminUserQueryHandler_WithExistingUser_ReturnsAdminModel() {
        User user = CreateUserWithRoles("admin@example.com", [RoleNames.Admin]);
        var recordedDate = new DateTime(2026, 10, 5, 0, 0, 0, DateTimeKind.Utc);
        var repository = new InMemoryUserRepository(user, [RoleNames.Admin]) {
            LatestWeight = new WeightEntryModel(Guid.NewGuid(), user.Id.Value, recordedDate, 78.4),
        };
        IAdminUserDiaryActivityReader diaryReader = Substitute.For<IAdminUserDiaryActivityReader>();
        var diaryActivity = new AdminUserDiaryActivity(3, 2, recordedDate);
        diaryReader.GetAsync(user.Id, CancellationToken.None).Returns(diaryActivity);
        var handler = new GetAdminUserQueryHandler(repository, diaryReader, EmptyPremiumReader(), TimeProvider.System);

        Result<AdminUserModel> result = await handler.Handle(new GetAdminUserQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(user.Id.Value, result.Value.Id);
        Assert.Equal("admin@example.com", result.Value.Email);
        Assert.Equal(78.4, result.Value.LatestWeightKg);
        Assert.Equal(recordedDate, result.Value.LatestWeightDate);
        Assert.Equal(diaryActivity, result.Value.DiaryActivity);
        Assert.Contains(RoleNames.Admin, result.Value.Roles, StringComparer.Ordinal);
    }

    private static IAdminUserPremiumAccessReader EmptyPremiumReader() {
        IAdminUserPremiumAccessReader reader = Substitute.For<IAdminUserPremiumAccessReader>();
        reader.GetByUserIdsAsync(Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<UserId, AdminUserPremiumAccessReadModel>());
        return reader;
    }

    [Fact]
    public async Task GetAdminMailInboxMessagesQueryHandler_ReturnsReaderMessages() {
        var message = new AdminMailInboxMessageSummaryModel(
            Guid.NewGuid(),
            "sender@example.com",
            ["recipient@example.com"],
            "Subject",
            "general",
            "Received",
            ReadAtUtc: null,
            DateTimeOffset.UtcNow);
        var reader = new RecordingAdminMailInboxReader { Messages = [message] };
        var handler = new GetAdminMailInboxMessagesQueryHandler(reader);

        Result<IReadOnlyList<AdminMailInboxMessageSummaryModel>> result = await handler.Handle(new GetAdminMailInboxMessagesQuery(25), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(message, Assert.Single(result.Value));
        Assert.Equal(25, reader.LastLimit);
    }

    [Fact]
    public async Task GetAdminMailInboxMessageDetailsQueryHandler_WhenMessageMissing_ReturnsNotFound() {
        var messageId = Guid.NewGuid();
        var handler = new GetAdminMailInboxMessageDetailsQueryHandler(new RecordingAdminMailInboxReader());

        Result<AdminMailInboxMessageDetailsModel> result = await handler.Handle(new GetAdminMailInboxMessageDetailsQuery(messageId), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("MailInbox.MessageNotFound", result.Error.Code);
    }

    [Fact]
    public async Task GetAdminMailInboxMessageDetailsQueryHandler_WithExistingMessage_ReturnsDetails() {
        var message = new AdminMailInboxMessageDetailsModel(
            Guid.NewGuid(),
            "mail-message-id",
            "sender@example.com",
            ["recipient@example.com"],
            "Subject",
            "Text",
            "<p>Text</p>",
            "raw",
            "general",
            "Received",
            ReadAtUtc: null,
            DateTimeOffset.UtcNow,
            ContentPurgedAtUtc: null);
        var reader = new RecordingAdminMailInboxReader { Message = message };
        var handler = new GetAdminMailInboxMessageDetailsQueryHandler(reader);

        Result<AdminMailInboxMessageDetailsModel> result = await handler.Handle(new GetAdminMailInboxMessageDetailsQuery(message.Id), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(message, result.Value);
        Assert.Equal(message.Id, reader.LastMessageId);
    }

    [Fact]
    public async Task GetAdminDashboardSummaryQueryHandler_ReturnsSummaryWithPendingReports() {
        User recentUser = CreateUserWithRoles("recent@example.com", [RoleNames.Premium]);
        var userRepository = new SummaryUserRepository((12, 10, 3, 1, [recentUser]));
        var contentReportRepository = new CountingContentReportRepository(4);
        var handler = new GetAdminDashboardSummaryQueryHandler(new AdminDashboardReadService(
RequestTestSender.Route((userRepository, [typeof(GetUserAdministrationSummaryQuery)]), (RequestTestSender.Create(new GetContentReportsForAdministrationQueryHandler(contentReportRepository), new CountContentReportsQueryHandler(contentReportRepository)), [typeof(CountContentReportsQuery)]))));

        Result<AdminDashboardSummaryModel> result = await handler.Handle(new GetAdminDashboardSummaryQuery(2), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(12, result.Value.TotalUsers);
        Assert.Equal(10, result.Value.ActiveUsers);
        Assert.Equal(3, result.Value.PremiumUsers);
        Assert.Equal(1, result.Value.DeletedUsers);
        Assert.Equal(4, result.Value.PendingReportsCount);
        Assert.Equal("recent@example.com", Assert.Single(result.Value.RecentUsers).Email);
        Assert.Equal(2, userRepository.LastRecentLimit);
    }

    [Fact]
    public async Task GetAdminContentReportsQueryHandler_NormalizesPagingAndMapsReports() {
        var report = ContentReport.Create(
            UserId.New(),
            ReportTargetType.Recipe,
            Guid.NewGuid(),
            "Incorrect content");
        report.MarkDismissed(UserId.New(), "  resolved  ");
        var repository = new CountingContentReportRepository(0, [report]);
        GetAdminContentReportsQueryHandler handler = new(RequestTestSender.Create(new GetContentReportsForAdministrationQueryHandler(repository), new CountContentReportsQueryHandler(repository)));

        Result<PagedResponse<AdminContentReportModel>> result = await handler.Handle(new GetAdminContentReportsQuery("dismissed", 0, 0), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(1, result.Value.Page);
        Assert.Equal(1, result.Value.Limit);
        Assert.Equal(ReportStatus.Dismissed, repository.LastStatus);
        AdminContentReportModel model = Assert.Single(result.Value.Data);
        Assert.Equal(report.Id.Value, model.Id);
        Assert.Equal(nameof(ReportStatus.Dismissed), model.Status);
        Assert.Equal("resolved", model.AdminNote);
    }

    [Fact]
    public async Task GetAdminContentReportsQueryHandler_WithExtremePaging_BoundsLimitAndPreventsOffsetOverflow() {
        var repository = new CountingContentReportRepository(0);
        GetAdminContentReportsQueryHandler handler = new(RequestTestSender.Create(new GetContentReportsForAdministrationQueryHandler(repository), new CountContentReportsQueryHandler(repository)));

        Result<PagedResponse<AdminContentReportModel>> result = await handler.Handle(
            new GetAdminContentReportsQuery(Status: null, int.MaxValue, int.MaxValue),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(100, repository.LastLimit),
            () => Assert.Equal(10_000, repository.LastPage),
            () => Assert.Equal(repository.LastLimit, result.Value.Limit),
            () => Assert.Equal(repository.LastPage, result.Value.Page));
    }

    [Fact]
    public async Task GetAdminEmailTemplatesQueryHandler_ReturnsTemplates() {
        var template = EmailTemplate.Create(
            "verify_email",
            "en",
            "Subject",
            "<b>Body</b>",
            "Body",
            isActive: true);
        var repository = new InMemoryEmailTemplateRepository(template);
        GetAdminEmailTemplatesQueryHandler handler = new(RequestTestSender.Create(
            new GetEmailTemplateRevisionsQueryHandler(repository),
            new GetEmailTemplatesQueryHandler(repository),
            new GetEmailTemplatePageQueryHandler(repository)));

        Result<IReadOnlyList<AdminEmailTemplateModel>> result = await handler.Handle(new GetAdminEmailTemplatesQuery(), CancellationToken.None);

        ResultAssert.Success(result);
        AdminEmailTemplateModel model = Assert.Single(result.Value);
        Assert.Equal(template.Id, model.Id);
        Assert.Equal("verify_email", model.Key);
        Assert.Equal("Subject", model.Subject);
        Assert.True(model.IsActive);
    }

    [Fact]
    public async Task GetAdminImpersonationSessionsQueryHandler_NormalizesPagingAndReturnsPagedResponse() {
        var session = new AdminImpersonationSessionReadModel(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "admin@example.com",
            Guid.NewGuid(),
            "target@example.com",
            "Support",
            "127.0.0.1",
            "Test",
            DateTime.UtcNow);
        var repository = new RecordingImpersonationSessionRepository {
            PagedResponse = ([session], 45),
        };
        var handler = new GetAdminImpersonationSessionsQueryHandler(repository);

        Result<PagedResponse<AdminImpersonationSessionReadModel>> result = await handler.Handle(new GetAdminImpersonationSessionsQuery(0, 999, " target "), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(session, Assert.Single(result.Value.Data));
        Assert.Equal(1, result.Value.Page);
        Assert.Equal(20, result.Value.Limit);
        Assert.Equal(3, result.Value.TotalPages);
        Assert.Equal(" target ", repository.LastSearch);
    }

    [Fact]
    public async Task GetAdminUserRoleAuditQueryHandler_WithEmptyUserId_ReturnsValidationFailure() {
        var handler = new GetAdminUserRoleAuditQueryHandler(new InMemoryUserRepository(CreateUserWithRoles("admin@example.com", []), []),
            new RecordingUserRoleAuditRepository());

        Result<IReadOnlyList<AdminUserRoleAuditEventReadModel>> result = await handler.Handle(new GetAdminUserRoleAuditQuery(Guid.Empty, 10), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task GetAdminUserRoleAuditQueryHandler_WhenUserMissing_ReturnsNotFound() {
        var handler = new GetAdminUserRoleAuditQueryHandler(new InMemoryUserRepository(CreateUserWithRoles("admin@example.com", []), []),
            new RecordingUserRoleAuditRepository());

        Result<IReadOnlyList<AdminUserRoleAuditEventReadModel>> result = await handler.Handle(new GetAdminUserRoleAuditQuery(Guid.NewGuid(), 10), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("User.NotFound", result.Error.Code);
    }

    [Fact]
    public async Task GetAdminUserRoleAuditQueryHandler_WithExistingUser_ClampsLimitAndReturnsEvents() {
        User user = CreateUserWithRoles("role-audit@example.com", [RoleNames.Admin]);
        var auditEvent = new AdminUserRoleAuditEventReadModel(
            Guid.NewGuid(),
            user.Id.Value,
            RoleNames.Admin,
            UserRoleAuditAction.Added.ToString(),
            ActorUserId: null,
            ActorEmail: null,
            "test",
            DateTime.UtcNow);
        var repository = new RecordingUserRoleAuditRepository([auditEvent]);
        var handler = new GetAdminUserRoleAuditQueryHandler(new InMemoryUserRepository(user, [RoleNames.Admin]),
            repository);

        Result<IReadOnlyList<AdminUserRoleAuditEventReadModel>> result = await handler.Handle(new GetAdminUserRoleAuditQuery(user.Id.Value, 999), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(auditEvent, Assert.Single(result.Value));
        Assert.Equal(50, repository.LastLimit);
    }

    [ExcludeFromCodeCoverage]
    private sealed class CountingContentReportRepository(int pendingCount, IReadOnlyList<ContentReport>? reports = null) : IContentReportReadModelRepository {
        public ReportStatus? LastStatus { get; private set; }
        public int LastPage { get; private set; }
        public int LastLimit { get; private set; }

        public Task<int> CountByStatusAsync(ReportStatus status, CancellationToken cancellationToken = default) =>
            Task.FromResult(status == ReportStatus.Pending ? pendingCount : 0);

        public Task<(IReadOnlyList<ContentReportAdminReadModel> Items, int Total)> GetPagedAdminReadModelsAsync(
            ReportStatus? status, int page, int limit, CancellationToken cancellationToken = default, ContentReportAdminFilter? filter = null) {
            LastStatus = status;
            LastPage = page;
            LastLimit = limit;
            IReadOnlyList<ContentReportAdminReadModel> models = [.. (reports ?? []).Select(static report => new ContentReportAdminReadModel(
                report.Id.Value, report.UserId.Value, report.TargetType.ToString(), report.TargetId, report.Reason,
                report.Status.ToString(), report.AdminNote, report.CreatedOnUtc, report.ReviewedAtUtc))];
            return Task.FromResult((models, models.Count));
        }
    }
}
