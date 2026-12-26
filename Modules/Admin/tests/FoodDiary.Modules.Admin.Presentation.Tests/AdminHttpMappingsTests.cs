using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Fasting.Contracts.Telemetry.Models;
using FoodDiary.Modules.Admin.Presentation.Mappings;
using FoodDiary.Modules.Admin.Presentation.Requests;
using FoodDiary.Presentation.Api.Requests;
using FoodDiary.Modules.Admin.Application.Commands.UpdateAdminUser;
using FoodDiary.Modules.Admin.Application.Commands.SetAdminUserPassword;
using FoodDiary.Modules.Admin.Application.Commands.UpsertAdminEmailTemplate;
using FoodDiary.Modules.Admin.Application.Commands.SendAdminEmailTemplateTest;
using FoodDiary.Modules.Admin.Application.Commands.UpsertAdminAiPrompt;
using FoodDiary.Modules.Admin.Application.Commands.StartAdminImpersonation;
using FoodDiary.Modules.Admin.Application.Commands.ReviewContentReport;
using FoodDiary.Modules.Admin.Application.Commands.DismissContentReport;
using FoodDiary.Modules.Admin.Application.Commands.CreateAdminLesson;
using FoodDiary.Modules.Admin.Application.Commands.UpdateAdminLesson;
using FoodDiary.Modules.Admin.Application.Commands.DeleteAdminLesson;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUsers;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUserLoginEvents;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUserLoginSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminAiUsageSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminBillingSubscriptions;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminBillingPayments;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminBillingRevenueSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminBillingWebhookEvents;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminDashboardSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminImpersonationSessions;
using FoodDiary.Modules.Admin.Application.Commands.ImportAdminLessons;
using FoodDiary.Modules.Admin.Presentation.Responses;

namespace FoodDiary.Modules.Admin.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class AdminHttpMappingsTests {
    [Fact]
    public void AdminUserUpdateHttpRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var actorUserId = Guid.NewGuid();
        var request = new AdminUserUpdateHttpRequest(
            IsActive: false,
            IsEmailConfirmed: true,
            Roles: ["Admin", "User"],
            Language: "ru",
            AiInputTokenLimit: 1000,
            AiOutputTokenLimit: 2000);

