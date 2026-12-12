using System.Globalization;
using Asp.Versioning;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Routing.Patterns;

namespace FoodDiary.Presentation.Api.Filters;

internal static class IdempotencyRoute {
    // Keep the wire spelling of published paths so existing keys and receipt hashes still match.
    // Normalize only parts whose equivalence is established by the matched route.
    public static string GetCanonicalPath(HttpContext context) {
        string path = context.Request.Path.Value ?? string.Empty;
        if (context.GetEndpoint() is not RouteEndpoint endpoint) {
            return path;
        }

        IReadOnlyList<RoutePatternPathSegment> segments = endpoint.RoutePattern.PathSegments;
        string[] values = path.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (values.Length != segments.Count) {
            return path;
        }

        for (int i = 0; i < values.Length; i++) {
            switch (segments[i].Parts) {
                case [RoutePatternLiteralPart literal]:
                    values[i] = literal.Content;
                    break;
                case [RoutePatternParameterPart parameter] when HasConstraint(parameter, "guid")
                    && Guid.TryParse(values[i], out Guid id):
                    values[i] = id.ToString("D");
                    break;
                case [RoutePatternLiteralPart { Content: "v" }, RoutePatternParameterPart parameter]
                    when HasConstraint(parameter, "apiVersion")
                    && ApiVersionParser.Default.TryParse(values[i].AsSpan(1), out ApiVersion? version)
                    && version is { GroupVersion: null, Status: null, MajorVersion: int major }:
                    values[i] = version.MinorVersion is > 0
                        ? string.Create(CultureInfo.InvariantCulture, $"v{major}.{version.MinorVersion}")
                        : string.Create(CultureInfo.InvariantCulture, $"v{major}");
                    break;
            }
        }

        return "/" + string.Join('/', values);
    }

    private static bool HasConstraint(RoutePatternParameterPart parameter, string name) =>
        parameter.ParameterPolicies.Any(policy => string.Equals(policy.Content, name, StringComparison.OrdinalIgnoreCase));
}
