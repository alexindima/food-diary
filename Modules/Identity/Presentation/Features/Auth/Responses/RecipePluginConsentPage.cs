using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using FoodDiary.Modules.Identity.Application.Authentication.Services;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Presentation.Api.Policies;
using Microsoft.AspNetCore.Antiforgery;
using OpenIddict.Abstractions;

namespace FoodDiary.Modules.Identity.Presentation.Features.Auth.Responses;

internal static class RecipePluginConsentPage {
    private const string BrandIconPath = "/assets/images/header/logo.svg";

    // Use the FoodDiary auth shell's blue palette, neutral surface and touch-sized controls.
    private static readonly string Styles = """
        :root {
            color-scheme: light;
            --blue-50: #eff6ff;
            --blue-600: #2563eb;
            --blue-700: #1d4ed8;
            --text: #0f172a;
            --muted: #475569;
            --border: #dbe3ef;
            font: 1rem/1.5 system-ui, sans-serif;
            color: var(--text);
            background: #f1f5f9;
        }
        *, *::before, *::after { box-sizing: border-box; }
        body {
            margin: 0;
            min-height: 100vh;
            min-height: 100dvh;
            display: grid;
            place-items: center;
            padding: max(1.5rem, env(safe-area-inset-top)) 1rem max(1.5rem, env(safe-area-inset-bottom));
            background: linear-gradient(180deg, #e6efff, #f1f5f9 65%);
        }
        .consent-card {
            width: min(100%, 30rem);
            padding: clamp(1.5rem, 5vw, 2.25rem);
            border: 1px solid var(--border);
            border-radius: 1rem;
            background: #fff;
            box-shadow: 0 8px 24px rgb(15 23 42 / 8%);
        }
        .brand {
            display: flex;
            align-items: center;
            gap: .625rem;
            margin-bottom: 1.25rem;
            font-weight: 700;
        }
        .brand img { display: block; }
        h1 {
            margin: 0;
            max-width: 17ch;
            font-size: clamp(1.625rem, 5vw, 2rem);
            line-height: 1.16;
            letter-spacing: -.025em;
        }
        .lead, .hint { margin: .75rem 0 0; color: var(--muted); }
        .permissions {
            margin: 1.25rem 0 1.5rem;
            padding: 0;
            border: 1px solid var(--border);
            border-radius: .75rem;
            background: #f8fafc;
            list-style: none;
        }
        .permissions li {
            display: flex;
            align-items: center;
            gap: .75rem;
            min-height: 3rem;
            padding: .625rem .875rem;
            font-size: .9375rem;
            font-weight: 600;
        }
        .permissions li + li { border-top: 1px solid var(--border); }
        .permission-mark {
            display: grid;
            flex: 0 0 1.5rem;
            height: 1.5rem;
            place-items: center;
            border-radius: 50%;
            background: var(--blue-50);
        }
        .permission-mark::before {
            content: "";
            width: .62rem;
            height: .36rem;
            border: solid var(--blue-700);
            border-width: 0 0 2px 2px;
            transform: translateY(-1px) rotate(-45deg);
        }
        .actions { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .75rem; }
        .button {
            display: inline-grid;
            min-height: 3rem;
            place-items: center;
            padding: .625rem 1.125rem;
            border: 1px solid var(--border);
            border-radius: .75rem;
            background: #fff;
            color: var(--text);
            font: inherit;
            font-weight: 650;
            text-align: center;
            text-decoration: none;
            cursor: pointer;
        }
        .button:hover { background: #f1f5f9; }
        .button.primary { border-color: var(--blue-600); background: var(--blue-600); color: #fff; }
        .button.primary:hover { border-color: var(--blue-700); background: var(--blue-700); }
        .button:focus-visible { outline: 3px solid var(--blue-700); outline-offset: 3px; }
        .standalone-action { margin-top: 1.25rem; width: 100%; }
        .handoff { text-align: center; }
        .handoff .brand {
            width: fit-content;
            margin: 0 auto 1.25rem;
            padding: .375rem .875rem;
            border-radius: .875rem;
            background: var(--blue-50);
        }
        .handoff h1 { max-width: none; }
        @media (max-width: 28rem) {
            .actions { grid-template-columns: 1fr; gap: .5rem; }
        }
        """.ReplaceLineEndings("\n");

