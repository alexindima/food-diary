using FluentValidation.TestHelper;
using FoodDiary.Modules.Admin.Application.Commands.MarkAdminMailInboxMessageRead;
using FoodDiary.Modules.Admin.Application.Commands.StartAdminImpersonation;
using FoodDiary.Modules.Admin.Application.Commands.ImportAdminLessons;
using FoodDiary.Modules.Admin.Application.Commands.SendAdminEmailTemplateTest;
using FoodDiary.Modules.Admin.Application.Commands.UpdateAdminUser;
using FoodDiary.Modules.Admin.Application.Commands.UpsertAdminEmailTemplate;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminAiUsageSummary;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxMessageDetails;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxMessages;
using System.Globalization;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
public class AdminValidatorTests {
    [Fact]
    public async Task StartAdminImpersonation_WithEmptyActorSession_HasError() {
        TestValidationResult<StartAdminImpersonationCommand> result = await new StartAdminImpersonationCommandValidator().TestValidateAsync(
            new StartAdminImpersonationCommand(Guid.NewGuid(), Guid.NewGuid(), "Valid support reason", ActorIpAddress: null, ActorUserAgent: null, Guid.Empty));

        result.ShouldHaveValidationErrorFor(command => command.ActorSessionId);
    }

    [Fact]
    public async Task StartAdminImpersonation_WithEmptyActorUserId_HasError() {
        TestValidationResult<StartAdminImpersonationCommand> result = await new StartAdminImpersonationCommandValidator().TestValidateAsync(
            new StartAdminImpersonationCommand(Guid.Empty, Guid.NewGuid(), "Valid support reason", ActorIpAddress: null, ActorUserAgent: null, ActorSessionId: Guid.NewGuid()));

        result.ShouldHaveValidationErrorFor(command => command.ActorUserId);
    }

    [Fact]
    public async Task StartAdminImpersonation_WithEmptyTargetUserId_HasError() {
        TestValidationResult<StartAdminImpersonationCommand> result = await new StartAdminImpersonationCommandValidator().TestValidateAsync(
            new StartAdminImpersonationCommand(Guid.NewGuid(), Guid.Empty, "Valid support reason", ActorIpAddress: null, ActorUserAgent: null, ActorSessionId: Guid.NewGuid()));

        result.ShouldHaveValidationErrorFor(command => command.TargetUserId);
    }

    [Theory]
    [InlineData("")]
    [InlineData("short")]
    public async Task StartAdminImpersonation_WithInvalidReason_HasError(string reason) {
        TestValidationResult<StartAdminImpersonationCommand> result = await new StartAdminImpersonationCommandValidator().TestValidateAsync(
            new StartAdminImpersonationCommand(Guid.NewGuid(), Guid.NewGuid(), reason, ActorIpAddress: null, ActorUserAgent: null, ActorSessionId: Guid.NewGuid()));

        result.ShouldHaveValidationErrorFor(command => command.Reason);
    }

    [Fact]
    public async Task StartAdminImpersonation_WithValidData_NoErrors() {
        TestValidationResult<StartAdminImpersonationCommand> result = await new StartAdminImpersonationCommandValidator().TestValidateAsync(
            new StartAdminImpersonationCommand(Guid.NewGuid(), Guid.NewGuid(), "Investigating support ticket", ActorIpAddress: null, ActorUserAgent: null, ActorSessionId: Guid.NewGuid()));

        result.ShouldNotHaveAnyValidationErrors();
    }

    // â”€â”€ UpdateAdminUser (Guid UserId, bool? IsActive, bool? IsEmailConfirmed, IReadOnlyList<string>? Roles, string? Language, long? AiInputTokenLimit, long? AiOutputTokenLimit) â”€â”€

