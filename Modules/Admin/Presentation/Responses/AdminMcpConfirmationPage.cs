using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using FoodDiary.Modules.Admin.Contracts.Models;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Localization;

namespace FoodDiary.Modules.Admin.Presentation.Responses;

internal sealed class AdminMcpConfirmationPage(bool russian) {
    internal const string DecisionField = "decision";
    internal const string ApproveDecision = "approve";

    private static readonly string Style = """
        :root { color-scheme: light dark; font: 100%/1.5 system-ui, sans-serif; }
        body { margin: 0; padding: clamp(1rem, 4vw, 3rem); }
        main { margin-inline: auto; max-width: 38rem; }
        h1 { line-height: 1.2; }
        dl { display: grid; grid-template-columns: minmax(7rem, .8fr) minmax(0, 1.5fr); column-gap: 1rem; }
        dt, dd { border-block-start: 1px solid color-mix(in srgb, currentColor 24%, transparent); padding-block: .6rem; }
        dt { font-weight: 600; }
        dd { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
        button, .button { display: inline-block; padding: .55rem 1rem; font: inherit; font-weight: 600; border-radius: .5rem; }
        button { cursor: pointer; border: 1px solid ButtonText; }
        """.ReplaceLineEndings("\n");

    internal static string ContentSecurityPolicy { get; } =
        $"default-src 'none'; base-uri 'none'; style-src 'sha256-{Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(Style)))}'; " +
        "form-action 'self'; frame-ancestors 'none'";

    internal static AdminMcpConfirmationPage ForRequest(HttpContext context) {
        CultureInfo culture = context.Features.Get<IRequestCultureFeature>()?.RequestCulture.UICulture ?? CultureInfo.CurrentUICulture;
        return new AdminMcpConfirmationPage(string.Equals(culture.TwoLetterISOLanguageName, "ru", StringComparison.Ordinal));
    }

    internal string SignIn() => Render(
        russian ? "Подтверди вход в админку" : "Confirm admin sign-in",
        $"""
        <p>{L("Войди в админку FoodDiary. Затем вернись на эту вкладку и обнови страницу.",
            "Sign in to FoodDiary admin. Then return to this tab and reload the page.")}</p>
        <a class="button" href="/sign-in?confirm=1" target="_blank" rel="noopener noreferrer">{L("Войти в админку", "Sign in to admin")}</a>
        """);

    internal string Unavailable() => Render(
        russian ? "Операция недоступна" : "Action unavailable",
        $"<p>{L("Подготовь новую операцию в Codex.", "Prepare a new action in Codex.")}</p>");

