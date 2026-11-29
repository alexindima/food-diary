namespace FoodDiary.Web.Api.Options;

internal sealed class AdminMcpOptions {
    public const string SectionName = "AdminMcp";

    public bool Enabled { get; init; }
    public Guid OperatorUserId { get; init; }
    public Uri? RedirectUri { get; init; }
    public Uri? AdminOrigin { get; init; }

    public static AdminMcpOptions? ReadEnabled(IConfiguration configuration, bool development) {
        AdminMcpOptions? options = configuration.GetSection(SectionName).Get<AdminMcpOptions>();
        if (options?.Enabled != true) {
            return null;
        }
        if (options.OperatorUserId == Guid.Empty ||
            options.RedirectUri is not {
                IsAbsoluteUri: true, IsLoopback: true, Scheme: "http", Port: > 1023,
                UserInfo.Length: 0, Query.Length: 0, Fragment.Length: 0,
            } ||
            options.AdminOrigin is not { IsAbsoluteUri: true, AbsolutePath: "/", UserInfo.Length: 0, Query.Length: 0, Fragment.Length: 0 } ||
            !(options.AdminOrigin.Scheme is "https" || (development && options.AdminOrigin is { IsLoopback: true, Scheme: "http" }))) {
            throw new InvalidOperationException("AdminMcp requires an operator account ID, a fixed HTTP loopback callback and a valid admin origin.");
        }
        return options;
    }
}
