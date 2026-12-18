namespace FoodDiary.MailRelay.Infrastructure.Services;

// Keep the journal projection and terminal retention policy identical, including for unknown purposes.
internal static class MailRelayContentSql {
    public const string Visible = "purpose in ('bug_report_received', 'admin_mail_reply')";
    public const string JournalSubject = $"case when {Visible} then subject else '' end";
    public const string JournalText = $"case when {Visible} then text_body else null end";

    // HTML is only required while a message can still be delivered. Its column is NOT NULL.
    public const string Retire = $"subject = {JournalSubject}, html_body = '', text_body = {JournalText}";
}
