using FoodDiary.Presentation.Api.Controllers;
using System.Reflection;
using System.Diagnostics;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Modules.Billing.Presentation.Controllers;
using FoodDiary.Modules.Billing.Presentation.Security;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using System.Globalization;

namespace FoodDiary.Presentation.Api.Tests;

[ExcludeFromCodeCoverage]
public sealed class ControllerConventionsTests {
    [Fact]
    public void StarsTransport_RequiresItsReviewedBotAuthenticationFilter() {
        Type controller = typeof(TelegramStarsController);
        Assert.NotNull(controller.GetCustomAttribute<AllowAnonymousAttribute>());
        Assert.Equal(typeof(TelegramStarsBotAuthorizationFilter), Assert.Single(controller.GetCustomAttributes<ServiceFilterAttribute>()).ServiceType);
        Assert.Equal("api/v{version:apiVersion}/billing/telegram-stars/updates", controller.GetCustomAttribute<RouteAttribute>()?.Template);
    }

    [Fact]
    public void FeatureControllers_HaveApiControllerAttribute() {
        string?[] violations = [.. GetFeatureControllerTypes()
            .Where(type => type.GetCustomAttribute<ApiControllerAttribute>() is null)
            .Select(type => type.FullName)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void FeatureControllerActions_ReturnTaskOfActionResult() {
        string[] violations = [.. GetFeatureControllerTypes()
            .SelectMany(GetActionMethods)
            .Where(method => !IsNonStandardInfrastructureController(method.DeclaringType))
            .Where(method => method.ReturnType != typeof(Task<IActionResult>))
            .Select(FormatMethodName)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void FeatureControllers_DoNotExposeMoreThanEightActions() {
        string[] violations = [.. GetFeatureControllerTypes()
            .Select(type => new {
                Type = type,
                ActionCount = GetActionMethods(type).Length,
            })
            .Where(static entry => entry.ActionCount > 8)
            .Select(entry => string.Create(CultureInfo.InvariantCulture, $"{entry.Type.FullName} ({entry.ActionCount} actions)"))];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void FeatureControllerActions_DeclareProducesResponseTypes() {
        string[] violations = [.. GetFeatureControllerTypes()
            .SelectMany(GetActionMethods)
            .Where(method => !IsNonStandardInfrastructureController(method.DeclaringType))
            .Where(method => !method.GetCustomAttributes<ProducesResponseTypeAttribute>().Any())
            .Select(FormatMethodName)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void FeatureControllerActions_UseStandardApiErrorContract_ForExplicitErrorResponses() {
        string[] violations = [.. GetFeatureControllerTypes()
            .SelectMany(GetActionMethods)
            .SelectMany(method => method.GetCustomAttributes<ProducesResponseTypeAttribute>()
                .Where(attribute => attribute.StatusCode >= 400)
                .Where(attribute => attribute.Type != typeof(ApiErrorHttpResponse))
                .Select(_ => FormatMethodName(method)))
            .Distinct(StringComparer.Ordinal)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void AuthFeatureControllers_UseExpectedRoutePrefixes() {
        var expectedRoutes = new Dictionary<string, string>(StringComparer.Ordinal) {
            ["AdminSsoController"] = "api/v{version:apiVersion}/auth/admin-sso",
            ["AuthImpersonationController"] = "api/v{version:apiVersion}/auth/impersonation",
            ["AuthEmailCodeController"] = "api/v{version:apiVersion}/auth/email-code",
            ["AuthFacebookController"] = "api/v{version:apiVersion}/auth/facebook",
            ["AuthPasskeysController"] = "api/v{version:apiVersion}/auth/passkeys",
            ["AuthPasswordController"] = "api/v{version:apiVersion}/auth/password-reset",
            ["AuthSessionController"] = "api/v{version:apiVersion}/auth",
            ["AuthSessionLifecycleController"] = "api/v{version:apiVersion}/auth",
            ["BrowserSessionController"] = "api/v{version:apiVersion}/auth/session",
            ["AuthTelegramController"] = "api/v{version:apiVersion}/auth/telegram",
            ["AuthTelegramBackupEmailController"] = "api/v{version:apiVersion}/auth/telegram",
            ["AuthTelegramOnboardingController"] = "api/v{version:apiVersion}/auth/telegram",
            ["AuthTelegramUnlinkController"] = "api/v{version:apiVersion}/auth/telegram/unlink/oidc",
            ["TelegramOperationsController"] = "api/v{version:apiVersion}/auth/telegram/bot/operations",
        };

        Type[] authControllers = [.. GetFeatureControllerTypes()
            .Where(type => string.Equals(type.Namespace, "FoodDiary.Modules.Identity.Presentation.Features.Auth.Controllers", StringComparison.Ordinal))
            .OrderBy(type => type.Name, StringComparer.Ordinal)];

        Dictionary<string, string> actualRoutes = authControllers.ToDictionary(
            type => type.Name,
            type => type.GetCustomAttribute<RouteAttribute>()?.Template ?? string.Empty,
            StringComparer.Ordinal);

        Assert.Equal(expectedRoutes, actualRoutes);
    }

    [Fact]
    public void FeatureControllerBodyParameters_UsePresentationHttpRequestTypes() {
        string[] violations = [.. GetFeatureControllerTypes()
            .SelectMany(GetActionMethods)
            .SelectMany(method => method.GetParameters()
                .Where(parameter => parameter.GetCustomAttribute<FromBodyAttribute>() is not null)
                .Where(parameter => !IsPresentationHttpRequestType(parameter.ParameterType))
                .Select(parameter => $"{FormatMethodName(method)} parameter {parameter.Name}"))];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void FeatureControllerHttpRequestParameters_ExplicitlyUseFromBody() {
        string[] violations = [.. GetFeatureControllerTypes()
            .SelectMany(GetActionMethods)
            .SelectMany(method => method.GetParameters()
                .Where(parameter => IsPresentationHttpRequestType(parameter.ParameterType))
                .Where(parameter => parameter.GetCustomAttribute<FromBodyAttribute>() is null)
                .Select(parameter => $"{FormatMethodName(method)} parameter {parameter.Name}"))];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void FeatureControllerComplexQueryParameters_UsePresentationHttpQueryTypes() {
        string[] violations = [.. GetFeatureControllerTypes()
            .SelectMany(GetActionMethods)
            .SelectMany(method => method.GetParameters()
                .Where(parameter => parameter.GetCustomAttribute<FromQueryAttribute>() is not null)
                .Where(parameter => !IsSimpleTransportScalar(parameter.ParameterType))
                .Where(parameter => !IsPresentationHttpQueryType(parameter.ParameterType))
                .Select(parameter => $"{FormatMethodName(method)} parameter {parameter.Name}"))];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void NonAuthFeatureControllers_RequireAuthorizationAtControllerLevel() {
        string?[] violations = [.. GetFeatureControllerTypes()
            .Where(type => !string.Equals(type.Namespace, "FoodDiary.Modules.Identity.Presentation.Features.Auth.Controllers", StringComparison.Ordinal))
            .Where(type => !IsAnonymousInfrastructureController(type))
            .Where(type => !type.IsAssignableTo(typeof(AuthorizedController)))
            .Where(type => type.GetCustomAttribute<AuthorizeAttribute>() is null)
            .Select(type => type.FullName)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void NonAuthFeatureActions_DoNotDocumentUnauthorizedOrForbiddenResponses_Manually() {
        string[] violations = [.. GetFeatureControllerTypes()
            .SelectMany(GetActionMethods)
            .Where(method => !string.Equals(method.DeclaringType?.Namespace, "FoodDiary.Modules.Identity.Presentation.Features.Auth.Controllers", StringComparison.Ordinal))
            .Where(method => !IsStarsBotController(method.DeclaringType))
            .Where(DeclaresProtectedResponses)
            .Select(FormatMethodName)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void AllowAnonymous_IsUsedOnlyInAuthFeature() {
        string[] violations = [.. GetFeatureControllerTypes()
            .SelectMany(GetActionMethods)
            .Where(method => !IsAnonymousInfrastructureController(method.DeclaringType))
            .Where(method => method.GetCustomAttribute<AllowAnonymousAttribute>() is not null)
            .Where(method => !string.Equals(method.DeclaringType?.Namespace, "FoodDiary.Modules.Identity.Presentation.Features.Auth.Controllers", StringComparison.Ordinal))
            .Select(FormatMethodName)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void AllowAnonymous_UsageMatchesReviewedAllowlist() {
        string[] expected = [
            "AdminSsoController.AdminGoogleLogin",
            "AdminSsoController.AdminPasswordLogin",
            "AdminSsoController.AdminSsoExchange",
            "AuthEmailCodeController.LoginWithEmailCode",
            "AuthEmailCodeController.RequestEmailLoginCode",
            "AuthFacebookController.Configuration",
            "AuthFacebookController.Login",
            "AuthFacebookController.Start",
            "AuthImpersonationController.ExchangeImpersonation",
            "AuthPasskeysController.BeginPasskeyLogin",
            "AuthPasskeysController.LoginWithPasskey",
            "AuthPasswordController.ConfirmPasswordReset",
            "AuthPasswordController.RequestPasswordReset",
            "AuthSessionController.GoogleLogin",
            "AuthSessionController.Login",
            "AuthSessionController.Refresh",
            "AuthSessionController.Register",
            "AuthSessionController.RestoreAccount",
            "AuthSessionController.VerifyEmail",
            "AuthSessionLifecycleController.Logout",
            // The emailed one-time proof can be opened before signing in to the target diary.
            "AuthTelegramBackupEmailController.VerifyBackupEmail",
            "AuthTelegramController.TelegramBotAuth",
            "AuthTelegramController.TelegramLoginWidget",
            "AuthTelegramController.TelegramVerify",
            "AuthTelegramOnboardingController.Begin",
            "AuthTelegramOnboardingController.Complete",
            "AuthTelegramOnboardingController.Configuration",
            "AuthTelegramOnboardingController.ExchangeOidc",
            "AuthTelegramOnboardingController.StartOidc",
            "BillingWebhookController",
            "BrowserSessionController.Restore",
            "LogsController",
            "MarketingAttributionController.Create",
            "PublicProductsController",
            "PublicRecipesController",
            "TelegramOperationsController",
            "TelegramStarsController",
            "VersionController",
        ];
        string[] actual = [.. GetControllerSyntaxTrees()
            .SelectMany(static tree => tree.GetRoot().DescendantNodes()
                .Where(static node => node is ClassDeclarationSyntax or MethodDeclarationSyntax)
                .Where(static node => node.ChildNodes().OfType<AttributeListSyntax>()
                    .SelectMany(static list => list.Attributes)
                    .Any(static attribute => string.Equals(attribute.Name.ToString(), "AllowAnonymous", StringComparison.Ordinal)))
                .Select(static node => node switch {
                    ClassDeclarationSyntax declaration => declaration.Identifier.ValueText,
                    MethodDeclarationSyntax method => $"{method.FirstAncestorOrSelf<ClassDeclarationSyntax>()!.Identifier.ValueText}.{method.Identifier.ValueText}",
                    _ => throw new UnreachableException(),
                }))
            .Order(StringComparer.Ordinal)];

        Assert.Equal(expected, actual);
    }

    [Fact]
    public void SimpleFeatureControllers_UseBaseControllerHelpers_InsteadOfDirectMediatorSend() {
        string[] violations = [.. GetControllerSyntaxTrees()
            .Where(tree => tree.GetRoot()
                .DescendantNodes()
                .OfType<InvocationExpressionSyntax>()
                .Any(static invocation => invocation.Expression is IdentifierNameSyntax { Identifier.ValueText: "Send" }))
            .Select(static tree => Path.GetFileName(tree.FilePath))
            .Order(StringComparer.Ordinal)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void FeatureControllerActions_AreExpressionBodied() {
        string[] violations = [.. GetControllerSyntaxTrees()
            .SelectMany(static tree => tree.GetRoot().DescendantNodes().OfType<MethodDeclarationSyntax>())
            .Where(static method => method.AttributeLists
                .SelectMany(static list => list.Attributes)
                .Any(static attribute => attribute.Name.ToString().StartsWith("Http", StringComparison.Ordinal)))
            .Where(static method => method.ExpressionBody is null)
            .Select(static method => method.Identifier.ValueText)
            .Order(StringComparer.Ordinal)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void FeatureControllers_DoNotUseControllerTokenInRoutes() {
        string?[] violations = [.. GetFeatureControllerTypes()
            .Where(type => type.GetCustomAttribute<RouteAttribute>()?.Template?.Contains("[controller]", StringComparison.OrdinalIgnoreCase) is true)
            .Select(type => type.FullName)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void HttpGetActions_DoNotDeclareCreatedResponses() {
        string[] violations = [.. GetFeatureControllerTypes()
            .SelectMany(GetActionMethods)
            .Where(method => method.GetCustomAttributes<HttpGetAttribute>().Any())
            .Where(method => method.GetCustomAttributes<ProducesResponseTypeAttribute>()
                .Any(attribute => attribute.StatusCode == StatusCodes.Status201Created))
            .Select(FormatMethodName)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void HandleCreatedActions_DeclareCreatedResponses() {
        string[] violations = [.. GetControllerSyntaxTrees()
            .SelectMany(tree => GetHandleCreatedMethods(tree)
                .Select(methodName => (tree, methodName)))
            .Where(tuple => {
                Type? controllerType = PresentationTestDiscovery.GetTypes()
                    .FirstOrDefault(type => string.Equals(Path.GetFileName(tuple.tree.FilePath), $"{type.Name}.cs", StringComparison.Ordinal));

                if (controllerType is null) {
                    return true;
                }

                MethodInfo? method = GetActionMethods(controllerType)
                    .SingleOrDefault(candidate => string.Equals(candidate.Name, tuple.methodName, StringComparison.Ordinal));

                return method?.GetCustomAttributes<ProducesResponseTypeAttribute>()
                    .All(attribute => attribute.StatusCode != StatusCodes.Status201Created) != false;
            })
            .Select(tuple => $"{Path.GetFileNameWithoutExtension(tuple.tree.FilePath)}.{tuple.methodName}")];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void FeatureControllerActions_DoNotDocumentInternalServerError_Manually() {
        string[] violations = [.. GetFeatureControllerTypes()
            .SelectMany(GetActionMethods)
            .Where(method => method.GetCustomAttributes<ProducesResponseTypeAttribute>()
                .Any(attribute => attribute.StatusCode == StatusCodes.Status500InternalServerError))
            .Select(FormatMethodName)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void FeatureControllers_DoNotReferenceApplicationTypesDirectly() {
        string[] violations = [.. GetControllerSyntaxTrees()
            .Where(static tree => !IsAllowedApplicationAbstractionReference(tree.FilePath))
            .Where(static tree => ReferencesApplicationTypes(tree))
            .Select(static tree => Path.GetFileName(tree.FilePath))
            .Order(StringComparer.Ordinal)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Theory]
    [InlineData("*HttpRequest.cs", "Requests")]
    [InlineData("*HttpQuery.cs", "Requests")]
    [InlineData("*HttpResponse.cs", "Responses")]
    [InlineData("*HttpMappings.cs", "Mappings")]
    [InlineData("*HttpQueryMappings.cs", "Mappings")]
    [InlineData("*HttpResponseMappings.cs", "Mappings")]
    public void FeatureTransportFiles_LiveInExpectedFolders(string filePattern, string expectedFolderName) {
        string[] violations = [.. PresentationTestDiscovery.GetPresentationRoots()
            .SelectMany(presentationRoot => Directory.GetFiles(PresentationTestDiscovery.GetFeatureSourceRoot(presentationRoot), filePattern, SearchOption.AllDirectories))
            .Where(path => !string.Equals(Path.GetFileName(Path.GetDirectoryName(path)), expectedFolderName, StringComparison.Ordinal))
            .Select(static path => Path.GetRelativePath(Directory.GetCurrentDirectory(), path))
            .Order(StringComparer.Ordinal)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void FeatureTransportFiles_LiveWithinReviewedSourceRoots() {
        string[] patterns = [
            "*HttpRequest.cs",
            "*HttpQuery.cs",
            "*HttpResponse.cs",
            "*HttpMappings.cs",
            "*HttpQueryMappings.cs",
            "*HttpResponseMappings.cs",
        ];

        string[] violations = [.. patterns
            .SelectMany(pattern => PresentationTestDiscovery.GetPresentationRoots()
                .SelectMany(presentationRoot => Directory.GetFiles(presentationRoot, pattern, SearchOption.AllDirectories)))
            .Where(path => !path.Contains($"{Path.DirectorySeparatorChar}bin{Path.DirectorySeparatorChar}", StringComparison.Ordinal))
            .Where(path => !path.Contains($"{Path.DirectorySeparatorChar}obj{Path.DirectorySeparatorChar}", StringComparison.Ordinal))
            .Where(path => !path.Contains($"{Path.DirectorySeparatorChar}Features{Path.DirectorySeparatorChar}", StringComparison.Ordinal)
                && !PresentationTestDiscovery.GetPresentationRoots()
                    .Any(root => !File.Exists(Path.Combine(root, "FoodDiary.Presentation.Api.csproj"))
                        && path.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)))
            .Where(path => Path.GetFileName(path) is not nameof(ApiErrorHttpResponse) + ".cs"
                and not "PagedHttpResponse.cs"
                and not "PagedHttpResponseMappings.cs"
                and not "EnumerableHttpResponseMappings.cs")
            .Where(path => !path.EndsWith(Path.Combine("FoodDiary.Presentation.Api", "Requests", "CursorPaginationHttpQuery.cs"), StringComparison.OrdinalIgnoreCase)
                && !path.EndsWith(Path.Combine("FoodDiary.Presentation.Api", "Requests", "OffsetPaginationHttpQuery.cs"), StringComparison.OrdinalIgnoreCase))
            .Select(static path => Path.GetRelativePath(Directory.GetCurrentDirectory(), path))
            .Order(StringComparer.Ordinal)];

        Assert.True(violations.Length == 0, string.Join(Environment.NewLine, violations));
    }

    private static IEnumerable<SyntaxTree> GetControllerSyntaxTrees() {
        return PresentationTestDiscovery.GetPresentationRoots()
            .SelectMany(static presentationRoot => Directory.GetFiles(PresentationTestDiscovery.GetFeatureSourceRoot(presentationRoot), "*Controller.cs", SearchOption.AllDirectories))
            .Select(static path => CSharpSyntaxTree.ParseText(File.ReadAllText(path), path: path));
    }

    [Theory]
    [InlineData("using FoodDiary.Application.Admin;", true)]
    [InlineData("using FoodDiary.Modules.Admin.Application.Models;", true)]
    [InlineData("using App = FoodDiary.Modules.Admin.Application;", true)]
    [InlineData("using static FoodDiary.Modules.Admin.Application.Helper;", true)]
    [InlineData("class C { global::FoodDiary.Modules.Admin.Application.Models.Model field; }", true)]
    [InlineData("class C { FoodDiary.Application.Admin.Model field; }", true)]
    [InlineData("using FoodDiary.Modules.Admin.Contracts;", false)]
    [InlineData("using FoodDiary.Modules.Admin.Presentation.Requests;", false)]
    [InlineData("using FoodDiary.Modules.Admin.ApplicationHelpers;", false)]
    [InlineData("using FoodDiary.ApplicationHelpers;", false)]
    public void ApplicationReferenceDetection_RecognizesLegacyAndModuleNamespaces(string source, bool expected) {
        Assert.Equal(expected, ReferencesApplicationTypes(CSharpSyntaxTree.ParseText(source)));
    }

    private static bool ReferencesApplicationTypes(SyntaxTree tree) =>
        tree.GetRoot().DescendantNodes().OfType<NameSyntax>()
            .Any(static name => IsApplicationName(name.ToString()));

    private static bool IsApplicationName(string name) {
        string[] parts = name.Replace("global::", string.Empty, StringComparison.Ordinal).Split('.');
        return parts is ["FoodDiary", "Application", ..] or ["FoodDiary", "Modules", _, "Application", ..];
    }

    private static bool IsAllowedApplicationAbstractionReference(string filePath) =>
        Path.GetFileName(filePath) is "NotificationsController.cs" or "NotificationPushController.cs";

    private static IEnumerable<string> GetHandleCreatedMethods(SyntaxTree tree) =>
        tree.GetRoot()
            .DescendantNodes()
            .OfType<MethodDeclarationSyntax>()
            .Where(static method => method.DescendantNodes()
                .OfType<InvocationExpressionSyntax>()
                .Any(invocation => invocation.Expression is IdentifierNameSyntax { Identifier.ValueText: "HandleCreated" }))
            .Select(static method => method.Identifier.ValueText);

    [Fact]
    public void NormalizedModuleControllers_RemainInConventionCoverage() {
        Assert.Contains(GetFeatureControllerTypes(), type => string.Equals(type.Name, "CyclesController", StringComparison.Ordinal));
        Assert.Contains(GetControllerSyntaxTrees(), tree => string.Equals(Path.GetFileName(tree.FilePath), "CyclesController.cs", StringComparison.Ordinal));
        Assert.Contains(GetFeatureControllerTypes(), type => string.Equals(type.Name, "AdminUsersController", StringComparison.Ordinal));
        Assert.Contains(GetFeatureControllerTypes(), type => string.Equals(type.Name, "BillingController", StringComparison.Ordinal));
        Assert.Contains(GetFeatureControllerTypes(), type => string.Equals(type.Name, "ContentReportsController", StringComparison.Ordinal));
        Assert.Contains(GetControllerSyntaxTrees(), tree => string.Equals(Path.GetFileName(tree.FilePath), "ContentReportsController.cs", StringComparison.Ordinal));
        Assert.Contains(GetFeatureControllerTypes(), type => string.Equals(type.Name, "BillingWebhookController", StringComparison.Ordinal));
        Assert.Contains(GetControllerSyntaxTrees(), tree => string.Equals(Path.GetFileName(tree.FilePath), "AdminUsersController.cs", StringComparison.Ordinal));
    }
    [Fact]
    public void AiControllers_RemainInConventionCoverage() {
        Assert.Contains(GetFeatureControllerTypes(), type => string.Equals(type.Name, "AiFoodController", StringComparison.Ordinal));
        Assert.Contains(GetControllerSyntaxTrees(), tree => string.Equals(Path.GetFileName(tree.FilePath), "AiFoodController.cs", StringComparison.Ordinal));
    }

    private static Type[] GetFeatureControllerTypes() =>
        [.. PresentationTestDiscovery.GetTypes()
            .Where(type => type is { IsAbstract: false, IsClass: true })
            .Where(type => type.IsAssignableTo(typeof(ControllerBase)))
            .Where(type => type.Name.EndsWith("Controller", StringComparison.Ordinal))];

    private static MethodInfo[] GetActionMethods(Type controllerType) =>
        [.. controllerType.GetMethods(BindingFlags.Instance | BindingFlags.Public | BindingFlags.DeclaredOnly).Where(method => method.GetCustomAttributes<HttpMethodAttribute>().Any())];

    private static bool DeclaresProtectedResponses(MethodInfo method) =>
        method.GetCustomAttributes<ProducesResponseTypeAttribute>()
            .Any(attribute => attribute.StatusCode is 401 or 403);

    private static bool IsPresentationHttpRequestType(Type type) =>
        PresentationTestDiscovery.IsPresentationAssembly(type.Assembly) &&
        type.Name.EndsWith("HttpRequest", StringComparison.Ordinal);

    private static bool IsPresentationHttpQueryType(Type type) =>
        PresentationTestDiscovery.IsPresentationAssembly(type.Assembly) &&
        type.Name.EndsWith("HttpQuery", StringComparison.Ordinal);

    private static bool IsSimpleTransportScalar(Type type) {
        Type actualType = Nullable.GetUnderlyingType(type) ?? type;
        return actualType.IsPrimitive ||
               actualType.IsEnum ||
               actualType == typeof(string) ||
               actualType == typeof(decimal) ||
               actualType == typeof(Guid) ||
               actualType == typeof(DateTime) ||
               actualType == typeof(DateTimeOffset) ||
               actualType == typeof(DateOnly) ||
               actualType == typeof(TimeOnly);
    }

    private static bool IsAnonymousInfrastructureController(Type? type) =>
        IsStarsBotController(type) ||
        type?.FullName is
            "FoodDiary.Modules.Billing.Presentation.Controllers.BillingWebhookController" or
            "FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs.LogsController" or
            "FoodDiary.Modules.Marketing.Presentation.Controllers.MarketingAttributionController" or
            "FoodDiary.Modules.Products.Presentation.Controllers.PublicProductsController" or
            "FoodDiary.Modules.Recipes.Presentation.Controllers.PublicRecipesController" or
            "FoodDiary.Presentation.Api.Features.Version.VersionController";

    private static bool IsStarsBotController(Type? type) => type == typeof(TelegramStarsController) &&
        type.GetCustomAttributes<ServiceFilterAttribute>().Any(filter => filter.ServiceType == typeof(TelegramStarsBotAuthorizationFilter));

    private static bool IsNonStandardInfrastructureController(Type? type) =>
        type?.FullName is "FoodDiary.Presentation.Api.Features.Version.VersionController";

    private static string FormatMethodName(MethodInfo method) =>
        $"{method.DeclaringType!.FullName}.{method.Name}";
}