    private static readonly string[] AuthorizationParameters = [
        "client_id", "redirect_uri", "response_type", "response_mode", "scope", "state",
        "code_challenge", "code_challenge_method",
    ];

    public static string StyleSource { get; } = $"'sha256-{Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(Styles)))}'";

    public static string Render(OpenIddictRequest request, AntiforgeryTokenSet tokens, string decisionField, bool admin = false) {
        bool russian = IsRussian();
        string lead = (admin, russian) switch {
            (true, true) => "Разрешить Codex доступ к выбранным функциям админки?",
            (true, false) => "Allow Codex to access these admin features?",
            (false, true) => "Разрешить ChatGPT следующие действия в твоём аккаунте?",
            _ => "Allow ChatGPT to take these actions in your account?",
        };
        StringBuilder page = Open(russian, admin: admin);
        page.Append("<p class=\"lead\">")
            .Append(lead)
            .Append("</p><ul class=\"permissions\" role=\"list\">");
        if (admin) {
            AppendAdminPermissions(page, request, russian);
        } else {
            AppendRecipePermissions(page, request, russian);
        }
        page.Append("</ul><form class=\"actions\" method=\"post\" action=\"").Append(RecipePluginAccess.AuthorizationPath).Append("\">");
        foreach (string name in AuthorizationParameters) {
            if ((string?)request.GetParameter(name) is { } value) {
                AppendHidden(page, name, value);
            }
        }
        if (request.GetResources() is [string resource]) {
            AppendHidden(page, "resource", resource);
        }
        AppendHidden(page, tokens.FormFieldName, tokens.RequestToken ??
            throw new InvalidOperationException("A consent form requires an antiforgery token."));
        AppendButton(page, "button primary", decisionField, "approve", russian ? "Разрешить" : "Allow");
        AppendButton(page, "button", decisionField, "deny", russian ? "Отмена" : "Cancel");
        return page.Append("</form></main></body></html>").ToString();
    }

    public static string SignIn(Uri webOrigin, bool admin = false) {
        bool russian = IsRussian();
        string confirmationMinutes = PrivilegedSessionService.ConfirmationLifetime.TotalMinutes.ToString(CultureInfo.InvariantCulture);
        string hint = (admin, russian) switch {
            (true, true) => $"Подключить Codex можно в течение {confirmationMinutes} минут после входа в FoodDiary " +
                "под разрешённой учётной записью администратора с паролем или через Google. " +
                "Если ты уже вошёл, выйди из аккаунта и войди снова. Затем вернись на эту вкладку, обнови её и нажми «Разрешить».",
            (true, false) => $"You can connect Codex for up to {confirmationMinutes} minutes after signing in to FoodDiary " +
                "with the authorized administrator account using your password or Google. " +
                "If you are already signed in, sign out and sign in again. Then return to this tab, reload it, and select Allow.",
            (false, true) => "После входа обнови эту страницу.",
            _ => "After signing in, reload this page.",
        };
        string action = russian ? "Войти в FoodDiary" : "Sign in to FoodDiary";
        Uri signIn = new(webOrigin, "/?auth=login");
        StringBuilder page = Open(russian, admin: admin);
        page.Append("<a class=\"button primary standalone-action\" target=\"_blank\" rel=\"noopener noreferrer\" href=\"")
            .Append(HtmlEncoder.Default.Encode(signIn.AbsoluteUri)).Append("\">")
            .Append(action)
            .Append("</a><p class=\"hint\">")
            .Append(hint)
            .Append("</p>");
        return page.Append("</main></body></html>").ToString();
    }

    public static string Continue(Uri destination, bool admin = false) {
        bool russian = IsRussian();
        string link = HtmlEncoder.Default.Encode(destination.AbsoluteUri);
        StringBuilder page = Open(russian, link, admin);
        if (admin) {
            page.Append("<p class=\"hint\">")
                .Append(russian ? "Если переход не сработает, нажми кнопку ниже." : "If you are not redirected, use the button below.")
                .Append("</p>");
        }

        return page.Append("<a class=\"button primary standalone-action\" rel=\"noreferrer\" href=\"").Append(link).Append("\">")
            .Append(russian ? "Вернуться в " : "Return to ")
            .Append(admin ? "Codex" : "ChatGPT")
            .Append("</a></main></body></html>").ToString();
    }