    internal string InvalidForm() => Render(
        russian ? "Проверь операцию ещё раз" : "Review the action again",
        $"<p>{L("Открой ссылку из Codex и проверь данные перед подтверждением.",
            "Open the link from Codex and review the details before confirming.")}</p>");

    internal string ConcurrentChange(string reviewPath) => Render(
        L("Данные изменились", "The data changed"),
        $"""
        <p>{L("Данные изменились во время подтверждения. Открой операцию, чтобы проверить её текущий статус.",
            "The data changed during confirmation. Review the action to check its current status.")}</p>
        <a class="button" href="{Text(reviewPath)}">{L("Открыть операцию", "Review the action")}</a>
        """);

    internal string Review(AdminMcpOperationModel operation, AntiforgeryTokenSet? tokens) {
        string title = operation.Kind == AdminMcpOperationKind.DeactivateAccount
            ? L("Деактивация аккаунта", "Deactivate account")
            : L("Продление ручного Premium", "Extend manual Premium");
        string email = operation.Target.Email ?? L("Почта не указана", "No email address");
        string state = operation.Target.IsActive ? L("Активен", "Active") : L("Неактивен", "Inactive");
        bool pending = operation.Status == AdminMcpOperationStatus.Pending;
        string effect = pending && operation.Kind == AdminMcpOperationKind.DeactivateAccount
            ? $"<p>{L("При деактивации FoodDiary завершит активные сессии пользователя.", "Deactivating the account ends its active FoodDiary sessions.")}</p>"
            : string.Empty;
        string existingPremium = pending && operation.AssignedPremiumAlreadyCoversRequestedEnd
            ? $"<p>{L("У пользователя уже есть Premium как минимум до указанной даты.", "The user already has Premium through at least the requested date.")}</p>"
            : string.Empty;
        var details = new StringBuilder();
        AddDetail(details, L("Пользователь", "User"), email);
        AddDetail(details, "ID", operation.Target.UserId.ToString("D"));
        AddDetail(details, L("Статус до изменения", "Status before change"), state);
        if (operation.Kind == AdminMcpOperationKind.ExtendManualPremium) {
            AddDetail(details, L("Прежний срок ручного Premium", "Previous manual Premium expiry"), Date(operation.Target.ManualPremiumEndsAtUtc));
            AddDetail(details, L("Новый срок ручного Premium", "New manual Premium expiry"), Date(operation.PremiumEndsAtUtc));
        }
        AddDetail(details, L("Причина", "Reason"), operation.Reason);
        if (pending) {
            AddDetail(details, L("Подтвердить до", "Confirm by"), Date(operation.ExpiresAtUtc));
        }
        if (operation.AppliedAtUtc is { } appliedAt) {
            AddDetail(details, L("Выполнено", "Applied at"), Date(appliedAt));
        }
        string status = operation.Status switch {
            AdminMcpOperationStatus.Applied => L("Операция выполнена.", "Action applied."),
            AdminMcpOperationStatus.Expired => L("Срок подтверждения истёк. Подготовь операцию заново в Codex.", "Confirmation expired. Prepare the action again in Codex."),
            AdminMcpOperationStatus.Stale => L("Данные изменились. Подготовь операцию заново в Codex.", "The account changed. Prepare the action again in Codex."),
            _ => L("Проверь аккаунт и данные операции.", "Review the account and the action details."),
        };
        return Render(title, $"<p>{status}</p><dl>{details}</dl>{effect}{existingPremium}{ConfirmationForm(tokens)}");
    }

    internal string ReviewQaAccount(AdminMcpQaAccountModel account, AntiforgeryTokenSet? tokens) {
        string title = L("Создание тестового аккаунта", "Create a QA account");
        var details = new StringBuilder();
        AddDetail(details, "Email", account.Email);
        if (account.UserId is { } userId) {
            AddDetail(details, "ID", userId.ToString("D"));
            AddDetail(details, L("Создан", "Created at"), Date(account.AppliedAtUtc));
            string nextStep = L("Задай временный пароль в карточке пользователя. FoodDiary попросит сменить его при первом входе.",
                "Set a temporary password from the user details page. FoodDiary will ask for a new password at the first sign-in.");
            string openUser = L("Открыть карточку пользователя", "Open user details");
            return Render(title, $"<dl>{details}</dl><p>{nextStep}</p><a class=\"button\" href=\"/users/{userId:D}\">{openUser}</a>");
        }

        bool pending = account.Status == AdminMcpOperationStatus.Pending;
        if (pending) {
            AddDetail(details, L("Подтвердить до", "Confirm by"), Date(account.ExpiresAtUtc));
        }
        string status = pending
            ? L("FoodDiary создаст обычный тестовый аккаунт без отправки письма.", "FoodDiary will create a standard QA account without sending an email.")
            : L("Срок подтверждения истёк. Подготовь операцию заново в Codex.", "Confirmation expired. Prepare the action again in Codex.");
        return Render(title, $"<p>{status}</p><dl>{details}</dl>{ConfirmationForm(tokens)}");
    }

    private string ConfirmationForm(AntiforgeryTokenSet? tokens) =>
        tokens is { RequestToken: { } token }
            ? $"""
                <form method="post">
                    <input type="hidden" name="{Text(tokens.FormFieldName)}" value="{Text(token)}">
                    <button name="{DecisionField}" value="{ApproveDecision}" type="submit">{L("Подтвердить", "Confirm")}</button>
                </form>
                """
            : string.Empty;
    private string Render(string title, string body) => $$"""
        <!doctype html>
        <html lang="{{L("ru", "en")}}">
        <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>{{title}} · FoodDiary</title>
        <style>{{Style}}</style>
        </head>
        <body><main><h1>{{title}}</h1>{{body}}</main></body>
        </html>
        """;

    private static void AddDetail(StringBuilder details, string label, string value) =>
        details.Append("<dt>").Append(label).Append("</dt><dd>").Append(Text(value)).Append("</dd>");

    private string Date(DateTimeOffset? value) =>
        value?.UtcDateTime.ToString("yyyy-MM-dd HH:mm:ss 'UTC'", CultureInfo.InvariantCulture) ?? L("Нет", "None");

    private string L(string ru, string en) => russian ? ru : en;

    private static string Text(string value) => HtmlEncoder.Default.Encode(value);
}
