namespace FoodDiary.Modules.EmailTemplates.Contracts.Models;

public sealed record EmailTemplateContent(string Subject, string HtmlBody, string TextBody);
