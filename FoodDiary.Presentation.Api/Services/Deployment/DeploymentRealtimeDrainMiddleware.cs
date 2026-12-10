using System.Net;
using FoodDiary.Presentation.Api.Features.Version;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;

namespace FoodDiary.Presentation.Api.Services.Deployment;

/// <summary>Private host control, evaluated before any forwarded client metadata is applied.</summary>
public sealed class DeploymentRealtimeDrainMiddleware(RequestDelegate next) {
    public const string SourceHeader = "X-FoodDiary-Deployment-Sha";
    public const string DrainPath = "/internal/deployment/realtime/drain";
    public const string ResumePath = "/internal/deployment/realtime/resume";

    public async Task InvokeAsync(HttpContext context, DeploymentRealtimeConnections connections,
        IApiVersionInfo version, IOptions<ForwardedHeadersOptions> forwarding) {
        bool drain = context.Request.Path.Equals(new PathString(DrainPath), StringComparison.Ordinal);
        if (!drain && !context.Request.Path.Equals(new PathString(ResumePath), StringComparison.Ordinal)) {
            if (connections.IsDraining && context.Request.Path.StartsWithSegments("/hubs", StringComparison.OrdinalIgnoreCase)) {
                context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
                context.Response.Headers.RetryAfter = "30";
                context.Response.Headers.CacheControl = "no-store";
                return;
            }
            await next(context);
            return;
        }
        context.Response.Headers.CacheControl = "no-store";
        if (!HttpMethods.IsPost(context.Request.Method) || !IsHostLocal(context, forwarding.Value)
            || context.Request.Headers.ContainsKey("Origin")
            || context.Request.Headers.Any(header => header.Key.Equals("Forwarded", StringComparison.OrdinalIgnoreCase)
                || header.Key.StartsWith("X-Forwarded-", StringComparison.OrdinalIgnoreCase)
                || header.Key.StartsWith("X-Original-", StringComparison.OrdinalIgnoreCase))
            || context.Request.Headers[SourceHeader].Count != 1
            || !string.Equals(context.Request.Headers[SourceHeader][0], version.CommitSha, StringComparison.Ordinal)) {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            return;
        }
        DeploymentRealtimeDrainState state = connections.SetDraining(drain);
        await context.Response.WriteAsJsonAsync(new {
            version.CommitSha,
            state.Draining,
            state.ConnectionsRequested,
            state.UnsupportedConnections,
        }, context.RequestAborted);
    }

    private static bool IsHostLocal(HttpContext context, ForwardedHeadersOptions forwarding) {
        string host = context.Request.Host.Host;
        if (!host.Equals("localhost", StringComparison.OrdinalIgnoreCase)
            && (!IPAddress.TryParse(host, out IPAddress? hostAddress) || !IPAddress.IsLoopback(Normalize(hostAddress)))) {
            return false;
        }
        if (context.Connection.RemoteIpAddress is not { } remote) {
            return false;
        }
        remote = Normalize(remote);
        if (IPAddress.IsLoopback(remote)) {
            return true;
        }
        // Host loopback reaches a published Docker port through its private
        // bridge gateway. Only the explicit generated KnownProxies entry counts;
        // broad trusted networks and public proxy addresses grant no control.
        byte[] bytes = remote.GetAddressBytes();
        bool privateGateway = bytes.Length == 4
            ? bytes[0] == 10 || (bytes[0] == 172 && bytes[1] is >= 16 and <= 31) || (bytes[0] == 192 && bytes[1] == 168)
            : (bytes[0] & 0xfe) == 0xfc;
        return privateGateway && forwarding.KnownProxies.Any(proxy => Normalize(proxy).Equals(remote));
    }

    private static IPAddress Normalize(IPAddress address) => address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address;
}