        UpdateAdminUserCommand command = request.ToCommand(userId, actorUserId);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.False(command.IsActive),
            () => Assert.True(command.IsEmailConfirmed),
            () => Assert.Equal(["Admin", "User"], command.Roles),
            () => Assert.Equal("ru", command.Language),
            () => Assert.Equal(1000, command.AiInputTokenLimit),
            () => Assert.Equal(2000, command.AiOutputTokenLimit),
            () => Assert.Equal(actorUserId, command.ActorUserId));
    }

    [Fact]
    public void AdminUserUpdateHttpRequest_ToCommand_WithNullRoles_PreservesNull() {
        var request = new AdminUserUpdateHttpRequest(
            IsActive: null,
            IsEmailConfirmed: null,
            Roles: null,
            Language: null,
            AiInputTokenLimit: null,
            AiOutputTokenLimit: null);

        UpdateAdminUserCommand command = request.ToCommand(Guid.NewGuid(), Guid.NewGuid());

        Assert.Null(command.Roles);
    }

    [Fact]
    public void AdminUserUpdateHttpRequest_ToCommand_WithEmptyRoles_PreservesExplicitClear() {
        var request = new AdminUserUpdateHttpRequest(
            IsActive: null,
            IsEmailConfirmed: null,
            Roles: [],
            Language: null,
            AiInputTokenLimit: null,
            AiOutputTokenLimit: null);

        UpdateAdminUserCommand command = request.ToCommand(Guid.NewGuid(), Guid.NewGuid());

        Assert.NotNull(command.Roles);
        Assert.Empty(command.Roles);
    }

    [Fact]
    public void AdminUserSetPasswordHttpRequest_ToCommand_MapsUserIdAndPassword() {
        var userId = Guid.NewGuid();
        var actorUserId = Guid.NewGuid();
        var request = new AdminUserSetPasswordHttpRequest("NewPassword123!");

        SetAdminUserPasswordCommand command = request.ToCommand(userId, actorUserId);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(actorUserId, command.ActorUserId),
            () => Assert.Equal("NewPassword123!", command.NewPassword));
    }

    [Fact]
    public void AdminEmailTemplateUpsertHttpRequest_ToCommand_MapsAllFields() {
        var request = new AdminEmailTemplateUpsertHttpRequest(
            Subject: "Welcome",
            HtmlBody: "<p>Hello</p>",
            TextBody: "Hello",
            IsActive: true);

        UpsertAdminEmailTemplateCommand command = request.ToCommand("welcome", "en");

        Assert.Multiple(
            () => Assert.Equal("welcome", command.Key),
            () => Assert.Equal("en", command.Locale),
            () => Assert.Equal("Welcome", command.Subject),
            () => Assert.Equal("<p>Hello</p>", command.HtmlBody),
            () => Assert.Equal("Hello", command.TextBody),
            () => Assert.True(command.IsActive));
    }

    [Fact]
    public void AdminEmailTemplateTestHttpRequest_ToCommand_MapsAllFields() {
        var request = new AdminEmailTemplateTestHttpRequest(
            ToEmail: "user@example.com",
            Key: "welcome",
            Subject: "Welcome",
            HtmlBody: "<p>Hello</p>",
            TextBody: "Hello");

        SendAdminEmailTemplateTestCommand command = request.ToCommand();

        Assert.Multiple(
            () => Assert.Equal(request.ToEmail, command.ToEmail),
            () => Assert.Equal(request.Key, command.Key),
            () => Assert.Equal(request.Subject, command.Subject),
            () => Assert.Equal(request.HtmlBody, command.HtmlBody),
            () => Assert.Equal(request.TextBody, command.TextBody));
    }

    [Fact]
    public void AdminAiPromptUpsertHttpRequest_ToCommand_MapsAllFields() {
        var request = new AdminAiPromptUpsertHttpRequest("Prompt text", IsActive: true, ExpectedRevision: "revision");

        UpsertAdminAiPromptCommand command = request.ToCommand("meal-analysis", "ru");

        Assert.Multiple(
            () => Assert.Equal("meal-analysis", command.Key),
            () => Assert.Equal("ru", command.Locale),
            () => Assert.Equal("Prompt text", command.PromptText),
            () => Assert.Equal("revision", command.ExpectedRevision),
            () => Assert.True(command.IsActive));
    }

    [Fact]
    public void AdminImpersonationStartHttpRequest_ToCommand_MapsContext() {
        var actorUserId = Guid.NewGuid();
        var actorSessionId = Guid.NewGuid();
        var targetUserId = Guid.NewGuid();
        var request = new AdminImpersonationStartHttpRequest("Support case");

        StartAdminImpersonationCommand command = request.ToCommand(actorUserId, targetUserId, "203.0.113.1", "Agent/1.0", actorSessionId);

        Assert.Multiple(
            () => Assert.Equal(actorUserId, command.ActorUserId),
            () => Assert.Equal(actorSessionId, command.ActorSessionId),
            () => Assert.Equal(targetUserId, command.TargetUserId),
            () => Assert.Equal("Support case", command.Reason),
            () => Assert.Equal("203.0.113.1", command.ActorIpAddress),
            () => Assert.Equal("Agent/1.0", command.ActorUserAgent));
    }

    [Fact]
    public void AdminReportActionHttpRequest_ToCommands_MapReportIdAndNote() {
        var reportId = Guid.NewGuid();
        var reviewerUserId = Guid.NewGuid();
        var request = new AdminReportActionHttpRequest("Reviewed");

        ReviewContentReportCommand review = request.ToReviewCommand(reportId, reviewerUserId);
        DismissContentReportCommand dismiss = request.ToDismissCommand(reportId, reviewerUserId);

        Assert.Multiple(
            () => Assert.Equal(reportId, review.ReportId),
            () => Assert.Equal(reviewerUserId, review.ReviewerUserId),
            () => Assert.Equal("Reviewed", review.AdminNote),
            () => Assert.Equal(reportId, dismiss.ReportId),
            () => Assert.Equal(reviewerUserId, dismiss.ReviewerUserId),
            () => Assert.Equal("Reviewed", dismiss.AdminNote));
    }

    [Fact]
    public void AdminLessonRequests_ToCommands_MapAllFields() {
        var lessonId = Guid.NewGuid();
        var create = new AdminLessonCreateHttpRequest(
            "Title", "Content", "Summary", "en", "nutrition", "beginner", 4, 10, CategoryLabel: "Food");
        var update = new AdminLessonUpdateHttpRequest(
            "Updated", "Updated content", Summary: null, "ru", "fasting", "advanced", 6, 20, CategoryIcon: "clock");

        CreateAdminLessonCommand createCommand = create.ToCreateCommand();
        UpdateAdminLessonCommand updateCommand = update.ToUpdateCommand(lessonId);
        DeleteAdminLessonCommand deleteCommand = lessonId.ToDeleteCommand();

        Assert.Multiple(
            () => Assert.Equal("Title", createCommand.Title),
            () => Assert.Equal("Content", createCommand.Content),
            () => Assert.Equal("Summary", createCommand.Summary),
            () => Assert.Equal("en", createCommand.Locale),
            () => Assert.Equal("nutrition", createCommand.Category),
            () => Assert.Equal("Food", createCommand.CategoryLabel),
            () => Assert.Equal("clock", updateCommand.CategoryIcon),
            () => Assert.Equal("beginner", createCommand.Difficulty),
            () => Assert.Equal(4, createCommand.EstimatedReadMinutes),
            () => Assert.Equal(10, createCommand.SortOrder),
            () => Assert.Equal(lessonId, updateCommand.Id),
            () => Assert.Equal("Updated", updateCommand.Title),
            () => Assert.Null(updateCommand.Summary),
            () => Assert.Equal("ru", updateCommand.Locale),
            () => Assert.Equal(lessonId, deleteCommand.Id));
    }

    [Fact]
    public void GetAdminUsersHttpQuery_ToQuery_ParsesExplicitStatusCaseInsensitive() {
        var httpQuery = new GetAdminUsersHttpQuery(
            Page: 2,
            Limit: 30,
            Search: "alex",
            Status: "deleted",
            IncludeDeleted: false);

        GetAdminUsersQuery query = httpQuery.ToQuery();

        Assert.Multiple(
            () => Assert.Equal(2, query.Page),
            () => Assert.Equal(30, query.Limit),
            () => Assert.Equal("alex", query.Search),
            () => Assert.Equal(UserAccountStatusFilter.Deleted, query.Status));
    }

    [Fact]
    public void GetAdminUsersHttpQuery_ToQuery_FallsBackToIncludeDeletedFlag() {
        var includeDeletedQuery = new GetAdminUsersHttpQuery(IncludeDeleted: true);
        var activeOnlyQuery = new GetAdminUsersHttpQuery(IncludeDeleted: false);

        Assert.Equal(UserAccountStatusFilter.All, includeDeletedQuery.ToQuery().Status);
        Assert.Equal(UserAccountStatusFilter.Active, activeOnlyQuery.ToQuery().Status);
    }

    [Fact]
    public void GetAdminUsersHttpQuery_ToQuery_PreservesCandidateFilter() {
        GetAdminUsersQuery query = new GetAdminUsersHttpQuery(FeedbackCandidatesOnly: true).ToQuery();

        Assert.True(query.FeedbackCandidatesOnly);
    }

    [Theory]
    [InlineData("EMAIL-ASC", UserAdministrationSort.EmailAscending)]
    [InlineData("email-desc", UserAdministrationSort.EmailDescending)]
    [InlineData("registered-asc", UserAdministrationSort.RegisteredAscending)]
    [InlineData("registered-desc", UserAdministrationSort.RegisteredDescending)]
    [InlineData("last-login-asc", UserAdministrationSort.LastLoginAscending)]
    [InlineData("last-login-desc", UserAdministrationSort.LastLoginDescending)]
    [InlineData("last-active-asc", UserAdministrationSort.LastActiveAscending)]
    [InlineData("last-active-desc", UserAdministrationSort.LastActiveDescending)]
    public void GetAdminUsersHttpQuery_ToQuery_MapsSortWithTheExistingFilters(string sort, UserAdministrationSort expected) {
        GetAdminUsersQuery query = new GetAdminUsersHttpQuery(Status: "all", Role: "Support", Sort: sort).ToQuery();
        UserAdministrationFilter filter = Assert.IsType<UserAdministrationFilter>(query.Filter);

        Assert.Multiple(
            () => Assert.Equal(expected, filter.Sort),
            () => Assert.Equal("Support", filter.Role),
            () => Assert.Equal(UserAccountStatusFilter.All, query.Status));
    }

    [Fact]
    public void AdminUser_ToHttpResponse_MapsOptionalDiaryActivity() {
        var lastAdded = new DateTime(2032, 1, 20, 12, 0, 0, DateTimeKind.Utc);
        AdminUserModel user = CreateUser(Guid.NewGuid(), lastAdded.AddDays(-1));
        AdminUserModel detailedUser = user with { DiaryActivity = new AdminUserDiaryActivity(3, 2, lastAdded) };

        Assert.Null(user.ToHttpResponse().DiaryActivity);
        var expectedActivity = new AdminUserDiaryActivityHttpResponse(3, 2, lastAdded);
        Assert.Equal(expectedActivity, detailedUser.ToHttpResponse().DiaryActivity);
    }

    [Fact]
    public void AdminQueryMappings_MapSimpleQueries() {
        var userId = Guid.NewGuid();
        var messageId = Guid.NewGuid();
        DateTime from = DateTime.UtcNow.AddDays(-1);
        DateTime to = DateTime.UtcNow;
        var fromDate = new DateOnly(2026, 4, 1);
        var toDate = new DateOnly(2026, 4, 30);

        var collectionPage = new OffsetPaginationHttpQuery();
        Assert.NotNull(collectionPage.ToEmailTemplatesQuery());
        Assert.NotNull(collectionPage.ToAiPromptsQuery());
        Assert.NotNull(collectionPage.ToLessonsQuery());
        Assert.Multiple(
            () => Assert.Equal(userId, userId.ToAdminUserQuery().UserId),
            () => Assert.Equal(userId, new GetAdminUserRoleAuditHttpQuery(12).ToRoleAuditQuery(userId).UserId),
            () => Assert.Equal(12, new GetAdminUserRoleAuditHttpQuery(12).ToRoleAuditQuery(userId).Limit),
            () => Assert.Equal(messageId, messageId.ToMailInboxMessageDetailsQuery().Id));

        GetAdminUserLoginEventsQuery loginEvents = new GetAdminUserLoginEventsHttpQuery(2, 30, userId, "mail").ToQuery();
        Assert.Multiple(
            () => Assert.Equal(2, loginEvents.Page),
            () => Assert.Equal(30, loginEvents.Limit),
            () => Assert.Equal(userId, loginEvents.UserId),
            () => Assert.Equal("mail", loginEvents.Search));

        GetAdminImpersonationSessionsQuery impersonationSessions = new GetAdminImpersonationSessionsHttpQuery(3, 40, "target@example.com").ToQuery();
        Assert.Multiple(
            () => Assert.Equal(3, impersonationSessions.Page),
            () => Assert.Equal(40, impersonationSessions.Limit),
            () => Assert.Equal("target@example.com", impersonationSessions.Search));

        GetAdminUserLoginSummaryQuery loginSummary = new GetAdminUserLoginSummaryHttpQuery(from, to).ToQuery();
        Assert.Equal(from, loginSummary.FromUtc);
        Assert.Equal(to, loginSummary.ToUtc);

        GetAdminAiUsageSummaryQuery aiUsage = new GetAdminAiUsageSummaryHttpQuery(fromDate, toDate).ToQuery();
        Assert.Equal(fromDate, aiUsage.From);
        Assert.Equal(toDate, aiUsage.To);

        Assert.Equal("pending", new GetAdminContentReportsHttpQuery("pending", 3, 40).ToQuery().Status);
        Assert.Equal(25, new GetAdminMailInboxMessagesHttpQuery(25).ToQuery().Limit);
    }

    [Fact]
    public void AdminBillingHttpQuery_ToQueries_MapsFilters() {
        DateTime from = DateTime.UtcNow.AddDays(-7);
        DateTime to = DateTime.UtcNow;
        var httpQuery = new GetAdminBillingHttpQuery(
            Page: 3,
            Limit: 50,
            Provider: "stripe",
            Status: "active",
            Kind: "invoice",
            Search: "user@example.com",
            FromUtc: from,
            ToUtc: to);

        GetAdminBillingSubscriptionsQuery subscriptions = httpQuery.ToSubscriptionsQuery();
        GetAdminBillingPaymentsQuery payments = httpQuery.ToPaymentsQuery();
        GetAdminBillingWebhookEventsQuery webhookEvents = httpQuery.ToWebhookEventsQuery();
        GetAdminBillingRevenueSummaryQuery revenue = httpQuery.ToRevenueSummaryQuery();

        Assert.Multiple(
            () => Assert.Equal(3, subscriptions.Page),
            () => Assert.Equal(50, subscriptions.Limit),
            () => Assert.Equal("stripe", subscriptions.Provider),
            () => Assert.Equal("active", subscriptions.Status),
            () => Assert.Equal("user@example.com", subscriptions.Search),
            () => Assert.Equal(from, subscriptions.FromUtc),
            () => Assert.Equal(to, subscriptions.ToUtc),
            () => Assert.Equal("invoice", payments.Kind),
            () => Assert.Equal("stripe", webhookEvents.Provider),
            () => Assert.Equal("active", webhookEvents.Status),
            () => Assert.Equal(from, revenue.FromUtc),
            () => Assert.Equal(to, revenue.ToUtc));
    }

    [Fact]
    public void AdminBillingRevenueSummary_ToHttpResponse_MapsCurrencyBreakdown() {
        DateTime from = DateTime.UtcNow.AddMonths(-1);
        DateTime to = DateTime.UtcNow;
        var model = new AdminBillingRevenueSummaryReadModel(
            from,
            to,
            [new AdminBillingRevenueCurrencyReadModel("USD", 100, -10, -5, 2, 87, 4, 15, 3, 82, 3)]);

        AdminBillingRevenueSummaryHttpResponse response = model.ToHttpResponse();

        AdminBillingRevenueCurrencyHttpResponse currency = Assert.Single(response.Currencies);
        Assert.Multiple(
            () => Assert.Equal(from, response.FromUtc),
            () => Assert.Equal(to, response.ToUtc),
            () => Assert.Equal("USD", currency.Currency),
            () => Assert.Equal(100, currency.Gross),
            () => Assert.Equal(-10, currency.Refunds),
            () => Assert.Equal(-5, currency.Chargebacks),
            () => Assert.Equal(2, currency.Reversals),
            () => Assert.Equal(87, currency.Net),
            () => Assert.Equal(4, currency.SuccessfulPayments),
            () => Assert.Equal(15, currency.Tax),
            () => Assert.Equal(3, currency.PaddleFees),
            () => Assert.Equal(82, currency.PaddleEarnings),
            () => Assert.Equal(3, currency.EarningsTrackedPayments));
    }

    [Theory]
    [InlineData(-10, 1)]
    [InlineData(0, 1)]
    [InlineData(7, 7)]
    [InlineData(100, 20)]
    public void GetAdminDashboardHttpQuery_ToQuery_ClampsRecentLimit(int recent, int expectedLimit) {
        GetAdminDashboardSummaryQuery query = new GetAdminDashboardHttpQuery(recent).ToQuery();

        Assert.Equal(expectedLimit, query.RecentLimit);
    }

    [Fact]
    public void AdminLessonsImportHttpRequest_ToImportCommand_MapsNestedLessons() {
        var id = Guid.NewGuid();
        var request = new AdminLessonsImportHttpRequest(
            Version: 3,
            Lessons: [
                new AdminLessonImportItemHttpRequest(
                    Title: "Protein basics",
                    Content: "Content",
                    Summary: null,
                    Locale: "en",
                    Category: "nutrition",
                    Difficulty: "beginner",
                    EstimatedReadMinutes: 4,
                    SortOrder: 10,
                    CategoryLabel: "Food",
                    CategoryIcon: "food",
                    CategoryColor: "green",
                    Id: id),
            ]);

        ImportAdminLessonsCommand command = request.ToImportCommand();

        Assert.Equal(3, command.Version);
        ImportAdminLessonItem lesson = Assert.Single(command.Lessons);
        Assert.Multiple(
            () => Assert.Equal(id, lesson.Id),
            () => Assert.Null(lesson.IsPublished),
            () => Assert.Equal("Food", lesson.CategoryLabel),
            () => Assert.Equal("food", lesson.CategoryIcon),
            () => Assert.Equal("green", lesson.CategoryColor),
            () => Assert.Equal("Protein basics", lesson.Title),
            () => Assert.Equal("Content", lesson.Content),
            () => Assert.Null(lesson.Summary),
            () => Assert.Equal("en", lesson.Locale),
            () => Assert.Equal("nutrition", lesson.Category),
            () => Assert.Equal("beginner", lesson.Difficulty),
            () => Assert.Equal(4, lesson.EstimatedReadMinutes),
            () => Assert.Equal(10, lesson.SortOrder));
    }

    [Fact]
    public void AdminDashboardSummaryModel_ToHttpResponse_MapsRecentUsers() {
        var userId = Guid.NewGuid();
        DateTime createdOnUtc = DateTime.UtcNow;
        var model = new AdminDashboardSummaryModel(
            TotalUsers: 10,
            ActiveUsers: 8,
            PremiumUsers: 2,
            DeletedUsers: 1,
            PendingReportsCount: 3,
            RecentUsers: [CreateUser(userId, createdOnUtc)]);

        AdminDashboardSummaryHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(10, response.TotalUsers),
            () => Assert.Equal(8, response.ActiveUsers),
            () => Assert.Equal(2, response.PremiumUsers),
            () => Assert.Equal(1, response.DeletedUsers),
            () => Assert.Equal(3, response.PendingReportsCount));
        AdminUserHttpResponse user = Assert.Single(response.RecentUsers);
        Assert.Multiple(
            () => Assert.Equal(userId, user.Id),
            () => Assert.Equal("user@example.com", user.Email),
            () => Assert.Equal(["Admin"], user.Roles),
            () => Assert.Equal(createdOnUtc, user.CreatedOnUtc));
    }

    [Fact]
    public void AdminAiUsageSummaryModel_ToHttpResponse_MapsNestedBreakdowns() {
        var userId = Guid.NewGuid();
        var model = new AdminAiUsageSummaryModel(
            TotalTokens: 300,
            InputTokens: 100,
            OutputTokens: 200,
            ByDay: [new AdminAiUsageDailyModel(new DateOnly(2026, 4, 6), 30, 10, 20)],
            ByOperation: [new AdminAiUsageBreakdownModel("meal-analysis", 90, 30, 60)],
            ByModel: [new AdminAiUsageBreakdownModel("gpt-test", 120, 40, 80)],
            ByUser: [new AdminAiUsageUserModel(userId, "user@example.com", 150, 50, 100)]);

        AdminAiUsageSummaryHttpResponse response = model.ToHttpResponse();
        AdminAiUsageDailyHttpResponse daily = Assert.Single(response.ByDay);
        AdminAiUsageBreakdownHttpResponse operation = Assert.Single(response.ByOperation);
        AdminAiUsageBreakdownHttpResponse aiModel = Assert.Single(response.ByModel);
        AdminAiUsageUserHttpResponse user = Assert.Single(response.ByUser);

        Assert.Multiple(
            () => Assert.Equal(300, response.TotalTokens),
            () => Assert.Equal(100, response.InputTokens),
            () => Assert.Equal(200, response.OutputTokens),
            () => Assert.Equal(new DateOnly(2026, 4, 6), daily.Date),
            () => Assert.Equal(30, daily.TotalTokens),
            () => Assert.Equal(10, daily.InputTokens),
            () => Assert.Equal(20, daily.OutputTokens),
            () => Assert.Equal("meal-analysis", operation.Key),
            () => Assert.Equal(90, operation.TotalTokens),
            () => Assert.Equal(30, operation.InputTokens),
            () => Assert.Equal(60, operation.OutputTokens),
            () => Assert.Equal("gpt-test", aiModel.Key),
            () => Assert.Equal(120, aiModel.TotalTokens),
            () => Assert.Equal(40, aiModel.InputTokens),
            () => Assert.Equal(80, aiModel.OutputTokens),
            () => Assert.Equal(userId, user.Id),
            () => Assert.Equal("user@example.com", user.Email),
            () => Assert.Equal(150, user.TotalTokens),
            () => Assert.Equal(50, user.InputTokens),
            () => Assert.Equal(100, user.OutputTokens));
    }

    [Fact]
    public void AdminSingleModels_ToHttpResponse_MapAllFields() {
        DateTime now = DateTime.UtcNow;
        DateTimeOffset offsetNow = DateTimeOffset.UtcNow;
        var prompt = new AdminAiPromptModel(Guid.NewGuid(), "key", "en", "Prompt", 2, IsActive: true, now, now.AddMinutes(1), Revision: "revision");
        var lesson = new AdminLessonModel(Guid.NewGuid(), "Title", "Content", "Summary", "en", "nutrition", "beginner", 4, 10, now, now.AddMinutes(2));
        var template = new AdminEmailTemplateModel(Guid.NewGuid(), "welcome", "en", "Subject", "<p>Body</p>", "Body", IsActive: true, now, UpdatedOnUtc: null);
        var impersonationStart = new AdminImpersonationStartModel("token", Guid.NewGuid(), "target@example.com", Guid.NewGuid(), "Support");
        var impersonationSession = new AdminImpersonationSessionReadModel(Guid.NewGuid(), Guid.NewGuid(), "actor@example.com", Guid.NewGuid(), "target@example.com", "Support", "ip", "agent", now);
        var loginEvent = new AdminUserLoginEventModel(Guid.NewGuid(), Guid.NewGuid(), "user@example.com", "password", "ip", "agent", "Chrome", "1", "Windows", "Desktop", now);
        var device = new AdminUserLoginDeviceSummaryModel("Chrome|Windows", 3, now);
        var audit = new AdminUserRoleAuditEventReadModel(Guid.NewGuid(), Guid.NewGuid(), "Admin", "Added", Guid.NewGuid(), "actor@example.com", "manual", now);
        var report = new AdminContentReportModel(Guid.NewGuid(), Guid.NewGuid(), "Recipe", Guid.NewGuid(), "Spam", "Pending", AdminNote: null, now, ReviewedAtUtc: null);
        var mailSummary = new AdminMailInboxMessageSummaryModel(Guid.NewGuid(), "from@example.com", ["to@example.com"], "Subject", "general", "received", ReadAtUtc: null, offsetNow, EnvelopeFromAddress: "bounce@example.com", IsTrustedRelay: true);
        var mailDmarcReport = new AdminMailInboxDmarcReportModel(
            "google.com",
            "report-1",
            "fooddiary.club",
            offsetNow.AddDays(-1),
            offsetNow,
            [new AdminMailInboxDmarcRecordModel(
                SourceIp: "192.0.2.1",
                Count: 4,
                Disposition: "none",
                Dkim: "pass",
                Spf: "pass",
                HeaderFrom: "fooddiary.club",
                EnvelopeFrom: null,
                DkimDomain: "fooddiary.club",
                DkimResult: "pass",
                SpfDomain: "fooddiary.club",
                SpfResult: "pass")]);
        var mailDetails = new AdminMailInboxMessageDetailsModel(Guid.NewGuid(), "message-id", "from@example.com", ["to@example.com"], "Subject", "Text", "<p>Html</p>", "raw", "general", "received", ReadAtUtc: null, offsetNow, ContentPurgedAtUtc: offsetNow.AddDays(30), DmarcReport: mailDmarcReport, EnvelopeFromAddress: "bounce@example.com", IsTrustedRelay: true);

        Assert.Multiple(
            () => Assert.Equal("key", prompt.ToAiPromptHttpResponse().Key),
            () => Assert.Equal("revision", prompt.ToAiPromptHttpResponse().Revision),
            () => Assert.Equal("Title", lesson.ToLessonHttpResponse().Title),
            () => Assert.Equal(1, new AdminLessonsImportModel(1, [lesson], 0, 1, 0).ToLessonsImportHttpResponse().ImportedCount),
            () => Assert.Equal(1, new AdminLessonsImportModel(1, [lesson], 0, 1, 0).ToLessonsImportHttpResponse().UpdatedCount),
            () => Assert.Equal("welcome", template.ToHttpResponse().Key),
            () => Assert.Equal("token", impersonationStart.ToHttpResponse().Code),
            () => Assert.Equal("actor@example.com", impersonationSession.ToHttpResponse().ActorEmail),
            () => Assert.Equal("Chrome", loginEvent.ToHttpResponse().BrowserName),
            () => Assert.Equal(3, device.ToHttpResponse().Count),
            () => Assert.Equal("Admin", audit.ToHttpResponse().RoleName),
            () => Assert.Equal("Spam", report.ToHttpResponse().Reason),
            () => Assert.Equal("from@example.com", mailSummary.ToHttpResponse().FromAddress),
            () => Assert.Equal("bounce@example.com", mailSummary.ToHttpResponse().EnvelopeFromAddress),
            () => Assert.True(mailSummary.ToHttpResponse().IsTrustedRelay),
            () => Assert.Equal("general", mailSummary.ToHttpResponse().Category),
            () => Assert.Equal("raw", mailDetails.ToHttpResponse().RawMime),
            () => Assert.Equal(offsetNow.AddDays(30), mailDetails.ToHttpResponse().ContentPurgedAtUtc),
            () => Assert.Equal("report-1", mailDetails.ToHttpResponse().DmarcReport?.ReportId),
            () => Assert.Equal("bounce@example.com", mailDetails.ToHttpResponse().EnvelopeFromAddress),
            () => Assert.Equal(4, Assert.Single(mailDetails.ToHttpResponse().DmarcReport!.Records).Count));
    }

    [Fact]
    public void AdminBillingModels_ToHttpResponse_MapAllFields() {
        DateTime now = DateTime.UtcNow;
        var userId = Guid.NewGuid();
        var subscriptionId = Guid.NewGuid();
        var subscription = new AdminBillingSubscriptionReadModel(
            subscriptionId, userId, "user@example.com", "stripe", "customer", "subscription", "payment-method", "price",
            "premium", "active", now.AddDays(-1), now.AddDays(30), CancelAtPeriodEnd: true, now.AddDays(29), "event-1", now, now, ModifiedOnUtc: null);
        var payment = new AdminBillingPaymentReadModel(
            Guid.NewGuid(), userId, "user@example.com", subscriptionId, "stripe", "payment", "customer", "subscription",
            "payment-method", "price", "premium", "succeeded", "invoice", 12.5m, "USD", now.AddDays(-1), now.AddDays(30),
            "event-2", "{}", now, ModifiedOnUtc: null);
        var webhook = new AdminBillingWebhookEventReadModel(
            Guid.NewGuid(), "stripe", "event-3", "invoice.paid", "invoice-1", "processed", now, "{}", ErrorMessage: null, now, ModifiedOnUtc: null);

        AdminBillingSubscriptionHttpResponse subscriptionResponse = subscription.ToHttpResponse();
        AdminBillingPaymentHttpResponse paymentResponse = payment.ToHttpResponse();
        AdminBillingWebhookEventHttpResponse webhookResponse = webhook.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(subscriptionId, subscriptionResponse.Id),
            () => Assert.Equal(userId, subscriptionResponse.UserId),
            () => Assert.Equal("user@example.com", subscriptionResponse.UserEmail),
            () => Assert.Equal("stripe", subscriptionResponse.Provider),
            () => Assert.Equal("customer", subscriptionResponse.ExternalCustomerId),
            () => Assert.Equal("subscription", subscriptionResponse.ExternalSubscriptionId),
            () => Assert.Equal("payment-method", subscriptionResponse.ExternalPaymentMethodId),
            () => Assert.Equal("price", subscriptionResponse.ExternalPriceId),
            () => Assert.Equal("premium", subscriptionResponse.Plan),
            () => Assert.Equal("active", subscriptionResponse.Status),
            () => Assert.Equal(now.AddDays(-1), subscriptionResponse.CurrentPeriodStartUtc),
            () => Assert.Equal(now.AddDays(30), subscriptionResponse.CurrentPeriodEndUtc),
            () => Assert.True(subscriptionResponse.CancelAtPeriodEnd),
            () => Assert.Equal(now.AddDays(29), subscriptionResponse.NextBillingAttemptUtc),
            () => Assert.Equal("event-1", subscriptionResponse.LastWebhookEventId),
            () => Assert.Equal(now, subscriptionResponse.LastSyncedAtUtc),
            () => Assert.Equal(now, subscriptionResponse.CreatedOnUtc),
            () => Assert.Null(subscriptionResponse.ModifiedOnUtc),
            () => Assert.NotEqual(Guid.Empty, paymentResponse.Id),
            () => Assert.Equal(userId, paymentResponse.UserId),
            () => Assert.Equal("user@example.com", paymentResponse.UserEmail),
            () => Assert.Equal(subscriptionId, paymentResponse.BillingSubscriptionId),
            () => Assert.Equal("stripe", paymentResponse.Provider),
            () => Assert.Equal("payment", paymentResponse.ExternalPaymentId),
            () => Assert.Equal("customer", paymentResponse.ExternalCustomerId),
            () => Assert.Equal("subscription", paymentResponse.ExternalSubscriptionId),
            () => Assert.Equal("payment-method", paymentResponse.ExternalPaymentMethodId),
            () => Assert.Equal("price", paymentResponse.ExternalPriceId),
            () => Assert.Equal("premium", paymentResponse.Plan),
            () => Assert.Equal("succeeded", paymentResponse.Status),
            () => Assert.Equal(12.5m, paymentResponse.Amount),
            () => Assert.Equal("USD", paymentResponse.Currency),
            () => Assert.Equal(now.AddDays(-1), paymentResponse.CurrentPeriodStartUtc),
            () => Assert.Equal(now.AddDays(30), paymentResponse.CurrentPeriodEndUtc),
            () => Assert.Equal("invoice", paymentResponse.Kind),
            () => Assert.Equal("event-2", paymentResponse.WebhookEventId),
            () => Assert.Equal("{}", paymentResponse.ProviderMetadataJson),
            () => Assert.Equal(now, paymentResponse.CreatedOnUtc),
            () => Assert.Null(paymentResponse.ModifiedOnUtc),
            () => Assert.NotEqual(Guid.Empty, webhookResponse.Id),
            () => Assert.Equal("stripe", webhookResponse.Provider),
            () => Assert.Equal("event-3", webhookResponse.EventId),
            () => Assert.Equal("invoice.paid", webhookResponse.EventType),
            () => Assert.Equal("invoice-1", webhookResponse.ExternalObjectId),
            () => Assert.Equal("processed", webhookResponse.Status),
            () => Assert.Equal(now, webhookResponse.ProcessedAtUtc),
            () => Assert.Equal("{}", webhookResponse.PayloadJson),
            () => Assert.Null(webhookResponse.ErrorMessage),
            () => Assert.Equal(now, webhookResponse.CreatedOnUtc),
            () => Assert.Null(webhookResponse.ModifiedOnUtc));
    }

    [Fact]
    public void FastingTelemetrySummarySnapshot_ToHttpResponse_MapsSummaryAndPresets() {
        DateTime generatedAtUtc = DateTime.UtcNow;
        DateTime lastCheckInAtUtc = generatedAtUtc.AddMinutes(-10);
        DateTime lastEventAtUtc = generatedAtUtc.AddMinutes(-5);
        var summary = new FastingTelemetrySummaryModel(
            WindowHours: 168,
            GeneratedAtUtc: generatedAtUtc,
            StartedSessions: 10,
            CompletedSessions: 7,
            SavedCheckIns: 5,
            ReminderPresetSelections: 4,
            ReminderTimingSaves: 3,
            PresetReminderTimingSaves: 2,
            ManualReminderTimingSaves: 1,
            CompletionRatePercent: 70,
            CheckInRatePercent: 50,
            AverageCompletedDurationHours: 18.5,
            LastCheckInAtUtc: lastCheckInAtUtc,
            LastEventAtUtc: lastEventAtUtc,
            TopPresets: [
                new FastingTelemetryPresetSummaryModel(
                    PresetId: "morning",
                    SelectionCount: 4,
                    TimingSaveCount: 3,
                    FirstReminderHours: 8,
                    FollowUpReminderHours: 2,
                    StartedSessions: 6,
                    CompletedSessions: 5,
                    SavedCheckIns: 4,
                    CompletionRatePercent: 83.3,
                    CheckInRatePercent: 66.7),
            ]);

        FastingTelemetrySummaryHttpResponse response = summary.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(168, response.WindowHours),
            () => Assert.Equal(generatedAtUtc, response.GeneratedAtUtc),
            () => Assert.Equal(10, response.StartedSessions),
            () => Assert.Equal(7, response.CompletedSessions),
            () => Assert.Equal(5, response.SavedCheckIns),
            () => Assert.Equal(4, response.ReminderPresetSelections),
            () => Assert.Equal(3, response.ReminderTimingSaves),
            () => Assert.Equal(2, response.PresetReminderTimingSaves),
            () => Assert.Equal(1, response.ManualReminderTimingSaves),
            () => Assert.Equal(70, response.CompletionRatePercent),
            () => Assert.Equal(50, response.CheckInRatePercent),
            () => Assert.Equal(18.5, response.AverageCompletedDurationHours),
            () => Assert.Equal(lastCheckInAtUtc, response.LastCheckInAtUtc),
            () => Assert.Equal(lastEventAtUtc, response.LastEventAtUtc));
        FastingTelemetryPresetHttpResponse preset = Assert.Single(response.TopPresets);
        Assert.Multiple(
            () => Assert.Equal("morning", preset.PresetId),
            () => Assert.Equal(4, preset.SelectionCount),
            () => Assert.Equal(3, preset.TimingSaveCount),
            () => Assert.Equal(8, preset.FirstReminderHours),
            () => Assert.Equal(2, preset.FollowUpReminderHours),
            () => Assert.Equal(6, preset.StartedSessions),
            () => Assert.Equal(5, preset.CompletedSessions),
            () => Assert.Equal(4, preset.SavedCheckIns),
            () => Assert.Equal(83.3, preset.CompletionRatePercent),
            () => Assert.Equal(66.7, preset.CheckInRatePercent));
    }

    [Fact]
    public void AdminPagedResponses_ToHttpResponse_MapItemsAndMetadata() {
        AdminUserModel user = CreateUser(Guid.NewGuid(), DateTime.UtcNow);
        var session = new AdminImpersonationSessionReadModel(Guid.NewGuid(), Guid.NewGuid(), "actor@example.com", Guid.NewGuid(), "target@example.com", "Support", ActorIpAddress: null, ActorUserAgent: null, DateTime.UtcNow);
        var loginEvent = new AdminUserLoginEventModel(Guid.NewGuid(), Guid.NewGuid(), "user@example.com", "password", MaskedIpAddress: null, UserAgent: null, BrowserName: null, BrowserVersion: null, OperatingSystem: null, DeviceType: null, DateTime.UtcNow);
        var report = new AdminContentReportModel(Guid.NewGuid(), Guid.NewGuid(), "Recipe", Guid.NewGuid(), "Spam", "Pending", AdminNote: null, DateTime.UtcNow, ReviewedAtUtc: null);
        var subscription = new AdminBillingSubscriptionReadModel(Guid.NewGuid(), Guid.NewGuid(), "user@example.com", "stripe", "customer", ExternalSubscriptionId: null, ExternalPaymentMethodId: null, ExternalPriceId: null, Plan: null, "active", CurrentPeriodStartUtc: null, CurrentPeriodEndUtc: null, CancelAtPeriodEnd: false, NextBillingAttemptUtc: null, LastWebhookEventId: null, LastSyncedAtUtc: null, DateTime.UtcNow, ModifiedOnUtc: null);
        var payment = new AdminBillingPaymentReadModel(Guid.NewGuid(), Guid.NewGuid(), "user@example.com", BillingSubscriptionId: null, "stripe", "payment", ExternalCustomerId: null, ExternalSubscriptionId: null, ExternalPaymentMethodId: null, ExternalPriceId: null, Plan: null, "succeeded", "invoice", Amount: null, Currency: null, CurrentPeriodStartUtc: null, CurrentPeriodEndUtc: null, WebhookEventId: null, ProviderMetadataJson: null, DateTime.UtcNow, ModifiedOnUtc: null);
        var webhook = new AdminBillingWebhookEventReadModel(Guid.NewGuid(), "stripe", "event", "invoice.paid", ExternalObjectId: null, "processed", DateTime.UtcNow, PayloadJson: null, ErrorMessage: null, DateTime.UtcNow, ModifiedOnUtc: null);

        Assert.Single(new PagedResponse<AdminUserModel>([user], 2, 10, 3, 21).ToHttpResponse().Data);
        Assert.Single(new PagedResponse<AdminImpersonationSessionReadModel>([session], 1, 10, 1, 1).ToImpersonationSessionsHttpResponse().Data);
        Assert.Single(new PagedResponse<AdminUserLoginEventModel>([loginEvent], 1, 10, 1, 1).ToLoginEventsHttpResponse().Data);
        Assert.Single(new PagedResponse<AdminContentReportModel>([report], 1, 10, 1, 1).ToHttpResponse().Data);
        Assert.Single(new PagedResponse<AdminBillingSubscriptionReadModel>([subscription], 1, 10, 1, 1).ToBillingSubscriptionsHttpResponse().Data);
        Assert.Single(new PagedResponse<AdminBillingPaymentReadModel>([payment], 1, 10, 1, 1).ToBillingPaymentsHttpResponse().Data);
        Assert.Single(new PagedResponse<AdminBillingWebhookEventReadModel>([webhook], 1, 10, 1, 1).ToBillingWebhookEventsHttpResponse().Data);
    }

    private static AdminUserModel CreateUser(Guid id, DateTime createdOnUtc) {
        return new AdminUserModel(
            Id: id,
            Email: "user@example.com",
            HasPassword: true,
            FirstName: "Alex",
            LastName: "Tester",
            BirthDate: null,
            Gender: null,
            WeightKg: null,
            DesiredWeightKg: null,
            DesiredWaistCm: null,
            HeightCm: null,
            ActivityLevel: "moderate",
            DailyCalorieTarget: null,
            ProteinTarget: null,
            FatTarget: null,
            CarbTarget: null,
            FiberTarget: null,
            StepGoal: null,
            WaterGoal: null,
            HydrationGoal: null,
            CalorieCyclingEnabled: false,
            MondayCalories: null,
            TuesdayCalories: null,
            WednesdayCalories: null,
            ThursdayCalories: null,
            FridayCalories: null,
            SaturdayCalories: null,
            SundayCalories: null,
            ProfileImage: null,
            ProfileImageAssetId: null,
            DashboardLayoutJson: null,
            Language: "en",
            Theme: "light",
            UiStyle: null,
            PushNotificationsEnabled: true,
            FastingPushNotificationsEnabled: true,
            SocialPushNotificationsEnabled: true,
            FastingCheckInReminderHours: 12,
            FastingCheckInFollowUpReminderHours: 2,
            TelegramUserId: null,
            IsActive: true,
            IsEmailConfirmed: true,
            CreatedOnUtc: createdOnUtc,
            DeletedAt: null,
            LastLoginAtUtc: null,
            Roles: ["Admin"],
            AiInputTokenLimit: 1000,
            AiOutputTokenLimit: 2000,
            AiConsentAcceptedAt: null);
    }
}