    [Fact]
    public async Task UpdateAdminUser_WithEmptyUserId_HasError() {
        TestValidationResult<UpdateAdminUserCommand> result = await new UpdateAdminUserCommandValidator().TestValidateAsync(
            new UpdateAdminUserCommand(Guid.Empty, IsActive: null, IsEmailConfirmed: null, Roles: null, Language: null, AiInputTokenLimit: null, AiOutputTokenLimit: null));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task UpdateAdminUser_WithNegativeAiTokenLimit_HasError() {
        TestValidationResult<UpdateAdminUserCommand> result = await new UpdateAdminUserCommandValidator().TestValidateAsync(
            new UpdateAdminUserCommand(Guid.NewGuid(), IsActive: null, IsEmailConfirmed: null, Roles: null, Language: null, -1, AiOutputTokenLimit: null));
        result.ShouldHaveValidationErrorFor(c => c.AiInputTokenLimit);
    }

    [Fact]
    public async Task UpdateAdminUser_WithInvalidLanguage_HasError() {
        TestValidationResult<UpdateAdminUserCommand> result = await new UpdateAdminUserCommandValidator().TestValidateAsync(
            new UpdateAdminUserCommand(Guid.NewGuid(), IsActive: null, IsEmailConfirmed: null, Roles: null, "invalid-lang", AiInputTokenLimit: null, AiOutputTokenLimit: null));
        result.ShouldHaveValidationErrorFor(c => c.Language);
    }

    [Theory]
    [InlineData("UnknownRole")]
    [InlineData("owner")]
    [InlineData(" admin ")]
    public async Task UpdateAdminUser_WithUnknownRole_HasError(string role) {
        TestValidationResult<UpdateAdminUserCommand> result = await new UpdateAdminUserCommandValidator().TestValidateAsync(
            new UpdateAdminUserCommand(Guid.NewGuid(), IsActive: null, IsEmailConfirmed: null, new[] { role }, Language: null, AiInputTokenLimit: null, AiOutputTokenLimit: null));
        result.ShouldHaveValidationErrorFor("Roles[0]")
            .WithErrorCode("PredicateValidator")
            .WithErrorMessage("Unknown role.").Only();
    }

    [Fact]
    public async Task UpdateAdminUser_WithValidAdminRole_NoErrors() {
        TestValidationResult<UpdateAdminUserCommand> result = await new UpdateAdminUserCommandValidator().TestValidateAsync(
            new UpdateAdminUserCommand(Guid.NewGuid(), IsActive: null, IsEmailConfirmed: null, new[] { "Admin" }, Language: null, AiInputTokenLimit: null, AiOutputTokenLimit: null));
        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public async Task UpdateAdminUser_WithValidOwnerRole_NoErrors() {
        TestValidationResult<UpdateAdminUserCommand> result = await new UpdateAdminUserCommandValidator().TestValidateAsync(
            new UpdateAdminUserCommand(Guid.NewGuid(), IsActive: null, IsEmailConfirmed: null, new[] { "Owner", "Admin" }, Language: null, AiInputTokenLimit: null, AiOutputTokenLimit: null));
        result.ShouldNotHaveAnyValidationErrors();
    }

    // â”€â”€ UpsertAdminEmailTemplate (string Key, string Locale, string Subject, string HtmlBody, string TextBody, bool IsActive) â”€â”€

    [Fact]
    public async Task UpsertEmailTemplate_WithEmptyKey_HasError() {
        TestValidationResult<UpsertAdminEmailTemplateCommand> result = await new UpsertAdminEmailTemplateCommandValidator().TestValidateAsync(
            new UpsertAdminEmailTemplateCommand("", "en", "Subject", "<p>Body</p>", "Body", IsActive: true));
        result.ShouldHaveValidationErrorFor(c => c.Key);
    }

    [Fact]
    public async Task UpsertEmailTemplate_WithInvalidLocale_HasError() {
        TestValidationResult<UpsertAdminEmailTemplateCommand> result = await new UpsertAdminEmailTemplateCommandValidator().TestValidateAsync(
            new UpsertAdminEmailTemplateCommand("key", "xx", "Subject", "<p>Body</p>", "Body", IsActive: true));
        result.ShouldHaveValidationErrorFor(c => c.Locale);
    }

    [Fact]
    public async Task UpsertEmailTemplate_WithEmptySubject_HasError() {
        TestValidationResult<UpsertAdminEmailTemplateCommand> result = await new UpsertAdminEmailTemplateCommandValidator().TestValidateAsync(
            new UpsertAdminEmailTemplateCommand("key", "en", "", "<p>Body</p>", "Body", IsActive: true));
        result.ShouldHaveValidationErrorFor(c => c.Subject);
    }

    [Fact]
    public async Task UpsertEmailTemplate_WithValidData_NoErrors() {
        TestValidationResult<UpsertAdminEmailTemplateCommand> result = await new UpsertAdminEmailTemplateCommandValidator().TestValidateAsync(
            new UpsertAdminEmailTemplateCommand("welcome", "en", "Welcome!", "<p>Hi</p>", "Hi", IsActive: true));
        result.ShouldNotHaveAnyValidationErrors();
    }

    // â”€â”€ GetAdminAiUsageSummary (DateOnly?, DateOnly?) â”€â”€

    [Fact]
    public async Task GetAdminAiUsage_WithInvertedDates_HasError() {
        TestValidationResult<GetAdminAiUsageSummaryQuery> result = await new GetAdminAiUsageSummaryQueryValidator().TestValidateAsync(
            new GetAdminAiUsageSummaryQuery(DateOnly.FromDateTime(DateTime.UtcNow), DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-7))));
        result.ShouldHaveValidationErrorFor(string.Empty)
            .WithErrorCode("PredicateValidator")
            .WithErrorMessage("'From' date must be less than or equal to 'To' date.").Only();
    }