    private static bool IsRussian() => CultureInfo.CurrentUICulture.TwoLetterISOLanguageName is "ru";

    private static StringBuilder Open(bool russian, string? redirectLink = null, bool admin = false) {
        bool adminHandoff = admin && redirectLink is not null;
        string title = (admin, russian) switch {
            (true, true) when adminHandoff => "Возвращаемся в Codex",
            (true, false) when adminHandoff => "Returning to Codex",
            (true, true) => "Подключить Codex к админке FoodDiary",
            (true, false) => "Connect Codex to FoodDiary Admin",
            (false, true) => "Подключить ChatGPT к FoodDiary",
            _ => "Connect ChatGPT to FoodDiary",
        };
        StringBuilder page = new StringBuilder("<!doctype html><html lang=\"")
            .Append(russian ? "ru" : "en")
            .Append("\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>")
            .Append(title).Append("</title>")
            .Append("<link rel=\"icon\" type=\"image/svg+xml\" href=\"").Append(BrandIconPath).Append("\">")
            .Append("<link rel=\"alternate icon\" type=\"image/x-icon\" href=\"/assets/images/favicon.ico\">");
        if (redirectLink is not null) {
            page.Append("<meta http-equiv=\"refresh\" content=\"0;url=").Append(redirectLink).Append("\">");
        }
        return page.Append("<style>").Append(Styles).Append("</style></head><body>")
            .Append("<main class=\"").Append(adminHandoff ? "consent-card handoff" : "consent-card")
            .Append("\" aria-labelledby=\"consent-title\">")
            .Append("<div class=\"brand\"><img src=\"").Append(BrandIconPath).Append("\" width=\"36\" height=\"43\" alt=\"\">FoodDiary</div>")
            .Append("<h1 id=\"consent-title\">").Append(title).Append("</h1>");
    }

    private static void AppendPermission(StringBuilder page, string label) =>
        page.Append("<li><span class=\"permission-mark\" aria-hidden=\"true\"></span>").Append(label).Append("</li>");

    private static void AppendRecipePermissions(StringBuilder page, OpenIddictRequest request, bool russian) {
        if (request.HasScope(RecipePluginAccess.RecipeScope)) {
            AppendPermission(page, russian ? "Сохранять личные рецепты" : "Save private recipes");
        }
        if (request.HasScope(RecipePluginAccess.CreateRecipesWithCoverScope)) {
            AppendPermission(page, russian ? "Сохранять личные рецепты с выбранными изображениями" : "Save private recipes with selected images");
        }
        if (request.HasScope(RecipePluginAccess.ReadProductsScope)) {
            AppendPermission(page, russian ? "Искать продукты в вашем каталоге и общем каталоге" : "Search your products and the public product catalog");
        }
        if (request.HasScope(RecipePluginAccess.CreateProductsScope)) {
            AppendPermission(page, russian ? "Создавать личные продукты" : "Create private products");
        }
        if (request.HasScope(RecipePluginAccess.LogMealsScope)) {
            AppendPermission(page, russian ? "Записывать приёмы пищи в ваш дневник" : "Log meals in your diary");
        }
        if (request.HasScope(RecipePluginAccess.LogWaterScope)) {
            AppendPermission(page, russian ? "Записывать воду в ваш дневник" : "Log water in your diary");
        }
        if (request.HasScope(RecipePluginAccess.ReadDiaryEntriesScope)) {
            AppendPermission(page, russian ? "Читать записи еды и воды в вашем дневнике" : "Read food and water entries in your diary");
        }
        if (request.HasScope(RecipePluginAccess.UpdateMealsScope)) {
            AppendPermission(page, russian ? "Исправлять записи о приёмах пищи" : "Correct meals in your diary");
        }
        if (request.HasScope(RecipePluginAccess.UpdateWaterScope)) {
            AppendPermission(page, russian ? "Исправлять записи о воде" : "Correct water entries in your diary");
        }
        if (request.HasScope(RecipePluginAccess.ReadDaySummaryScope)) {
            AppendPermission(page, russian ? "Читать дневную сводку питания и воды" : "Read daily food and water totals");
        }
        if (request.HasScope(RecipePluginAccess.ShoppingListScope)) {
            AppendPermission(page, russian ? "Создавать списки покупок" : "Create shopping lists");
        }
        if (request.HasScope(RecipePluginAccess.ReadRecipesScope)) {
            AppendPermission(page, russian ? "Читать ваши рецепты" : "Read your saved recipes");
        }
        if (request.HasScope(RecipePluginAccess.ReadShoppingListsScope)) {
            AppendPermission(page, russian ? "Читать ваши списки покупок" : "Read your shopping lists");
        }
        if (request.HasScope(RecipePluginAccess.UpdateShoppingListsScope)) {
            AppendPermission(page, russian ? "Добавлять и отмечать позиции в ваших списках покупок" : "Add and check items in your shopping lists");
        }
    }

