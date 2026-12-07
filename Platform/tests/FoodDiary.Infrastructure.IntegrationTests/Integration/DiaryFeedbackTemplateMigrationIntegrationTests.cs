using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Identity.Domain.Entities.Content;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class DiaryFeedbackTemplateMigrationIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    private const string BeforeStyling = "20261207115543_AddDiaryFeedbackEmail";
    private const string StyledFeedback = "20261207195622_StyleDiaryFeedbackEmail";

    [RequiresDockerFact]
    public async Task UpgradeAndRollback_OnlyChangeDefaultDiaryFeedbackHtmlAsync() {
        await using FoodDiaryDbContext context = databaseFixture.CreateDbContext(await databaseFixture.CreateIsolatedDatabaseAsync());
        IMigrator migrator = context.GetService<IMigrator>();
        await migrator.MigrateAsync(BeforeStyling);
        EmailTemplate[] originals = await ReadFeedbackAsync(context);
        EmailTemplate[] verification = await ReadTemplatesAsync(context, "email_verification");

        await migrator.MigrateAsync(StyledFeedback);
        EmailTemplate[] styled = await ReadFeedbackAsync(context);
        Assert.Collection(styled,
            english => AssertStyled(english, originals[0], "en", "keeping a food diary", "reply to this email"),
            russian => AssertStyled(russian, originals[1], "ru", "вести дневник питания", "ответьте на это письмо"));
        Assert.Equal(verification.Select(template => template.HtmlBody),
            (await ReadTemplatesAsync(context, "email_verification")).Select(template => template.HtmlBody), StringComparer.Ordinal);

        const string editedHtml = "<p>Edited in the template editor.</p>";
        EmailTemplate custom = await context.EmailTemplates.SingleAsync(template => template.Id == originals[0].Id);
        custom.Update("Custom subject", editedHtml, "Custom plain text.", isActive: false);
        await context.SaveChangesAsync();

        await migrator.MigrateAsync(BeforeStyling);
        EmailTemplate[] rolledBack = await ReadFeedbackAsync(context);
        Assert.Collection(rolledBack,
            english => Assert.Equal(editedHtml, english.HtmlBody),
            russian => Assert.Equal(originals[1].HtmlBody, russian.HtmlBody));

        await migrator.MigrateAsync(StyledFeedback);
        EmailTemplate[] reapplied = await ReadFeedbackAsync(context);
        Assert.Collection(reapplied,
            english => Assert.Multiple(
                () => Assert.Equal(editedHtml, english.HtmlBody),
                () => Assert.Equal((custom.Id, custom.Subject, custom.TextBody, custom.IsActive),
                    (english.Id, english.Subject, english.TextBody, english.IsActive))),
            russian => Assert.Equal(styled[1].HtmlBody, russian.HtmlBody));
        Assert.False(context.Database.HasPendingModelChanges());
    }

    private static Task<EmailTemplate[]> ReadFeedbackAsync(FoodDiaryDbContext context) => ReadTemplatesAsync(context, "diary_feedback");

    private static Task<EmailTemplate[]> ReadTemplatesAsync(FoodDiaryDbContext context, string key) =>
        context.EmailTemplates.AsNoTracking().Where(template => template.Key == key).OrderBy(template => template.Locale).ToArrayAsync();

    private static void AssertStyled(EmailTemplate template, EmailTemplate original, string locale, string question, string reply) =>
        Assert.Multiple(
            () => Assert.Equal((original.Id, locale, original.Subject, original.TextBody, original.IsActive),
                (template.Id, template.Locale, template.Subject, template.TextBody, template.IsActive)),
            () => Assert.StartsWith("<!doctype html>", template.HtmlBody, StringComparison.Ordinal),
            () => Assert.Contains($"<html lang=\"{locale}\">", template.HtmlBody, StringComparison.Ordinal),
            () => Assert.Contains("background-color:#101827", template.HtmlBody, StringComparison.Ordinal),
            () => Assert.Contains("max-width:600px", template.HtmlBody, StringComparison.Ordinal),
            () => Assert.Contains(question, template.HtmlBody, StringComparison.Ordinal),
            () => Assert.Contains(reply, template.HtmlBody, StringComparison.Ordinal));
}