    [Fact]
    public async Task GetAdminAiUsage_WithNullDates_NoErrors() {
        TestValidationResult<GetAdminAiUsageSummaryQuery> result = await new GetAdminAiUsageSummaryQueryValidator().TestValidateAsync(
            new GetAdminAiUsageSummaryQuery(From: null, To: null));
        result.ShouldNotHaveAnyValidationErrors();
    }

    [Theory]
    [InlineData(0)]
    [InlineData(201)]
    public async Task GetAdminMailInboxMessages_WithInvalidLimit_HasError(int limit) {
        TestValidationResult<GetAdminMailInboxMessagesQuery> result = await new GetAdminMailInboxMessagesQueryValidator().TestValidateAsync(
            new GetAdminMailInboxMessagesQuery(limit));

        result.ShouldHaveValidationErrorFor(query => query.Limit);
    }

    [Fact]
    public async Task GetAdminMailInboxMessages_WithValidLimit_NoErrors() {
        TestValidationResult<GetAdminMailInboxMessagesQuery> result = await new GetAdminMailInboxMessagesQueryValidator().TestValidateAsync(
            new GetAdminMailInboxMessagesQuery(50));

        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public async Task GetAdminMailInboxMessageDetails_WithEmptyId_HasError() {
        TestValidationResult<GetAdminMailInboxMessageDetailsQuery> result = await new GetAdminMailInboxMessageDetailsQueryValidator().TestValidateAsync(
            new GetAdminMailInboxMessageDetailsQuery(Guid.Empty));

        result.ShouldHaveValidationErrorFor(query => query.Id);
    }

    [Fact]
    public async Task GetAdminMailInboxMessageDetails_WithValidId_NoErrors() {
        TestValidationResult<GetAdminMailInboxMessageDetailsQuery> result = await new GetAdminMailInboxMessageDetailsQueryValidator().TestValidateAsync(
            new GetAdminMailInboxMessageDetailsQuery(Guid.NewGuid()));

        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public async Task MarkAdminMailInboxMessageRead_WithEmptyId_HasError() {
        TestValidationResult<MarkAdminMailInboxMessageReadCommand> result = await new MarkAdminMailInboxMessageReadCommandValidator().TestValidateAsync(
            new MarkAdminMailInboxMessageReadCommand(Guid.Empty));

        result.ShouldHaveValidationErrorFor(command => command.Id);
    }

    [Fact]
    public async Task MarkAdminMailInboxMessageRead_WithValidId_NoErrors() {
        TestValidationResult<MarkAdminMailInboxMessageReadCommand> result = await new MarkAdminMailInboxMessageReadCommandValidator().TestValidateAsync(
            new MarkAdminMailInboxMessageReadCommand(Guid.NewGuid()));

        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public async Task ImportAdminLessons_WithEmptyLessons_HasError() {
        TestValidationResult<ImportAdminLessonsCommand> result = await new ImportAdminLessonsCommandValidator().TestValidateAsync(
            new ImportAdminLessonsCommand(1, []));

        result.ShouldHaveValidationErrorFor(command => command.Lessons);
    }

    [Fact]
    public async Task ImportAdminLessons_WithUnsupportedVersion_HasError() {
        TestValidationResult<ImportAdminLessonsCommand> result = await new ImportAdminLessonsCommandValidator().TestValidateAsync(
            new ImportAdminLessonsCommand(2, [ValidLesson()]));

        result.ShouldHaveValidationErrorFor(command => command.Version)
            .WithErrorCode("Validation.Invalid");
    }

    [Fact]
    public async Task ImportAdminLessons_WithTooManyLessons_HasError() {
        ImportAdminLessonItem[] lessons = [.. Enumerable.Range(0, 101).Select(index => ValidLesson(title: string.Create(CultureInfo.InvariantCulture, $"Lesson {index}")))];

        TestValidationResult<ImportAdminLessonsCommand> result = await new ImportAdminLessonsCommandValidator().TestValidateAsync(
            new ImportAdminLessonsCommand(1, lessons));

        result.ShouldHaveValidationErrorFor(command => command.Lessons)
            .WithErrorCode("Validation.Invalid");
    }

    [Fact]
    public async Task ImportAdminLessons_WithInvalidLessonFields_HasExpectedErrors() {
        TestValidationResult<ImportAdminLessonsCommand> result = await new ImportAdminLessonsCommandValidator().TestValidateAsync(
            new ImportAdminLessonsCommand(1, [
                new ImportAdminLessonItem(
                    Title: "",
                    Content: "",
                    Summary: new string('s', 513),
                    Locale: "",
                    Category: "",
                    Difficulty: "",
                    EstimatedReadMinutes: 0,
                    SortOrder: -1),
            ]));

        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, "Lessons[0].Title", StringComparison.Ordinal));
        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, "Lessons[0].Content", StringComparison.Ordinal));
        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, "Lessons[0].Summary", StringComparison.Ordinal));
        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, "Lessons[0].Locale", StringComparison.Ordinal));
        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, "Lessons[0].Category", StringComparison.Ordinal));
        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, "Lessons[0].Difficulty", StringComparison.Ordinal));
        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, "Lessons[0].EstimatedReadMinutes", StringComparison.Ordinal));
        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, "Lessons[0].SortOrder", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ImportAdminLessons_WithValidLesson_HasNoErrors() {
        TestValidationResult<ImportAdminLessonsCommand> result = await new ImportAdminLessonsCommandValidator().TestValidateAsync(
            new ImportAdminLessonsCommand(1, [ValidLesson()]));

        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public async Task SendAdminEmailTemplateTest_WithInvalidEmail_HasError() {
        TestValidationResult<SendAdminEmailTemplateTestCommand> result = await new SendAdminEmailTemplateTestCommandValidator().TestValidateAsync(
            new SendAdminEmailTemplateTestCommand("not-email", "welcome", "Subject", "<p>Hi</p>", "Hi"));

        result.ShouldHaveValidationErrorFor(c => c.ToEmail);
    }

    [Fact]
    public async Task SendAdminEmailTemplateTest_WithEmptyTemplateFields_HasErrors() {
        TestValidationResult<SendAdminEmailTemplateTestCommand> result = await new SendAdminEmailTemplateTestCommandValidator().TestValidateAsync(
            new SendAdminEmailTemplateTestCommand("admin@example.com", "", "", "", ""));

        result.ShouldHaveValidationErrorFor(c => c.Key);
        result.ShouldHaveValidationErrorFor(c => c.Subject);
        result.ShouldHaveValidationErrorFor(c => c.HtmlBody);
        result.ShouldHaveValidationErrorFor(c => c.TextBody);
    }

    [Fact]
    public async Task SendAdminEmailTemplateTest_WithValidData_HasNoErrors() {
        TestValidationResult<SendAdminEmailTemplateTestCommand> result = await new SendAdminEmailTemplateTestCommandValidator().TestValidateAsync(
            new SendAdminEmailTemplateTestCommand("admin@example.com", "welcome", "Subject", "<p>Hi</p>", "Hi"));

        result.ShouldNotHaveAnyValidationErrors();
    }

    private static ImportAdminLessonItem ValidLesson(string title = "Lesson") =>
        new(
            title,
            Content: "Body",
            Summary: "Summary",
            Locale: "en",
            Category: "basics",
            Difficulty: "easy",
            EstimatedReadMinutes: 3,
            SortOrder: 0);
}