    private static void AppendAdminPermissions(StringBuilder page, OpenIddictRequest request, bool russian) {
        if (request.HasScope(AdminMcpAccess.ReadMailScope)) {
            AppendPermission(page, russian ? "Читать входящую почту FoodDiary" : "Read FoodDiary inbox messages");
        }
        if (request.HasScope(AdminMcpAccess.ReadUsersScope)) {
            AppendPermission(page, russian ? "Искать учётные записи" : "Look up accounts");
        }
        if (request.HasScope(AdminMcpAccess.DeactivateUserScope)) {
            AppendPermission(page, russian ? "Подготавливать деактивацию учётных записей" : "Prepare account deactivation");
        }
        if (request.HasScope(AdminMcpAccess.WritePremiumScope)) {
            AppendPermission(page, russian ? "Подготавливать выдачу или продление Premium" : "Prepare manual Premium grants or extensions");
        }
        if (request.HasScope(AdminMcpAccess.ApplyPremiumScope)) {
            AppendPermission(page, russian
                ? "Выдавать и продлевать ручной Premium без подтверждения в админке, в том числе для своей учётной записи"
                : "Grant or extend manual Premium without browser confirmation, including for your own account");
        }
        if (request.HasScope(AdminMcpAccess.ReadSupportScope)) {
            AppendPermission(page, russian ? "Читать статус аккаунта и источники Premium" : "Read account status and Premium sources");
        }
        if (request.HasScope(AdminMcpAccess.ReadReportsScope)) {
            AppendPermission(page, russian ? "Читать статистику регистраций и сводку аудита" : "Read registration statistics and the audit summary");
        }
        if (request.HasScope(AdminMcpAccess.RunSmokeScope)) {
            AppendPermission(page, russian ? "Проверять вход и дневник под тестовым аккаунтом" : "Check sign-in and the diary using the test account");
        }
        if (request.HasScope(AdminMcpAccess.CreateQaAccountScope)) {
            AppendPermission(page, russian ? "Подготавливать создание тестовых аккаунтов" : "Prepare test account creation");
        }
        if (request.HasScope(AdminMcpAccess.ReadFeedbackScope)) {
            AppendPermission(page, russian ? "Подбирать получателей запроса отзыва о дневнике" : "Find recipients for diary feedback requests");
        }
    }

    private static void AppendHidden(StringBuilder page, string name, string value) =>
        page.Append("<input type=\"hidden\" name=\"").Append(HtmlEncoder.Default.Encode(name))
            .Append("\" value=\"").Append(HtmlEncoder.Default.Encode(value)).Append("\">");

    private static void AppendButton(StringBuilder page, string classes, string name, string value, string label) =>
        page.Append("<button class=\"").Append(classes).Append("\" type=\"submit\" name=\"").Append(HtmlEncoder.Default.Encode(name))
            .Append("\" value=\"").Append(HtmlEncoder.Default.Encode(value)).Append("\">")
            .Append(label).Append("</button>");
}
